"""Phone-primary login (owner Dec 13): student/parent/teacher log in
by phone number; email is optional legacy login."""

from app.contacts import normalize_phone
from app.models import User
from app.security import hash_password
from tests.helpers import STRONG_PASSWORD, client  # noqa: F401


def test_normalize_egyptian_forms():
    assert normalize_phone("01012345678") == "+201012345678"
    assert normalize_phone("+20 101 234 5678") == "+201012345678"
    assert normalize_phone("00201012345678") == "+201012345678"
    assert normalize_phone("201012345678") == "+201012345678"
    assert normalize_phone("٠١٠١٢٣٤٥٦٧٨") == "+201012345678"
    assert normalize_phone("0212345678") is None


async def _phone_user(session, phone="+201012345678", email=None):
    user = User(
        email=email,
        phone=phone,
        full_name="Phone User",
        password_hash=hash_password(STRONG_PASSWORD),
    )
    session.add(user)
    await session.commit()
    return user


async def test_login_by_phone_all_forms(client, session):
    await _phone_user(session)
    for identifier in (
        "01012345678",
        "+201012345678",
        "00201012345678",
        "٠١٠١٢٣٤٥٦٧٨",
    ):
        response = await client.post(
            "/api/v1/auth/login",
            json={"identifier": identifier, "password": STRONG_PASSWORD},
        )
        assert response.status_code == 200, (identifier, response.text)
        client.cookies.clear()


async def test_legacy_email_login_still_works(client, session):
    await _phone_user(session, phone="+201512345678", email="legacy@example.com")
    response = await client.post(
        "/api/v1/auth/login",
        json={"email": "legacy@example.com", "password": STRONG_PASSWORD},
    )
    assert response.status_code == 200, response.text


async def test_wrong_phone_password_rejected(client, session):
    await _phone_user(session, phone="+201212345678")
    response = await client.post(
        "/api/v1/auth/login",
        json={"identifier": "01212345678", "password": "WrongPass123!"},
    )
    assert response.status_code == 401


async def test_trial_application_phone_only(client, session):
    response = await client.post(
        "/api/v1/trial-applications",
        json={
            "full_name": "Teacher Phone",
            "phone": "01112345678",
            "password": STRONG_PASSWORD,
            "subject": "English",
            "grades": ["prep1"],
            "area": "Manty",
            "student_count": 50,
            "identity_note": "Center in Manty",
        },
    )
    assert response.status_code == 201, response.text
    # Duplicate pending phone is refused.
    again = await client.post(
        "/api/v1/trial-applications",
        json={
            "full_name": "Teacher Phone",
            "phone": "+201112345678",
            "password": STRONG_PASSWORD,
            "subject": "English",
            "grades": ["prep1"],
            "area": "Manty",
            "student_count": 50,
            "identity_note": "Center in Manty",
        },
    )
    assert again.status_code == 409, again.text


async def test_frontend_phone_payload_shape_accepted(client, session):
    """Regression: phone login must not 422 from legacy email field."""
    await _phone_user(session, phone="+201099998888")
    response = await client.post(
        "/api/v1/auth/login",
        json={
            "identifier": "01099998888",
            "phone": "01099998888",
            "password": STRONG_PASSWORD,
        },
    )
    assert response.status_code == 200, response.text


async def test_legacy_retry_payload_shape_accepted(client, session):
    """Frontend split-deploy retry: identifier+phone+email(=phone)
    must also log in on the current API (identifier wins, the legacy
    email key carries no format validation on LoginRequest)."""
    await _phone_user(session, phone="+201077776666")
    response = await client.post(
        "/api/v1/auth/login",
        json={
            "identifier": "01077776666",
            "phone": "01077776666",
            "email": "01077776666",
            "password": STRONG_PASSWORD,
        },
    )
    assert response.status_code == 200, response.text
