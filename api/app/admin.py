"""Operator dashboard data (/v1/admin/overview).

Only accounts listed in ADMIN_USER_IDS (comma-separated Supabase user UUIDs) may read it. With
Supabase configured the numbers come from the admin_overview() SQL function (service_role only);
in local demo mode they are worked out from the in-memory store, so the page can be tried
without a database. Either way the result is aggregate: no emails, names, photos or prompts.
"""

from __future__ import annotations

import os
from collections import Counter
from datetime import UTC, datetime, timedelta
from typing import Any

from app.store import InMemoryStore


def admin_user_ids() -> set[str]:
    raw = os.getenv("ADMIN_USER_IDS", "")
    return {part.strip() for part in raw.split(",") if part.strip()}


def is_admin(user_id: str) -> bool:
    return user_id in admin_user_ids()


def memory_overview(store: InMemoryStore, days: int = 14) -> dict[str, Any]:
    """Same shape as the SQL admin_overview(), from the in-memory demo store."""
    now = datetime.now(UTC)
    day_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    month_start = day_start.replace(day=1)
    days = max(1, min(days, 90))

    garments = list(store.wardrobe.values())
    usage = store.usage
    jobs = list(store.jobs.values())
    users = {w.user_id for w in garments} | {j.user_id for j in jobs} | {u.user_id for u in usage}

    def on(day: datetime, at: datetime) -> bool:
        return day <= at < day + timedelta(days=1)

    daily = []
    for i in range(days - 1, -1, -1):
        d = day_start - timedelta(days=i)
        active = {j.user_id for j in jobs if on(d, j.created_at)} | {u.user_id for u in usage if on(d, u.created_at)}
        daily.append({
            "day": d.strftime("%Y-%m-%d"),
            "signups": 0,
            "active_users": len(active),
            # demo closet items carry no timestamp, so count finished analysis jobs instead
            "garments": sum(1 for j in jobs if j.job_type == "garment_analyze" and j.status == "succeeded" and on(d, j.created_at)),
            "outfits": 0,
            "inspirations": 0,
            "ai_spend_usd": round(sum(u.estimated_cost_usd for u in usage if on(d, u.created_at)), 6),
        })

    per_user = Counter(w.user_id for w in garments)
    failed = sorted((j for j in jobs if j.status == "failed"), key=lambda j: j.updated_at, reverse=True)[:10]
    waiting = [j for j in jobs if j.status == "queued"]
    month_usage = [u for u in usage if u.created_at >= month_start]
    by_feature: dict[str, float] = {}
    for u in month_usage:
        by_feature[u.feature] = round(by_feature.get(u.feature, 0.0) + u.estimated_cost_usd, 4)

    return {
        "generated_at": now.isoformat(),
        "totals": {
            "users": len(users),
            "consented_users": len(users),
            "garments": len(garments),
            "outfits": 0,
            "inspirations": len(store.inspirations),
            "active_7d": len(
                {j.user_id for j in jobs if j.created_at >= day_start - timedelta(days=6)}
                | {u.user_id for u in usage if u.created_at >= day_start - timedelta(days=6)}
            ),
            "users_with_5_garments": sum(1 for n in per_user.values() if n >= 5),
        },
        "daily": daily,
        "jobs": {
            "last_24h": dict(Counter(j.status for j in jobs if j.created_at >= now - timedelta(hours=24))),
            "waiting": len(waiting),
            "oldest_waiting_seconds": int((now - min(j.created_at for j in waiting)).total_seconds()) if waiting else 0,
            "recent_failures": [
                {"type": j.job_type, "error_code": j.error_code or "UNKNOWN", "at": j.updated_at.isoformat()}
                for j in failed
            ],
        },
        "ai": {
            "today_usd": round(sum(u.estimated_cost_usd for u in usage if u.created_at >= day_start and u.feature != "spike"), 6),
            "month_usd": round(sum(u.estimated_cost_usd for u in month_usage), 6),
            "month_by_feature": by_feature,
            "month_failed_calls": sum(1 for u in month_usage if not u.succeeded),
        },
    }
