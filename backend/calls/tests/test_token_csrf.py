"""The phone app sends a Token header. A leftover session cookie must not drag it into browser CSRF checks."""
import pytest
from django.contrib.auth import get_user_model
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

pytestmark = pytest.mark.django_db


def test_token_request_with_session_cookie_skips_csrf():
    user = get_user_model().objects.create_user("tokcsrf", password="pw-12345-xyz")
    token = Token.objects.create(user=user)
    client = APIClient(enforce_csrf_checks=True)
    client.force_login(user)  # the phone app gets a sessionid cookie at sign-in
    client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")
    res = client.put("/api/preferences/", {"display_name": "Asha"}, format="json")
    assert res.status_code == 200, res.content


def test_browser_session_still_needs_csrf():
    user = get_user_model().objects.create_user("webcsrf", password="pw-12345-xyz")
    client = APIClient(enforce_csrf_checks=True)
    client.force_login(user)
    res = client.put("/api/preferences/", {"display_name": "Asha"}, format="json")
    assert res.status_code == 403
