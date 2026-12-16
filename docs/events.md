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
