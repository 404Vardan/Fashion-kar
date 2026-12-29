from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import create_app


def test_every_response_has_a_request_id_and_keeps_a_sane_incoming_one() -> None:
    client = TestClient(create_app())
    r = client.get("/v1/health")
    assert r.status_code == 200 and len(r.headers["x-request-id"]) == 32
    r = client.get("/v1/health", headers={"x-request-id": "support-ticket-1234"})
    assert r.headers["x-request-id"] == "support-ticket-1234"
    r = client.get("/v1/health", headers={"x-request-id": "bad id\nwith newline"})
    assert r.headers["x-request-id"] != "bad id\nwith newline"


def test_unhandled_errors_are_a_clean_500_without_internals() -> None:
    app = create_app()

    @app.get("/boom")
    async def boom() -> None:
        raise RuntimeError("secret internal detail")

    r = TestClient(app, raise_server_exceptions=False).get("/boom")
    assert r.status_code == 500
    body = r.json()
    assert "secret" not in r.text and body["request_id"] and r.headers["x-request-id"] == body["request_id"]
