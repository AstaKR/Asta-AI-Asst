"""A mobile number is required at sign-up so other people can find the new account by it."""

import pytest
from rest_framework.test import APIClient

from accounts.models import PhoneNumber

BASE = {"username": "asha", "password": "correct-horse-42", "email": "asha@example.com"}


@pytest.mark.django_db
def test_signup_without_number_is_refused():
    res = APIClient().post("/api/auth/register/", BASE, format="json")
    assert res.status_code == 400
    assert "phone" in res.json() or "phone" in str(res.json()).lower()


@pytest.mark.django_db
def test_signup_saves_normalized_number():
    res = APIClient().post("/api/auth/register/", {**BASE, "phone": "98765 43210"}, format="json")
    assert res.status_code == 201
    assert res.json()["phone_number"] == "+919876543210"
    assert PhoneNumber.objects.get(user__username="asha").number == "+919876543210"


@pytest.mark.django_db
def test_signup_with_number_already_taken_is_refused():
    APIClient().post("/api/auth/register/", {**BASE, "phone": "9876543210"}, format="json")
    res = APIClient().post("/api/auth/register/", {**BASE, "username": "ravi", "email": "r@example.com", "phone": "+91 98765 43210"}, format="json")
    assert res.status_code == 400
    assert not PhoneNumber.objects.filter(user__username="ravi").exists()


@pytest.mark.django_db
def test_signup_with_invalid_number_is_refused():
    res = APIClient().post("/api/auth/register/", {**BASE, "phone": "12"}, format="json")
    assert res.status_code == 400
