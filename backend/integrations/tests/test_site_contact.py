import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from integrations.models import SecretAuditLog, SiteContact

pytestmark = pytest.mark.django_db
DETAILS = {"business_name": "Asta", "email": "help@example.com", "phone": "+91 90000 00000", "address": "1 Main Road, Chennai"}


def client_for(name, **extra):
    c = APIClient()
    c.force_authenticate(get_user_model().objects.create_user(username=name, password="x", **extra))
    return c


def test_public_reads_what_an_admin_saved():
    public = APIClient()
    assert public.get("/api/site-contact/").json() == {"business_name": "", "email": "", "phone": "", "address": ""}
    admin = client_for("admin", is_staff=True)
    assert admin.put("/api/admin/site-contact/", DETAILS, format="json").status_code == 200
    assert admin.put("/api/admin/site-contact/", {"phone": ""}, format="json").status_code == 200
    assert public.get("/api/site-contact/").json() == {**DETAILS, "phone": ""}
    assert SiteContact.objects.count() == 1 and SecretAuditLog.objects.filter(name="site_contact").count() == 2


def test_only_admins_write_and_the_email_is_checked():
    assert APIClient().put("/api/admin/site-contact/", DETAILS, format="json").status_code in (401, 403)
    assert client_for("user").put("/api/admin/site-contact/", DETAILS, format="json").status_code == 403
    assert client_for("admin", is_staff=True).put("/api/admin/site-contact/", {"email": "nope"}, format="json").status_code == 400
