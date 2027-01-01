from django.core.management.base import BaseCommand, CommandError

from integrations import tinyasr


class Command(BaseCommand):
    help = "Downloads TinyASR (free speech-to-text, about 184 MB) from its official repository and checks every file."

    def handle(self, *args, **options):
        try:
            for name in tinyasr.fetch():
                self.stdout.write(f"Downloaded {name}")
        except (OSError, ValueError) as exc:
            raise CommandError(str(exc)) from exc
        self.stdout.write(self.style.SUCCESS(f"TinyASR is in {tinyasr.folder()}. Choose it in Admin > API keys."))
