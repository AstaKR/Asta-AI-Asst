"""Asta Talk paired database and private media snapshots. Python 3.11+."""
import argparse
import hashlib
import json
import os
import re
import shutil
import sqlite3
import subprocess
import tarfile
import tempfile
import uuid
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
COMPOSE = ["docker", "compose", "-f", "deploy/docker-compose.yml", "--env-file", ".env"]
DATABASES = {"sqlite": "db.sqlite3", "postgres": "database.dump"}
MEDIA = "media.tar.gz"


def digest(path):
    if path.is_symlink() or not path.is_file() or not path.stat().st_size:
        raise ValueError(f"Missing or empty {path.name}")
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def check_sqlite(path):
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise ValueError("SQLite integrity check failed")
        db.execute("SELECT count(*) FROM django_migrations").fetchone()


def media_files(archive, destination=None):
    count = 0
    with tarfile.open(archive, "r|gz") as tar:
        for entry in tar:
            parts = Path(entry.name).parts
            if ("\\" in entry.name or ":" in entry.name or entry.name.startswith("/")
                    or ".." in parts or not (entry.isdir() or entry.isfile())):
                raise ValueError("Unsafe media archive entry")
            if entry.isdir():
                continue
            count += 1
            if destination is not None:
                path = destination.joinpath(*parts)
                path.parent.mkdir(parents=True, exist_ok=True)
                with tar.extractfile(entry) as src, path.open("xb") as dst:
                    shutil.copyfileobj(src, dst)
    return count


def postgres_snapshot(folder):
    def export(name, *command):
        with (folder / name).open("xb") as output:
            subprocess.run(COMPOSE + list(command), cwd=ROOT, stdout=output, check=True)

    export("database.dump", "exec", "-T", "db", "pg_dump", "-Fc", "-U", "translator", "translator")
    with (folder / "database.dump").open("rb") as dump:
        # Force pg_restore to decode all data, without connecting to a database.
        subprocess.run(COMPOSE + ["exec", "-T", "db", "pg_restore", "--file=/dev/null"],
                       cwd=ROOT, stdin=dump, check=True)
    export(MEDIA, "run", "--rm", "--no-deps", "-T", "backend", "tar", "-czf", "-", "-C", "/app/media", ".")


def sqlite_snapshot(folder, database, media):
    if not media.is_dir() or folder.resolve().is_relative_to(media.resolve()):
        raise ValueError("Provide an existing media directory and store backups outside it")
    with closing(sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True)) as src:
        with closing(sqlite3.connect(folder / "db.sqlite3")) as dst:
            src.backup(dst)
    check_sqlite(folder / "db.sqlite3")
    with tarfile.open(folder / MEDIA, "w:gz") as tar:
        tar.add(media, arcname=".")


def verify(folder):
    info = json.loads((folder / "manifest.json").read_text(encoding="utf8"))
    if info["version"] != 1 or info["engine"] not in DATABASES:
        raise ValueError("Unknown backup format")
    for name in (DATABASES[info["engine"]], MEDIA):
        if digest(folder / name) != info["sha256"][name]:
            raise ValueError(f"Checksum mismatch for {name}")
    if media_files(folder / MEDIA) != info["media_files"]:
        raise ValueError("Media count mismatch")
    if info["engine"] == "sqlite":
        check_sqlite(folder / "db.sqlite3")
    return info


def rotate(root, engine, keep):
    # Only remove files produced by this tool, never unrelated folders or legacy dumps.
    pattern = rf"asta-{engine}-\d{{8}}T\d{{12}}Z-[0-9a-f]{{8}}"
    sets = sorted(p for p in root.iterdir() if re.fullmatch(pattern, p.name)
                  and not p.is_symlink() and p.is_dir() and (p / "manifest.json").is_file())
    for folder in sets[:-keep]:
        names = {"manifest.json", DATABASES[engine], MEDIA}
        if {p.name for p in folder.iterdir()} == names and all((folder / n).is_file() for n in names):
            for name in names:
                (folder / name).unlink()
            folder.rmdir()


def create(root, engine, database, media, keep):
    if keep < 1:
        raise ValueError("Keep must be positive")
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    final = root / f"asta-{engine}-{stamp}-{uuid.uuid4().hex[:8]}"
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        folder = Path(tmp)
        if engine == "sqlite":
            sqlite_snapshot(folder, database, media)
        else:
            postgres_snapshot(folder)
        info = {"version": 1, "engine": engine, "started_utc": stamp,
                "media_files": media_files(folder / MEDIA),
                "sha256": {name: digest(folder / name) for name in (DATABASES[engine], MEDIA)}}
        (folder / "manifest.json").write_text(json.dumps(info, indent=2), encoding="utf8")
        folder.rename(final)
    rotate(root, engine, keep)
    return final


def restore(folder, destination):
    info = verify(folder)
    destination.mkdir(mode=0o700, exist_ok=False)
    name = DATABASES[info["engine"]]
    shutil.copyfile(folder / name, destination / name)
    if digest(destination / name) != info["sha256"][name]:
        raise ValueError("Database copy failed")
    media = destination / "media_private"
    media.mkdir()
    if media_files(folder / MEDIA, media) != info["media_files"]:
        raise ValueError("Incomplete media restore")
    if info["engine"] == "sqlite":
        check_sqlite(destination / name)
    return info


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    new = commands.add_parser("create")
    new.add_argument("engine", choices=DATABASES)
    new.add_argument("--dir", type=Path, default=Path(os.getenv("BACKUP_DIR") or Path.home() / "backups"))
    new.add_argument("--keep", type=int, default=14)
    new.add_argument("--database", type=Path, default=ROOT / "backend/db.sqlite3")
    new.add_argument("--media", type=Path, default=ROOT / "backend/media_private")
    commands.add_parser("verify").add_argument("folder", type=Path)
    recover = commands.add_parser("restore")
    recover.add_argument("folder", type=Path)
    recover.add_argument("destination", type=Path)
    args = parser.parse_args()
    try:
        if args.action == "create":
            print(create(args.dir, args.engine, args.database, args.media, args.keep))
        elif args.action == "verify":
            print("Verified", verify(args.folder)["engine"])
        else:
            result = restore(args.folder, args.destination)
            print("Recovered", result["media_files"], "media files and", DATABASES[result["engine"]])
            if result["engine"] == "postgres":
                print("Import the dump into an isolated PostgreSQL instance per deploy/RECOVERY.md")
    except (OSError, ValueError, KeyError, TypeError, sqlite3.Error, tarfile.TarError, EOFError,
            subprocess.CalledProcessError) as error:
        parser.exit(1, f"Backup operation failed: {error}\n")


if __name__ == "__main__":
    main()
