# Garment recognition evaluation set

Real outfit photos and screenshots, hand-labelled, used to measure how well the vision
provider recognises garments (`python -m app.spikes.vision_eval`).

## Adding photos

- Put images in `eval/vision/photos/` (JPEG, PNG or WebP). Only add photos we are allowed
  to use, and keep faces of people who have not agreed out of the set.
- Aim for 100 to 200 photos, mixing Indian and Western looks, mirror selfies, street
  shots and Pinterest or Instagram screenshots.
- Photos are not committed to the public repo: `photos/` is git-ignored.

## Labelling

Copy `labels.example.json` to `labels.json` and add one entry per photo. Label every
garment the main person wears, using category ids from `taxonomy/taxonomy.json`:

| Field | Example | Notes |
|---|---|---|
| `slot` | `top` | top, bottom, one_piece, outer, footwear, bag, accessory |
| `category` | `kurta` | must be a taxonomy category id |
| `family` | `indian` | indian, western or universal |
| `color_hex` | `#F2EADB` | the dominant fabric colour, picked from the photo |
| `color_name` | `ivory` | plain words, for the report |
| `pattern` | `embroidered` | solid, stripe, check, floral, print, embroidered, other |

## Running

```bash
cd api
python -m app.spikes.vision_eval --dataset ../eval/vision/labels.json --mode gemini --max-spend-usd 0.50 --yes --out ../docs/vision-eval-report.md
```

Colour counts as correct when it is within ΔE2000 15 of the label. The bars to pass are
85% garments found, 75% category, 80% colour and 70% pattern.
