"""Username/password accounts: email verification, password change and password reset by email."""

import re

import pytest
from django.core import mail as django_mail
from django.core.cache import cache
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from accounts import mail as mail_utils
from accounts.models import OTPChallenge, VerifiedEmail

EMAIL = "Asha@Example.com"
EMAIL_NORMAL = "asha@example.com"
PASSWORD = "correct-horse-42"
NEW_PASSWORD = "another-horse-77"


@pytest.fixture(autouse=True)
def _settings(settings):
    settings.OTP_RESEND_SECONDS = 0
    settings.OTP_MAX_PER_EMAIL_PER_HOUR = 10
    settings.OTP_MAX_ATTEMPTS = 3
    settings.EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
    cache.clear()


def last_code() -> str:
    return re.search(r"\n\s+(\d{4,8})\n", django_mail.outbox[-1].body).group(1)


def _phone(username: str) -> str:
    return "9" + str(abs(hash(username)) % 10**9).zfill(9)


def register(username="asha", email=EMAIL, want_token=True):
    client = APIClient()
    res = client.post(
        "/api/auth/register/",
        {"username": username, "password": PASSWORD, "email": email, "display_name": "Asha", "want_token": want_token, "phone": _phone(username)},
        format="json",
    )
    assert res.status_code == 201, res.content
    return client, res.json()


def verify_email(client):
    assert client.post("/api/auth/email/request/", {}, format="json").status_code == 200
    res = client.post("/api/auth/email/verify/", {"code": last_code()}, format="json")
    assert res.status_code == 200, res.content
    django_mail.outbox.clear()
    return res.json()


@pytest.mark.django_db
def test_register_requires_a_valid_email_and_mails_a_code():
    anon = APIClient()
    assert anon.post("/api/auth/register/", {"username": "asha", "password": PASSWORD}, format="json").status_code == 400
    assert anon.post("/api/auth/register/", {"username": "asha", "password": PASSWORD, "email": "nope"}, format="json").status_code == 400
    _, body = register()
    assert body["email"] == EMAIL_NORMAL and body["email_verified"] is False
    assert len(django_mail.outbox) == 1 and django_mail.outbox[0].to == [EMAIL_NORMAL]


@pytest.mark.django_db
def test_register_still_works_when_mail_cannot_be_sent(settings):
    settings.EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
    settings.EMAIL_HOST = ""
    _, body = register()
    assert body["email_verified"] is False


@pytest.mark.django_db
def test_register_returns_token_only_when_asked():
    _, with_token = register("asha", want_token=True)
    assert with_token["token"]
    _, without = register("bala", email="bala@example.com", want_token=False)
    assert "token" not in without


@pytest.mark.django_db
def test_login_with_token_works_without_cookies():
    register("asha")
    res = APIClient().post("/api/auth/login/", {"username": "asha", "password": PASSWORD, "want_token": True}, format="json")
    assert res.status_code == 200
    mobile = APIClient()
    mobile.credentials(HTTP_AUTHORIZATION=f"Token {res.json()['token']}")
    assert mobile.get("/api/auth/me/").json()["username"] == "asha"


@pytest.mark.django_db
def test_verify_email_with_the_mailed_code():
    client, _ = register()
    body = verify_email(client)
    assert body["email_verified"] is True
    assert client.get("/api/auth/me/").json()["email_verified"] is True


@pytest.mark.django_db
def test_wrong_code_does_not_verify_and_locks_after_attempts():
    client, _ = register()
    for _ in range(3):
        res = client.post("/api/auth/email/verify/", {"code": "000000"}, format="json")
        assert res.status_code == 400 and res.json()["code"] == "otp_invalid"
    # After the attempt limit even the right code is refused until a new one is requested.
    res = client.post("/api/auth/email/verify/", {"code": last_code()}, format="json")
    assert res.status_code == 400 and res.json()["code"] == "otp_locked"
    assert not VerifiedEmail.objects.exists()


@pytest.mark.django_db
def test_verify_requires_sign_in():
    assert APIClient().post("/api/auth/email/request/", {}, format="json").status_code in (401, 403)


@pytest.mark.django_db
def test_changing_email_needs_new_verification():
    client, _ = register()
    verify_email(client)
    res = client.post("/api/auth/email/request/", {"email": "new@example.com"}, format="json")
    assert res.status_code == 200 and django_mail.outbox[-1].to == ["new@example.com"]
    me = client.get("/api/auth/me/").json()
    assert me["email"] == EMAIL_NORMAL and me["email_verified"]
    assert me["email_verification"]["email"] == "new@example.com"
    updated = client.post("/api/auth/email/verify/", {"code": last_code()}, format="json").json()
    assert updated["email"] == "new@example.com" and updated["email_verified"]
    assert updated["email_verification"] is None


@pytest.mark.django_db
def test_email_verified_by_another_account_is_refused():
    first, _ = register("asha")
    verify_email(first)
    second, _ = register("bala", email="bala@example.com")
    res = second.post("/api/auth/email/request/", {"email": EMAIL}, format="json")
    assert res.status_code == 409 and res.json()["code"] == "email_taken"


@pytest.mark.django_db
def test_verify_code_cannot_be_used_to_reset_a_password():
    client, _ = register()
    verify_email(client)
    client.post("/api/auth/email/request/", {}, format="json")  # a fresh VERIFY code
    anon = APIClient()
    res = anon.post("/api/auth/password/reset/confirm/", {"email": EMAIL, "code": last_code(), "new_password": NEW_PASSWORD}, format="json")
    assert res.status_code == 400 and res.json()["code"] == "otp_invalid"


@pytest.mark.django_db
def test_change_password_keeps_this_device_signed_in():
    client, body = register()
    this_token = body["token"]
    mobile = APIClient()
    mobile.credentials(HTTP_AUTHORIZATION=f"Token {this_token}")
    wrong = mobile.post("/api/auth/password/change/", {"old_password": "nope-nope-1", "new_password": NEW_PASSWORD}, format="json")
    assert wrong.status_code == 400 and "old_password" in wrong.json()
    weak = mobile.post("/api/auth/password/change/", {"old_password": PASSWORD, "new_password": "123"}, format="json")
    assert weak.status_code == 400 and "new_password" in weak.json()
    ok = mobile.post("/api/auth/password/change/", {"old_password": PASSWORD, "new_password": NEW_PASSWORD}, format="json")
    assert ok.status_code == 200 and ok.json()["token"] != this_token
    assert mobile.get("/api/auth/me/").status_code in (401, 403)  # the old token (a lost phone) is dead
    mobile.credentials(HTTP_AUTHORIZATION=f"Token {ok.json()['token']}")
    assert mobile.get("/api/auth/me/").status_code == 200  # this device stays signed in
    assert APIClient().post("/api/auth/login/", {"username": "asha", "password": NEW_PASSWORD}, format="json").status_code == 200
    assert APIClient().post("/api/auth/login/", {"username": "asha", "password": PASSWORD}, format="json").status_code == 400


@pytest.mark.django_db
def test_changing_the_password_on_the_website_signs_the_phone_out():
    client, body = register()
    web = APIClient()
    assert web.login(username="asha", password=PASSWORD)
    assert web.post("/api/auth/password/change/", {"old_password": PASSWORD, "new_password": NEW_PASSWORD}, format="json").status_code == 204
    assert web.get("/api/auth/me/").status_code == 200
    phone = APIClient()
    phone.credentials(HTTP_AUTHORIZATION=f"Token {body['token']}")
    assert phone.get("/api/auth/me/").status_code in (401, 403)


@pytest.mark.django_db
def test_password_reset_by_email_code(settings):
    settings.LOGIN_FAIL_LIMIT_USER = 1
    client, body = register()
    verify_email(client)
    anon = APIClient()
    login = "/api/auth/login/"
    assert anon.post(login, {"username": "asha", "password": "wrong"}, format="json").status_code == 400
    assert anon.post(login, {"username": "asha", "password": PASSWORD}, format="json").status_code == 429
    assert anon.post("/api/auth/password/reset/request/", {"email": EMAIL}, format="json").status_code == 200
    assert "reset your password" in django_mail.outbox[-1].body
    res = anon.post("/api/auth/password/reset/confirm/", {"email": EMAIL, "code": last_code(), "new_password": NEW_PASSWORD}, format="json")
    assert res.status_code == 204, res.content
    assert not Token.objects.filter(key=body["token"]).exists()  # every device signed out
    assert anon.post("/api/auth/login/", {"username": "asha", "password": NEW_PASSWORD}, format="json").status_code == 200


@pytest.mark.django_db
def test_password_reset_needs_a_verified_email():
    register()  # email never verified
    django_mail.outbox.clear()
    res = APIClient().post("/api/auth/password/reset/request/", {"email": EMAIL}, format="json")
    assert res.status_code == 200 and django_mail.outbox == []  # same reply, nothing sent


@pytest.mark.django_db
def test_password_reset_for_unknown_email_sends_nothing_and_reveals_nothing():
    anon = APIClient()
    res = anon.post("/api/auth/password/reset/request/", {"email": "ghost@example.com"}, format="json")
    assert res.status_code == 200 and res.json()["sent_to"].endswith("@example.com")
    assert django_mail.outbox == []
    # Even a guessed code cannot create or change anything.
    target = mail_utils.key(mail_utils.RESET, "ghost@example.com")
    OTPChallenge.objects.create(target=target, code_hash=mail_utils.hash_code(target, "123456"), expires_at=mail_utils.expiry())
    res = anon.post("/api/auth/password/reset/confirm/", {"email": "ghost@example.com", "code": "123456", "new_password": NEW_PASSWORD}, format="json")
    assert res.status_code == 400 and res.json()["code"] == "otp_invalid"


@pytest.mark.django_db
def test_password_reset_rejects_wrong_code_and_weak_password():
    client, _ = register()
    verify_email(client)
    anon = APIClient()
    anon.post("/api/auth/password/reset/request/", {"email": EMAIL}, format="json")
    bad = anon.post("/api/auth/password/reset/confirm/", {"email": EMAIL, "code": "000000", "new_password": NEW_PASSWORD}, format="json")
    assert bad.status_code == 400 and bad.json()["code"] == "otp_invalid"
    weak = anon.post("/api/auth/password/reset/confirm/", {"email": EMAIL, "code": last_code(), "new_password": "123"}, format="json")
    assert weak.status_code == 400 and "new_password" in weak.json()
    # A weak password must not burn the code: the right code with a good password still works.
    ok = anon.post("/api/auth/password/reset/confirm/", {"email": EMAIL, "code": last_code(), "new_password": NEW_PASSWORD}, format="json")
    assert ok.status_code == 204


@pytest.mark.django_db
def test_server_without_mail_says_so_instead_of_pretending(settings):
    settings.EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
    settings.EMAIL_HOST = ""
    res = APIClient().post("/api/auth/password/reset/request/", {"email": EMAIL}, format="json")
    assert res.status_code == 503 and res.json()["code"] == "email_not_configured"


@pytest.mark.django_db
def test_resend_cooldown_and_hourly_limit(settings):
    settings.OTP_RESEND_SECONDS = 60
    client, _ = register()  # register already sent one code
    res = client.post("/api/auth/email/request/", {}, format="json")
    assert res.status_code == 429 and res.json()["code"] == "otp_wait"
    settings.OTP_RESEND_SECONDS = 0
    settings.OTP_MAX_PER_EMAIL_PER_HOUR = 1
    res = client.post("/api/auth/email/request/", {}, format="json")
    assert res.status_code == 429 and res.json()["code"] == "otp_limit"


@pytest.mark.django_db
def test_smtp_failure_returns_502_without_leaking(settings, monkeypatch):
    client, _ = register()
    from accounts import views

    def boom(*a, **k):
        raise OSError("smtp down")

    monkeypatch.setattr(views.mail, "send_code", boom)
    res = client.post("/api/auth/email/request/", {}, format="json")
    assert res.status_code == 502 and res.json()["code"] == "email_failed"
    assert client.post("/api/auth/email/verify/", {"code": last_code()}, format="json").status_code == 200


@pytest.mark.django_db
def test_signup_code_survives_refresh_and_is_account_bound(monkeypatch):
    codes = iter(["123456", "654321"])
    monkeypatch.setattr("accounts.mail.generate_code", lambda: next(codes))
    first, body = register()
    assert body["email_verification"]["email"] == EMAIL_NORMAL
    second, _ = register("bala")
    assert first.get("/api/auth/me/").json()["email_verification"]["expires_in"] > 0
    path = "/api/auth/email/verify/"
    assert second.post(path, {"code": "123456"}, format="json").status_code == 400
    assert first.post(path, {"code": "123456"}, format="json").status_code == 200
    assert first.post(path, {"code": "123456"}, format="json").status_code == 400


@pytest.mark.django_db
def test_reset_resend_has_generic_response(settings):
    client, _ = register()
    verify_email(client)
    settings.OTP_RESEND_SECONDS = 30
    anon = APIClient()
    for address in [EMAIL, "ghost@example.com"]:
        replies = [anon.post("/api/auth/password/reset/request/", {"email": address}, format="json") for _ in range(2)]
        assert all(r.status_code == 200 for r in replies)
        assert replies[0].json() == replies[1].json()
    assert len(django_mail.outbox) == 1
