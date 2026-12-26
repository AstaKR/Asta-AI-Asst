import io
import sqlite3
import tarfile
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

import backup


class RecoveryTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.media = self.root / "private"
        (self.media / "meetings").mkdir(parents=True)
        (self.media / "meetings/voice clip.wav").write_bytes(b"audio")
        self.db = self.root / "test.sqlite3"
        with closing(sqlite3.connect(self.db)) as conn:
            conn.execute("CREATE TABLE django_migrations (name text)")
            conn.execute("INSERT INTO django_migrations VALUES ('sample')")
            conn.commit()

    def snapshot(self, keep=2):
        return backup.create(self.root / "sets", "sqlite", self.db, self.media, keep)

    def test_restore_and_no_overwrite(self):
        folder = self.snapshot()
        destination = self.root / "restored"
        backup.restore(folder, destination)
        self.assertEqual((destination / "media_private/meetings/voice clip.wav").read_bytes(), b"audio")
        with closing(sqlite3.connect(destination / "db.sqlite3")) as conn:
            self.assertEqual(conn.execute("SELECT * FROM django_migrations").fetchall(), [("sample",)])
        with self.assertRaises(FileExistsError):
            backup.restore(folder, destination)

    def test_damage_rejected_before_restore(self):
        for name in ("db.sqlite3", backup.MEDIA):
            folder = self.snapshot()
            (folder / name).write_bytes(b"corrupt")
            with self.assertRaises(ValueError):
                backup.restore(folder, self.root / "out")
            self.assertFalse((self.root / "out").exists())

    def test_failed_export_does_not_rotate(self):
        first = self.snapshot()
        with patch.object(backup, "sqlite_snapshot", side_effect=OSError("disk full")):
            with self.assertRaises(OSError):
                self.snapshot(1)
        self.assertEqual(list(first.parent.iterdir()), [first])
        legacy = first.parent / "asta-old.sql.gz"
        legacy.write_bytes(b"legacy")
        second = self.snapshot(1)
        self.assertFalse(first.exists())
        self.assertTrue(legacy.exists())
        backup.verify(second)

    def test_no_traversal_or_links(self):
        archive = self.root / "bad.tar.gz"
        for name, kind in [("../escape", tarfile.REGTYPE), ("/absolute", tarfile.REGTYPE),
                           ("link", tarfile.SYMTYPE), ("link", tarfile.LNKTYPE)]:
            with tarfile.open(archive, "w:gz") as tar:
                entry = tarfile.TarInfo(name)
                entry.type = kind
                tar.addfile(entry, io.BytesIO())
            with self.assertRaises(ValueError):
                backup.media_files(archive)

    def test_missing_sources_do_not_create_empty_database(self):
        self.db.unlink()
        with self.assertRaises(sqlite3.Error):
            self.snapshot()
        self.assertFalse(self.db.exists())
