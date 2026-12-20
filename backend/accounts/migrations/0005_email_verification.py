import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0004_pushdevice"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.RenameField(model_name="otpchallenge", old_name="phone", new_name="target"),
        migrations.AlterField(model_name="otpchallenge", name="target", field=models.CharField(db_index=True, max_length=300)),
        # Old SMS codes are meaningless now (they were keyed by phone number); drop them.
        migrations.RunSQL("DELETE FROM accounts_otpchallenge", migrations.RunSQL.noop),
        migrations.CreateModel(
            name="VerifiedEmail",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("email", models.EmailField(max_length=254, unique=True)),
                ("verified_at", models.DateTimeField()),
                ("user", models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, related_name="verified_email", to=settings.AUTH_USER_MODEL)),
            ],
        ),
    ]
