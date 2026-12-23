r"""D-022 Dedicated Test-User Sign-In & Live Verification Helper.

Authenticates two dedicated email+password test accounts against Supabase Auth
using ONLY the public publishable key (`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`),
holds access tokens strictly in memory (NEVER prints tokens or passwords),
records required closed-beta consents (`v1-beta-2026-12`), and optionally runs
`verify_a08_a09_live_tokens.run_live_token_verification`.

Usage (PowerShell):
  $env:VERIFY_ALLOWED_EMAILS = "test-a@fashiontwin.test,test-b@fashiontwin.test"
  .\api\.venv\Scripts\python.exe .\scripts\signin_test_users.py --out .\docs\verification-A08-live.md
"""

from __future__ import annotations

import argparse
import getpass
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

import httpx

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from verify_a08_a09_live_tokens import (  # noqa: E402
    EXPECTED_REF,
    _load_supabase_env,
    parse_allowed_emails,
    run_live_token_verification_split,
    validate_user_token,
)


def sign_in_test_user(
    supabase_url: str,
    publishable_key: str,
    email: str,
    password: str,
    client: httpx.Client | None = None,
) -> str:
    """Sign in via email+password using publishable key only; return access_token in memory."""
    clean_url = supabase_url.rstrip("/")
    if EXPECTED_REF not in clean_url:
        raise ValueError(f"D-017 ABORT: Supabase URL {clean_url!r} does not target {EXPECTED_REF}")
    if not publishable_key or "secret" in publishable_key.lower() or "service_role" in publishable_key.lower():
        raise ValueError("D-022 ABORT: Publishable key only; secret/service_role keys are forbidden.")
    if not email.strip() or not password:
        raise ValueError("Both email and password are required for test-user sign-in.")

    owns = client is None
    http = client or httpx.Client(timeout=20.0)
    try:
        resp = http.post(
            f"{clean_url}/auth/v1/token?grant_type=password",
            headers={
                "apikey": publishable_key,
                "Content-Type": "application/json",
            },
            json={"email": email.strip(), "password": password},
        )
        if resp.status_code >= 400:
            raise RuntimeError(f"Test-user sign-in failed (HTTP {resp.status_code}). Check Email provider and credentials.")
        data = resp.json()
        access_token = str(data.get("access_token", "")).strip()
        if not access_token:
            raise RuntimeError("Supabase auth response did not include an access_token.")
        # Never print or log access_token
        validate_user_token(access_token, "test-user")
        return access_token
    finally:
        if owns:
            http.close()


def ensure_test_user_consents(
    supabase_url: str,
    publishable_key: str,
    access_token: str,
    client: httpx.Client | None = None,
) -> None:
    """Record required v1-beta-2026-12 consents (18+ and ai_processing) for a test user."""
    user_id = validate_user_token(access_token, "test-user")
    now_iso = datetime.now(timezone.utc).isoformat()
    owns = client is None
    http = client or httpx.Client(timeout=20.0)
    try:
        r = http.post(
            f"{supabase_url.rstrip('/')}/rest/v1/privacy_consents?on_conflict=user_id,purpose",
            headers={
                "apikey": publishable_key,
                "Authorization": f"Bearer {access_token}",
                "Content-Type": "application/json",
                "Prefer": "resolution=merge-duplicates,return=minimal",
            },
            json=[
                {
                    "user_id": user_id,
                    "purpose": "age_18_plus",
                    "granted": True,
                    "consent_version": "v1-beta-2026-12",
                    "granted_at": now_iso,
                },
                {
                    "user_id": user_id,
                    "purpose": "ai_processing",
                    "granted": True,
                    "consent_version": "v1-beta-2026-12",
                    "granted_at": now_iso,
                },
            ],
        )
        if r.status_code >= 400:
            raise RuntimeError(f"Failed to record test-user consents (HTTP {r.status_code}).")
    finally:
        if owns:
            http.close()


def _prompt_credentials(label: str, email_env: str, password_env: str) -> tuple[str, str]:
    email = os.getenv(email_env, "").strip()
    if not email:
        email = input(f"{label} email: ").strip()
    password = os.getenv(password_env, "")
    if not password:
        password = getpass.getpass(f"{label} password (hidden): ")
    return email, password


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="D-022 Dedicated Test-User Sign-In & Live Verification")
    parser.add_argument("--out-a08", type=Path, default=SCRIPT_DIR.parent / "docs" / "verification-A08-live.md")
    parser.add_argument("--out-a09", type=Path, default=SCRIPT_DIR.parent / "docs" / "verification-A09-live.md")
    parser.add_argument("--check-only", action="store_true", help="Only sign in both test users and record consents.")
    args = parser.parse_args(argv)

    allowed = parse_allowed_emails()
    if not allowed:
        print(
            "D-022 SAFETY ABORT: Set VERIFY_ALLOWED_EMAILS to a comma-separated list of dedicated test-user emails.",
            file=sys.stderr,
        )
        return 2

    email_a, pass_a = _prompt_credentials("Test User A", "TEST_USER_A_EMAIL", "TEST_USER_A_PASSWORD")
    email_b, pass_b = _prompt_credentials("Test User B", "TEST_USER_B_EMAIL", "TEST_USER_B_PASSWORD")

    if email_a.lower() not in allowed or email_b.lower() not in allowed:
        print(
            "D-022 SAFETY ABORT: Both test user emails must be listed in VERIFY_ALLOWED_EMAILS.",
            file=sys.stderr,
        )
        return 2
    if email_a.lower() == email_b.lower():
        print("D-022 ERROR: Test User A and Test User B must be two distinct accounts.", file=sys.stderr)
        return 2

    url, pub_key = _load_supabase_env()
    with httpx.Client(timeout=20.0) as http:
        tok_a = sign_in_test_user(url, pub_key, email_a, pass_a, client=http)
        tok_b = sign_in_test_user(url, pub_key, email_b, pass_b, client=http)
        ensure_test_user_consents(url, pub_key, tok_a, client=http)
        ensure_test_user_consents(url, pub_key, tok_b, client=http)
        print("Test User A and Test User B signed in and consents recorded (0 tokens printed).")

        if args.check_only:
            return 0

        report_a08, report_a09 = run_live_token_verification_split(
            url,
            pub_key,
            tok_a,
            tok_b,
            allowed_emails=allowed,
            client=http,
        )

    args.out_a08.parent.mkdir(parents=True, exist_ok=True)
    args.out_a08.write_text(report_a08, encoding="utf-8")
    args.out_a09.parent.mkdir(parents=True, exist_ok=True)
    args.out_a09.write_text(report_a09, encoding="utf-8")
    print(f"Wrote redacted A-08 report to {args.out_a08} and A-09 report to {args.out_a09}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
