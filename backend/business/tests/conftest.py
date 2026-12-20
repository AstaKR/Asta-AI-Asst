import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

PASSWORD = "c0rrect-Horse-battery"


def login(username: str) -> APIClient:
    c = APIClient()
    assert c.login(username=username, password=PASSWORD)
    return c


@pytest.fixture
def owner_client(db):
    get_user_model().objects.create_user(username="owner", password=PASSWORD)
    return login("owner")


@pytest.fixture
def make_business(db):
    """Returns (business, owner_client, staff_client)."""
    from business.models import Business, BusinessMember

    def make(name="Sri Clinic"):
        user = get_user_model()
        owner = user.objects.create_user(username=f"o-{name}", password=PASSWORD)
        staff = user.objects.create_user(username=f"s-{name}", password=PASSWORD)
        biz = Business.create_for(owner, name)
        BusinessMember.objects.create(business=biz, user=staff, role="staff")
        return biz, login(owner.username), login(staff.username)

    return make
