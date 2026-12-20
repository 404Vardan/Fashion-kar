# Spike S2 Report — Wardrobe Matching Quality

- **Queries evaluated:** 5 (wardrobe size: 5)
- **Run max spend budget (`--max-spend-usd`):** $1.0000

| Candidate | Mode | Top-3 Recall | Mean Latency (ms) | Total Cost (USD) | Status (bar >= 75%) |
|---|---|---:|---:|---:|---|
| `baseline` | `attribute_only` | 100.0% | 0.4 | $0.0000 | PASS |
| `fake` | `hybrid` | 100.0% | 0.5 | $0.0000 | PASS |

> **DRY-RUN SAMPLE REPORT (5 FAKE ITEMS — FORMAT PREVIEW ONLY)**
> Generated end-to-end from 5 synthetic `taxonomy.json` v1.1.0 CSV rows (`kurta`, `pyjama`, `saree`, `joggers`, `tie`).

## Projected Vendor Cost Preview (`D-015`, full R0 scale = 60 wardrobe + 40 queries)

| Candidate | Model | Projected 5-Item Cost (USD) | Projected Full R0 Cost (USD) |
|---|---|---:|---:|
| `jina_clip_v2` | `jina-clip-v2` | $0.0050 | $0.0500 |
| `fashion_siglip_hf` | `Marqo/marqo-fashionSigLIP` | $0.0040 | $0.0400 |
