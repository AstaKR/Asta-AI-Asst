"""Deleting an account: what goes, what the other people keep, and who is refused."""

from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.files.base import ContentFile
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from billing.models import Payment, Plan
from business.models import Business
from calls.models import CallParticipant, CallRoom, Contact
from meetings.models import Meeting

User = get_user_model()
PASSWORD = "correct-horse-42"
pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _files(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    cache.clear()


def person(name, **extra):
    user = User.objects.create_user(username=name, password=PASSWORD, **extra)
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Token {Token.objects.create(user=user).key}")
    return user, client


def remove(client, password=PASSWORD):
    return client.post("/api/auth/delete/", {"password": password}, format="json")


def test_needs_sign_in_and_the_password():
    user, client = person("asha")
    assert remove(APIClient()).status_code in (401, 403)
    assert remove(client, "wrong").status_code == 400
    assert client.post("/api/auth/delete/", {}, format="json").status_code == 400
    assert User.objects.filter(pk=user.pk).exists()


def test_removes_everything_of_the_user_and_the_audio_file(django_capture_on_commit_callbacks):
    user, client = person("asha")
    friend, _ = person("ravi")
    Contact.objects.create(owner=friend, user=user, name="Asha", target="asha")
    meeting = Meeting.objects.create(owner=user, title="Private", source="upload", consent_confirmed_at=timezone.now(), recorded_at=timezone.now())
    meeting.audio.save("a.mp3", ContentFile(b"sound"))
    storage, name = meeting.audio.storage, meeting.audio.name
    assert storage.exists(name)
    pay = Payment.objects.create(user=user, plan=Plan.objects.first(), amount_inr=199, days=30, reference="ref-1", link_id="link-1", url="https://x.test")
    with django_capture_on_commit_callbacks(execute=True):
        assert remove(client).status_code == 204
    assert not User.objects.filter(pk=user.pk).exists()
    assert not Meeting.objects.exists() and not Contact.objects.exists() and not storage.exists(name)
    pay.refresh_from_db()
    assert pay.user is None
    assert client.get("/api/auth/me/").status_code in (401, 403)  # the old token is dead


def test_the_other_person_keeps_the_call():
    user, client = person("asha")
    friend, friend_client = person("ravi")
    room = CallRoom.objects.create(created_by=user, max_duration_seconds=600, invite_expires_at=timezone.now() + timedelta(hours=1), status="ended")
    for u, role in ((user, "host"), (friend, "guest")):
        CallParticipant.objects.create(room=room, user=u, identity=u.username, display_name=u.username, role=role, spoken_language="ta-IN", listen_language="ta-IN")
    alone = CallRoom.objects.create(created_by=user, max_duration_seconds=600, invite_expires_at=timezone.now())
    assert remove(client).status_code == 204
    room.refresh_from_db()
    assert room.created_by == friend and list(room.participants.values_list("identity", flat=True)) == ["ravi"]
    assert not CallRoom.objects.filter(pk=alone.pk).exists()
    assert friend_client.get(f"/api/rooms/{room.code}/").status_code == 200
    assert friend_client.get("/api/rooms/").status_code == 200


def test_a_business_goes_with_its_owner_but_not_while_it_renews():
    user, client = person("asha")
    biz = Business.create_for(user, "Sri Clinic")
    service = biz.service_user_id
    Business.objects.filter(pk=biz.pk).update(status="active", razorpay_subscription_id="sub_1")
    assert remove(client).status_code == 409 and User.objects.filter(pk=user.pk).exists()
    Business.objects.filter(pk=biz.pk).update(grace_until=timezone.now() + timedelta(days=9))  # cancelled, paid until then
    assert remove(client).status_code == 204
    assert not Business.objects.exists() and not User.objects.filter(pk=service).exists()


def test_an_administrator_is_refused():
    user, client = person("boss", is_staff=True)
    assert remove(client).status_code == 409 and User.objects.filter(pk=user.pk).exists()
