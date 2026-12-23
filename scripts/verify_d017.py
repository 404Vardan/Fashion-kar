"""D-017 Verification Script:
1. --mode local-audit: verifies no service-role / secret keys exist in git-tracked files, web/.env.local, or web/.next/ bundle.
2. --mode live-anon-check: verifies the publishable key cannot read protected tables or private storage buckets on ixpgejgeccymdlmzoktp.
"""

from __future__ import annotations

import argparse
import os
import re
import subprocess
import sys
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
EXPECTED_REF = "ixpgejgeccymdlmzoktp"
SECRET_PATTERNS = [
    re.compile(r"sb_secret_[A-Za-z0-9_\-]+"),
    re.compile(r"SUPABASE_SERVICE_ROLE_KEY\s*=\s*['\"]?eyJ[A-Za-z0-9_\-\.]+"),
    re.compile(r"sk-[A-Za-z0-9]{20,}"),
    re.compile(r"sk-ant-[A-Za-z0-9\-]{20,}"),
    re.compile(r"AIza[0-9A-Za-z\-_]{35}"),
    re.compile(r"eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{4,}"),
    re.compile(r"/storage/v1/object/sign/[^|\s\"'\)]+\?token="),
]


def _scan_text(label: str, text: str, findings: list[str]) -> None:
    for pat in SECRET_PATTERNS:
        if pat.search(text):
            findings.append(f"SECRET MATCH ({pat.pattern}) in {label}")


def run_local_audit() -> int:
    findings: list[str] = []

    # 1. Scan git-tracked files and any untracked docs/*.md
    tracked = set(subprocess.check_output(["git", "ls-files"], cwd=ROOT, text=True).splitlines())
    docs_dir = ROOT / "docs"
    if docs_dir.is_dir():
        for doc_file in docs_dir.rglob("*.md"):
            tracked.add(str(doc_file.relative_to(ROOT)).replace("\\", "/"))
    for rel in sorted(tracked):
        p = ROOT / rel
        if not p.is_file():
            continue
        if rel.endswith((".xlsx", ".png", ".jpg", ".jpeg", ".webp", ".ico")):
            continue
        try:
            content = p.read_text(encoding="utf-8", errors="ignore")
            _scan_text(f"git:{rel}", content, findings)
        except OSError:
            pass

    # 2. Scan web/.env.local
    env_local = ROOT / "web" / ".env.local"
    if env_local.is_file():
        env_text = env_local.read_text(encoding="utf-8")
        if "service_role" in env_text.lower() or "sb_secret_" in env_text:
            findings.append("web/.env.local contains a service_role or sb_secret_ key")
        _scan_text("web/.env.local", env_text, findings)

    # 3. Scan built web/.next/static bundle
    next_static = ROOT / "web" / ".next" / "static"
    if next_static.is_dir():
        for f in next_static.rglob("*.js"):
            content = f.read_text(encoding="utf-8", errors="ignore")
            _scan_text(f"bundle:{f.relative_to(ROOT)}", content, findings)
            if "service_role" in content:
                findings.append(f"Literal 'service_role' found in {f.relative_to(ROOT)}")

    if findings:
        print("D-017 LOCAL AUDIT FAILED:", file=sys.stderr)
        for item in findings:
            print(f"  - {item}", file=sys.stderr)
        return 1

    print("PASS (D-017 local-audit): Zero service-role, sb_secret_, or vendor API keys found in git, web/.env.local, or web/.next/static.")
    return 0


def run_live_anon_check() -> int:
    env_local = ROOT / "web" / ".env.local"
    url = os.getenv("NEXT_PUBLIC_SUPABASE_URL", "")
    key = os.getenv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "")
    if env_local.is_file():
        for line in env_local.read_text(encoding="utf-8").splitlines():
            if line.startswith("NEXT_PUBLIC_SUPABASE_URL="):
                url = line.split("=", 1)[1].strip()
            elif line.startswith("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="):
                key = line.split("=", 1)[1].strip()

    if EXPECTED_REF not in url:
        print(f"D-017 ABORT: URL {url!r} does not match expected project ref {EXPECTED_REF}", file=sys.stderr)
        return 2
    if not key:
        print("Missing NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", file=sys.stderr)
        return 2

    headers = {"apikey": key, "Authorization": f"Bearer {key}"}
    tables = (
        "profiles", "privacy_consents", "wardrobe_items", "garment_images",
        "garment_embeddings", "outfits", "outfit_items", "inspiration_uploads",
        "extracted_garments", "inspiration_matches", "jobs", "ai_usage",
    )
    with httpx.Client(timeout=15.0) as client:
        for table in tables:
            for suffix in ("", "?user_id=eq.11111111-1111-1111-1111-111111111111"):
                r = client.get(f"{url}/rest/v1/{table}?select=*&limit=1{('&' + suffix[1:]) if suffix else ''}", headers=headers)
                if r.status_code == 200 and r.json() != []:
                    print(f"FAIL: anon/publishable key read rows from {table}: {r.json()}", file=sys.stderr)
                    return 1
            print(f"  [OK] {table}: HTTP {r.status_code} (blocked/empty for publishable key)")
        for bucket in ("originals", "cutouts", "inspirations"):
            r = client.post(
                f"{url}/storage/v1/object/list/{bucket}",
                headers={**headers, "Content-Type": "application/json"},
                json={"prefix": "", "limit": 1},
            )
            if r.status_code == 200 and len(r.json()) > 0:
                print(f"FAIL: anon/publishable key listed objects in private bucket {bucket}", file=sys.stderr)
                return 1
            print(f"  [OK] bucket:{bucket}: HTTP {r.status_code} (cannot list objects)")

    print(f"PASS (D-017 live-anon-check): Publishable key on {EXPECTED_REF} cannot read protected tables or private buckets.")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=["local-audit", "live-anon-check"], required=True)
    args = parser.parse_args()
    if args.mode == "local-audit":
        return run_local_audit()
    return run_live_anon_check()


if __name__ == "__main__":
    raise SystemExit(main())
