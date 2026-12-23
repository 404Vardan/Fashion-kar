"""Mocked HTTP tests for D-019, D-020, and D-022 dedicated test-user live verification scripts."""

from __future__ import annotations

import base64
import json
import sys
from pathlib import Path

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
from signin_test_users import sign_in_test_user  # noqa: E402
from verify_a08_a09_live_tokens import (  # noqa: E402
    assert_no_sensitive_leaks,
    run_live_token_verification,
    run_live_token_verification_split,
    validate_user_token,
)


def _make_jwt(sub: str, role: str, email: str = "") -> str:
    hdr = base64.urlsafe_b64encode(b'{"alg":"HS256"}').decode().rstrip("=")
    payload: dict[str, str] = {"sub": sub, "role": role}
    if email:
        payload["email"] = email
    pld = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode().rstrip("=")
    return f"{hdr}.{pld}.sig"


def test_live_token_verifier_enforces_allowlist_and_preexisting_wardrobe_guard() -> None:
    tok_a = _make_jwt("11111111-1111-1111-1111-111111111111", "authenticated", "real-user@gmail.com")
    tok_b = _make_jwt("22222222-2222-2222-2222-222222222222", "authenticated", "test-b@fashiontwin.test")

    def handler(request: httpx.Request) -> httpx.Response:
        auth = request.headers.get("authorization", "")
        if request.url.path == "/auth/v1/user":
            email = "real-user@gmail.com" if tok_a in auth else "test-b@fashiontwin.test"
            return httpx.Response(200, json={"email": email})
        if request.url.path == "/rest/v1/wardrobe_items" and request.method == "GET":
            return httpx.Response(200, json=[{"id": "existing-1", "extras": {}}])
        return httpx.Response(200, json=[])

    with httpx.Client(transport=httpx.MockTransport(handler)) as http:
        # 1. Empty allowlist aborted
        with pytest.raises(ValueError, match="VERIFY_ALLOWED_EMAILS"):
            run_live_token_verification(
                "https://ixpgejgeccymdlmzoktp.supabase.co",
                "sb_publishable_test",
                tok_a,
                tok_b,
                allowed_emails=set(),
                client=http,
            )

        # 2. Non-allowlisted real account aborted
        with pytest.raises(ValueError, match="not in VERIFY_ALLOWED_EMAILS"):
            run_live_token_verification(
                "https://ixpgejgeccymdlmzoktp.supabase.co",
                "sb_publishable_test",
                tok_a,
                tok_b,
                allowed_emails={"test-a@fashiontwin.test", "test-b@fashiontwin.test"},
                client=http,
            )

        # 3. Allowlisted account with pre-existing wardrobe_items aborted
        tok_test_a = _make_jwt("11111111-1111-1111-1111-111111111111", "authenticated", "test-a@fashiontwin.test")

        def handler_existing(request: httpx.Request) -> httpx.Response:
            if request.url.path == "/auth/v1/user":
                return httpx.Response(200, json={"email": "test-a@fashiontwin.test" if tok_test_a in request.headers.get("authorization", "") else "test-b@fashiontwin.test"})
            if request.url.path == "/rest/v1/wardrobe_items" and request.method == "GET":
                return httpx.Response(200, json=[{"id": "preexisting-user-item", "extras": {}}])
            return httpx.Response(200, json=[])

        with httpx.Client(transport=httpx.MockTransport(handler_existing)) as http2:
            with pytest.raises(ValueError, match="already has 1 wardrobe_items"):
                run_live_token_verification(
                    "https://ixpgejgeccymdlmzoktp.supabase.co",
                    "sb_publishable_test",
                    tok_test_a,
                    tok_b,
                    allowed_emails={"test-a@fashiontwin.test", "test-b@fashiontwin.test"},
                    client=http2,
                )


def test_live_token_verifier_uses_verification_test_prefix_and_redacts_report() -> None:
    srv_tok = _make_jwt("0000", "service_role")
    with pytest.raises(ValueError, match="service_role"):
        validate_user_token(srv_tok, "USER_A_ACCESS_TOKEN")

    tok_a = _make_jwt("11111111-1111-1111-1111-111111111111", "authenticated", "test-a@fashiontwin.test")
    tok_b = _make_jwt("22222222-2222-2222-2222-222222222222", "authenticated", "test-b@fashiontwin.test")
    deleted_buckets: set[str] = set()
    uploaded_paths: list[str] = []
    deleted_prefixes: list[str] = []
    wardrobe_calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal wardrobe_calls
        auth = request.headers.get("authorization", "")
        is_a = tok_a in auth
        path = request.url.path

        if path == "/auth/v1/user":
            return httpx.Response(200, json={"email": "test-a@fashiontwin.test" if is_a else "test-b@fashiontwin.test"})

        if path.startswith("/rest/v1/"):
            if request.method == "POST":
                body_text = request.content.decode("utf-8", errors="ignore")
                if is_a or ("privacy_consents" in path and "22222222-2222-2222-2222-222222222222" in body_text):
                    return httpx.Response(201, json=[{"id": "row-1"}])
                return httpx.Response(403, json={"message": "RLS violation"})
            if request.method == "GET":
                if path == "/rest/v1/wardrobe_items":
                    wardrobe_calls += 1
                    if wardrobe_calls == 1:
                        return httpx.Response(200, json=[])
                    return httpx.Response(200, json=[])
                return httpx.Response(200, json=[])
            if request.method in ("PATCH", "DELETE"):
                return httpx.Response(200, json=[])

        if path.startswith("/storage/v1/object/list/"):
            return httpx.Response(200, json=[])
        if path.startswith("/storage/v1/object/sign/"):
            bucket = path.split("/storage/v1/object/sign/")[1].split("/")[0]
            if not is_a or bucket in deleted_buckets:
                return httpx.Response(404, json={"error": "not_found"})
            return httpx.Response(200, json={"signedURL": "/signed"})
        if path.startswith("/storage/v1/object/authenticated/"):
            return httpx.Response(404, json={"error": "not_found"})
        if path.startswith("/storage/v1/object/"):
            bucket = path.split("/storage/v1/object/")[1].split("/")[0]
            if request.method == "POST":
                if is_a:
                    uploaded_paths.append(path)
                    return httpx.Response(200, json={"Key": "ok"})
                return httpx.Response(403, json={"error": "forbidden"})
            if request.method == "DELETE":
                if is_a:
                    body = json.loads(request.content.decode("utf-8"))
                    deleted_prefixes.extend(body["prefixes"])
                    deleted_buckets.add(bucket)
                    return httpx.Response(200, json=[{"name": "d019.png"}])
                return httpx.Response(200, json=[])
        return httpx.Response(404)

    with httpx.Client(transport=httpx.MockTransport(handler)) as http:
        report = run_live_token_verification(
            "https://ixpgejgeccymdlmzoktp.supabase.co",
            "sb_publishable_test",
            tok_a,
            tok_b,
            allowed_emails={"test-a@fashiontwin.test", "test-b@fashiontwin.test"},
            client=http,
        )

    assert "OVERALL RESULT: PASS" in report
    assert deleted_buckets == {"originals", "cutouts", "inspirations"}
    assert all("/verification-test/" in p for p in uploaded_paths)
    assert all("/verification-test/" in p for p in deleted_prefixes)
    assert tok_a not in report and tok_b not in report
    assert "test-a@fashiontwin.test" not in report
    assert_no_sensitive_leaks(report, sensitive_values=[tok_a, tok_b, "test-a@fashiontwin.test"])

    with httpx.Client(transport=httpx.MockTransport(handler)) as http_split:
        a08, a09 = run_live_token_verification_split(
            "https://ixpgejgeccymdlmzoktp.supabase.co",
            "sb_publishable_test",
            tok_a,
            tok_b,
            allowed_emails={"test-a@fashiontwin.test", "test-b@fashiontwin.test"},
            client=http_split,
        )
    assert "Cross-User Table Isolation" in a08
    assert "Live Storage API Deletion & Embeddings Purge Report" in a09


def test_signin_test_user_prints_no_tokens(capsys: pytest.CaptureFixture[str]) -> None:
    tok = _make_jwt("11111111-1111-1111-1111-111111111111", "authenticated", "test-a@fashiontwin.test")

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/auth/v1/token"
        assert request.headers.get("apikey") == "sb_publishable_test"
        return httpx.Response(200, json={"access_token": tok, "token_type": "bearer"})

    with httpx.Client(transport=httpx.MockTransport(handler)) as http:
        result = sign_in_test_user(
            "https://ixpgejgeccymdlmzoktp.supabase.co",
            "sb_publishable_test",
            "test-a@fashiontwin.test",
            "pass-1234",
            client=http,
        )
    assert result == tok
    captured = capsys.readouterr()
    assert tok not in captured.out
    assert tok not in captured.err
