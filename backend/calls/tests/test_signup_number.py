"""Registration never establishes ownership of a number."""

import pytest
from rest_framework.test import APIClient

from accounts.models import PhoneNumber

BASE = {"username": "asha", "password": "correct-horse-42", "email": "asha@example.com"}


@pytest.mark.django_db
def test_signup_without_number_is_allowed():
    res = APIClient().post("/api/auth/register/", BASE, format="json")
    assert res.status_code == 201
    assert res.json()["phone_number"] is None


@pytest.mark.django_db
def test_old_client_supplies_unverified_hint():
    res = APIClient().post("/api/auth/register/", {**BASE, "phone": "98765 43210"}, format="json")
    assert res.status_code == 201
    assert res.json()["phone_number"] is None
    assert res.json()["unverified_phone"] == "+919876543210"
    assert PhoneNumber.objects.get(user__username="asha").number == "+919876543210"


@pytest.mark.django_db
def test_duplicate_unverified_hints_do_not_reserve_numbers():
    APIClient().post("/api/auth/register/", {**BASE, "phone": "9876543210"}, format="json")
    res = APIClient().post("/api/auth/register/", {**BASE, "username": "ravi", "email": "r@example.com", "phone": "+91 98765 43210"}, format="json")
    assert res.status_code == 201
    assert not PhoneNumber.verified().exists()


@pytest.mark.django_db
def test_signup_with_invalid_number_is_refused():
    res = APIClient().post("/api/auth/register/", {**BASE, "phone": "12"}, format="json")
    assert res.status_code == 400
