"""Weekly outfit idea email: one outfit from each subscriber's own closet, no AI cost.

Only people who turned "Weekly outfit idea" on in Profile get it. Run once a week, e.g. from Cloud
Scheduler as a Cloud Run job: `python -m app.weekly_email`. Safe to re-run: each person gets at
most one email per ISO week (the send log keys it by week).
"""

from __future__ import annotations

import asyncio
import logging
import os
from datetime import UTC, datetime

from app.engines.stylist import suggest_outfits
from app.job_store import SupabaseJobStore
from app.notify import EmailConfig, Mailer
from app.providers.fakes import FakeExplainer
from app.schemas import OutfitScoreContext, WardrobeItem
from app.supabase_repo import SupabaseUserBridge
from app.worker import mint_user_token

log = logging.getLogger("fashion_twin.weekly_email")


def week_ref(now: datetime | None = None) -> str:
    year, week, _ = (now or datetime.now(UTC)).isocalendar()
    return f"{year}-W{week:02d}"


async def pick_outfit(wardrobe: list[WardrobeItem], week: str) -> dict | None:
    """A good outfit from the closet, rotating through the top few so it changes week to week."""
    # the explainer here is the zero-cost template one: this email never calls a paid model
    _, cards, _ = await suggest_outfits(wardrobe, "", FakeExplainer(), OutfitScoreContext(occasion="casual"), max_outfits=4)
    if not cards:
        return None
    card = cards[int(week.rsplit("W", 1)[1]) % len(cards)]
    best = max(card.score.dimensions, key=lambda d: d.score) if card.score.dimensions else None
    why = f"{card.score.qualitative_label}. It scores best on {best.note}." if best and best.note else card.score.qualitative_label
    return {"items": card.items_summary, "item_ids": card.item_ids, "why": why}


async def run(jobs: SupabaseJobStore, bridge: SupabaseUserBridge, jwt_secret: str, mailer: Mailer, week: str) -> int:
    sent = 0
    for user_id in await jobs.weekly_outfit_subscribers():
        try:
            token = mint_user_token(user_id, jwt_secret, bridge.supabase_url)
            wardrobe = await bridge.list_wardrobe(user_id, token)
            if len(wardrobe) < 3:
                continue  # too few pieces for a real suggestion
            ctx = await pick_outfit(wardrobe, week)
            if ctx and await mailer.send(user_id, "weekly_outfit", week, ctx):
                sent += 1
        except Exception:
            log.exception("weekly email: skipped one subscriber")
    return sent


async def main() -> None:
    logging.basicConfig(level=logging.INFO)
    jobs = SupabaseJobStore.from_env()
    jwt_secret = (os.getenv("SUPABASE_JWT_SECRET") or "").strip()
    cfg = EmailConfig.from_env()
    if jobs is None or not jwt_secret or cfg is None:
        raise SystemExit("Set SUPABASE_URL, SUPABASE_SECRET_KEY, SUPABASE_JWT_SECRET, RESEND_API_KEY and EMAIL_FROM.")
    week = week_ref()
    sent = await run(jobs, SupabaseUserBridge(), jwt_secret, Mailer(cfg, jobs), week)
    log.info("weekly outfit emails sent for %s: %d", week, sent)


if __name__ == "__main__":
    asyncio.run(main())
