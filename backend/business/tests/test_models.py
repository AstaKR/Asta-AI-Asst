from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.db import IntegrityError
from django.utils import timezone

from business.models import Business, BusinessMember

User = get_user_model()


@pytest.fixture
def owner(db):
    return User.objects.create_user(username="clinic_owner", password="c0rrect-Horse-battery")


def test_create_for_makes_owner_service_user_and_trial(owner):
    biz = Business.create_for(owner, "Sri Clinic")

    assert BusinessMember.objects.get(business=biz, user=owner).role == "owner"
    assert biz.service_user.has_usable_password() is False
    assert biz.service_user.username == f"biz-{biz.id}"
    assert biz.status == "trial"
    assert timedelta(days=13) < biz.trial_ends_at - timezone.now() <= timedelta(days=14)
    assert biz.plan.code == "counter-pilot"
    assert (biz.plan.counter_monthly_minutes, biz.plan.counter_devices) == (300, 2)


def test_user_can_belong_to_one_business_only(owner):
    Business.create_for(owner, "First")
    with pytest.raises(IntegrityError):
        Business.create_for(owner, "Second")
