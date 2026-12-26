import django.db.models.deletion
import django.utils.timezone
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("accounts", "0005_email_verification")]

    operations = [
        # Historical timestamps recorded a claim, not proof of ownership.
        migrations.RenameField(model_name="phonenumber", old_name="verified_at", new_name="claimed_at"),
        migrations.AlterField(model_name="phonenumber", name="claimed_at", field=models.DateTimeField(default=django.utils.timezone.now)),
        migrations.AddField(model_name="phonenumber", name="verified_at", field=models.DateTimeField(null=True, blank=True)),
        migrations.AlterField(model_name="phonenumber", name="number", field=models.CharField(max_length=16)),
        migrations.AddConstraint(
            model_name="phonenumber",
            constraint=models.UniqueConstraint(fields=["number"], condition=models.Q(verified_at__isnull=False), name="unique_verified_phone"),
        ),
        migrations.CreateModel(
            name="PhoneChallenge",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("number", models.CharField(max_length=16)),
                ("sid", models.CharField(max_length=34)),
                ("expires_at", models.DateTimeField()),
                ("attempts", models.PositiveSmallIntegerField(default=0)),
                ("user", models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, to=settings.AUTH_USER_MODEL)),
            ],
        ),
    ]
