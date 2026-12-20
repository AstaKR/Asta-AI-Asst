from quick.models import QuickUsage


def test_create_business_returns_201_and_owner(owner_client):
    res = owner_client.post("/api/business/", {"name": "Sri Clinic"}, format="json")
    assert res.status_code == 201, res.content
    body = res.json()
    assert body["name"] == "Sri Clinic" and body["status"] == "trial" and body["role"] == "owner"


def test_second_business_is_409(owner_client):
    assert owner_client.post("/api/business/", {"name": "A"}, format="json").status_code == 201
    assert owner_client.post("/api/business/", {"name": "B"}, format="json").status_code == 409


def test_me_requires_membership(owner_client):
    res = owner_client.get("/api/business/me/")
    assert res.status_code == 404 and res.json()["detail"] == "You do not have a business yet."


def test_me_reports_plan_and_minutes_used(make_business):
    biz, owner, _ = make_business()
    QuickUsage.objects.create(user=biz.service_user, kind="speech", target_language="ta", stt_seconds=90)
    body = owner.get("/api/business/me/").json()
    assert body["minutes_used"] == 1.5 and body["minutes_cap"] == 300
    assert body["plan"]["counter_devices"] == 2 and body["devices"] == []


def test_staff_cannot_set_pin(make_business):
    _, _, staff = make_business()
    assert staff.put("/api/business/pin/", {"pin": "1234"}, format="json").status_code == 403


def test_owner_sets_pin_and_it_is_stored_hashed(make_business):
    biz, owner, _ = make_business()
    assert owner.put("/api/business/pin/", {"pin": "123456"}, format="json").status_code == 204
    biz.refresh_from_db()
    assert biz.counter_pin_hash and "123456" not in biz.counter_pin_hash


def test_pin_must_be_4_to_6_digits(make_business):
    _, owner, _ = make_business()
    for bad in ("12", "abcd", "1234567"):
        assert owner.put("/api/business/pin/", {"pin": bad}, format="json").status_code == 400
