"""Contact sync: the phone sends its address-book numbers, the server saves only people who are on Asta Talk."""

import pytest
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import PhoneNumber, get_preference
from calls.models import Contact

User = get_user_model()
URL = "/api/contacts/sync/"


@pytest.fixture(autouse=True)
def _clear():
    cache.clear()


def person(username, number=None):
    user = User.objects.create_user(username, password="pw-123456")
    if number:
        PhoneNumber.objects.create(user=user, number=number, verified_at=timezone.now())
    return user


def client_as(user):
    c = APIClient()
    c.force_authenticate(user)
    return c


def test_only_people_on_the_app_are_saved(db):
    me = person("me", "+919000000000")
    person("ravi", "+919876543210")
    res = client_as(me).post(URL, {"items": [{"name": "Ravi Anna", "number": "98765 43210"}, {"name": "Stranger", "number": "9123456789"}]}, format="json")
    assert res.status_code == 200
    body = res.json()
    assert [c["name"] for c in body["added"]] == ["Ravi Anna"]
    assert body["not_on_app"] == 1
    assert Contact.objects.filter(owner=me).count() == 1


def test_response_does_not_reveal_unmatched_numbers(db):
    me = person("me", "+919000000000")
    res = client_as(me).post(URL, {"items": [{"name": "Stranger", "number": "9123456789"}]}, format="json")
    assert "9123456789" not in res.content.decode()


def test_syncing_twice_does_not_duplicate(db):
    me = person("me", "+919000000000")
    person("ravi", "+919876543210")
    c = client_as(me)
    c.post(URL, {"items": [{"name": "Ravi", "number": "9876543210"}]}, format="json")
    again = c.post(URL, {"items": [{"name": "Ravi", "number": "+91 98765 43210"}]}, format="json").json()
    assert again["added"] == [] and again["already_saved"] == 1
    assert Contact.objects.filter(owner=me).count() == 1


def test_own_number_and_invalid_numbers_are_skipped(db):
    me = person("me", "+919000000000")
    res = client_as(me).post(URL, {"items": [{"name": "Me", "number": "9000000000"}, {"name": "Bad", "number": "12"}]}, format="json").json()
    assert res["added"] == [] and res["skipped"] == 2


def test_contact_uses_my_languages_and_phonebook_name(db):
    me = person("me", "+919000000000")
    pref = get_preference(me)
    pref.spoken_language, pref.listen_language = "hi-IN", "en-IN"
    pref.save()
    person("ravi", "+919876543210")
    added = client_as(me).post(URL, {"items": [{"name": "Ravi Anna", "number": "9876543210"}]}, format="json").json()["added"][0]
    assert (added["spoken_language"], added["listen_language"]) == ("hi-IN", "en-IN")


def test_too_many_items_are_refused(db):
    me = person("me", "+919000000000")
    items = [{"name": f"p{i}", "number": "9876543210"} for i in range(1001)]
    assert client_as(me).post(URL, {"items": items}, format="json").status_code == 400


def test_login_is_required(db):
    assert APIClient().post(URL, {"items": []}, format="json").status_code in (401, 403)
