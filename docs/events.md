# PostHog Product Analytics Allowlist (WO-C.11)

**Strict Privacy Rule:**
- Never send user photographs, storage paths, signed URLs, raw stylist prompts, body measurements, or PII (name, email, phone) in any event property.
- Only anonymous internal IDs (`user_id` hash or UUID), enum tags, durations, and boolean/numeric counts are permitted.

## Allowlisted Events (R1)

| Event Name | Trigger | Allowed Properties |
|---|---|---|
| `onboarding_completed` | User records 18+ consent and saves initial style preferences | `style_count` (int) |
| `garment_upload_started` | User submits 1+ wardrobe photos for analysis | `item_count` (int), `source` (`camera` \| `gallery`) |
| `garment_analysis_succeeded` | Garment analysis job completes | `duration_ms` (int), `family` (`western` \| `indian` \| `universal`), `slot` (string) |
| `garment_analysis_failed` | Garment analysis job fails | `error_code` (string) |
| `garment_tag_edited` | User manually edits an AI-detected attribute | `field_name` (string) |
| `outfit_saved` | User saves an outfit in Outfit Builder | `item_count` (int), `score_label` (string), `source` (`manual` \| `recreate` \| `stylist`) |
| `inspiration_uploaded` | User uploads an inspiration screenshot | `source_hint` (`pinterest` \| `instagram` \| `other`) |
| `recreate_completed` | Inspiration matching job finishes | `duration_ms` (int), `detected_count` (int), `exact_or_close_count` (int), `missing_count` (int) |
| `recreate_option_saved` | User saves Option A, B, or C from Recreate | `option` (`A` \| `B` \| `C`) |
| `stylist_prompt_sent` | User sends a stylist chat request | `prompt_length_bucket` (`short` \| `medium` \| `long`), `returned_outfits` (int) |
| `quota_limit_reached` | Server blocks an AI call due to daily cap (`A-11`) | `feature` (string) |
| `data_deletion_requested` | User triggers photo, Fashion Twin, or account deletion | `scope` (`photos` \| `fashion_twin` \| `account`) |
| `tryon_completed` | A virtual try-on image comes back | `duration_ms` (int), `garment_count` (int) |
| `look_view_changed` | User switches Outfit Builder between flat lay and 3D, or opens a closet piece in the garment viewer | `view` (`flat` \| `3d` \| `garment_3d`) |
| `outfit_planned` | An outfit is put on a day in the calendar | `source` (`pick` \| `suggest` \| `builder`), `item_count` (int) |
| `outfit_marked_worn` | A planned outfit is marked as worn | — |
| `pro_checkout_opened` | User presses Go Pro | `from` (`pricing` \| `profile`) |
| `pro_upgraded` | Payment verified and the account is on Pro | — |
| `pro_cancelled` | User cancels Pro (it stays on until the paid month ends) | — |
| `$pageview` | Page change (path only, query string removed) | none |

Every event also carries `demo` (bool) and PostHog's own device-class fields (browser, OS, screen size, page path).

## How it is enforced (`web/src/lib/analytics.ts`)

- Off unless `NEXT_PUBLIC_POSTHOG_KEY` is set (`NEXT_PUBLIC_POSTHOG_HOST` defaults to `https://us.i.posthog.com`; use `https://eu.i.posthog.com` for an EU project). posthog-js loads on first use, not with the app shell.
- Off when the browser sends Global Privacy Control or Do Not Track, or the user switches "Share anonymous usage" off in Profile.
- No autocapture, session recording, heatmaps, surveys, campaign or referrer capture; sessionStorage persistence (an anonymous id for the open tab only; no cookies, nothing that outlives the tab).
- `before_send` drops any event not in this table and any property not listed for it, and strips query strings from URLs.
- Users are identified by their Supabase UUID only.
