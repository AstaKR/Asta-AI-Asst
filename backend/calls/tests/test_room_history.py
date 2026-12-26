import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import LanguagePreference
from calls.models import CallParticipant, CallRoom, DirectCall


@pytest.mark.django_db
def test_history_query_count_and_home_limit(django_assert_num_queries):
    caller = get_user_model().objects.create_user(username="caller")
    other = get_user_model().objects.create_user(username="other")
    LanguagePreference.objects.create(user=other, display_name="Guest")
    for _ in range(20):
        room = CallRoom.objects.create(created_by=caller, max_duration_seconds=60, invite_expires_at=timezone.now())
        CallParticipant.objects.create(room=room, user=caller, role="host", identity="host")
        DirectCall.objects.create(room=room, caller=caller, callee=other, status="ended")
    client = APIClient()
    client.force_authenticate(caller)
    with django_assert_num_queries(2):
        history = client.get("/api/rooms/").json()
    assert len(history) == 20
    assert all(row["direct"]["callee_name"] == "Guest" for row in history)
    with django_assert_num_queries(2):
        assert client.get("/api/rooms/?limit=5").json() == history[:5]
    assert len(client.get("/api/rooms/?limit=100").json()) == 20
    client.force_authenticate(other)
    assert client.get("/api/rooms/?limit=5").json() == []
