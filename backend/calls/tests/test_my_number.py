"""Users save their own mobile number; others can then dial it inside the app (first claim wins)."""

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from accounts.models import PhoneNumber

User = get_user_model()


def client_for(username):
    user = User.objects.create_user(username, password="pw-123456")
    c = APIClient()
    c.force_authenticate(user)
    return c, user


@pytest.mark.django_db
def test_save_number_normalizes_and_shows_on_me():
    c, user = client_for("asha")
    res = c.put("/api/auth/phone/", {"number": "98765 43210"}, format="json")
    assert res.status_code == 200
    assert res.json()["phone_number"] == "+919876543210"
    assert PhoneNumber.objects.get(user=user).number == "+919876543210"


@pytest.mark.django_db
def test_number_taken_by_someone_else_is_refused():
    a, _ = client_for("asha")
    b, _ = client_for("ravi")
    assert a.put("/api/auth/phone/", {"number": "9876543210"}, format="json").status_code == 200
    res = b.put("/api/auth/phone/", {"number": "+91 98765 43210"}, format="json")
    assert res.status_code == 409


@pytest.mark.django_db
def test_changing_and_removing_number():
    c, user = client_for("asha")
    c.put("/api/auth/phone/", {"number": "9876543210"}, format="json")
    assert c.put("/api/auth/phone/", {"number": "9123456789"}, format="json").json()["phone_number"] == "+919123456789"
    assert PhoneNumber.objects.filter(user=user).count() == 1
    assert c.delete("/api/auth/phone/").json()["phone_number"] is None
    assert not PhoneNumber.objects.filter(user=user).exists()


@pytest.mark.django_db
def test_invalid_number_is_rejected():
    c, _ = client_for("asha")
    assert c.put("/api/auth/phone/", {"number": "12"}, format="json").status_code == 400


@pytest.mark.django_db
def test_saved_number_can_be_dialled():
    from calls.direct import find_user

    c, user = client_for("asha")
    c.put("/api/auth/phone/", {"number": "9876543210"}, format="json")
    assert find_user("98765 43210") == user
