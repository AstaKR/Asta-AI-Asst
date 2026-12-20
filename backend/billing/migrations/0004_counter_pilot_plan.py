from django.db import migrations


def seed(apps, schema_editor):
    Plan = apps.get_model("billing", "Plan")
    Plan.objects.get_or_create(
        code="counter-pilot",
        defaults=dict(
            name="Counter pilot",
            description="Shared counter tablets for a pilot business (price set after the pilot)",
            price_inr_month=0,
            sort=10,
            is_default=False,
            daily_call_minutes=0,
            daily_assistant_requests=0,
            monthly_meeting_minutes=0,
            video_calls=False,
            phone_calls=False,
            daily_phone_calls=0,
            counter_monthly_minutes=300,
            counter_devices=2,
        ),
    )


class Migration(migrations.Migration):
    dependencies = [("billing", "0003_counter_mode")]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
