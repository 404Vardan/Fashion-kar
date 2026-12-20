# Spike S1 Report — Detection & Attributes

- **Dataset screenshots:** 4
- **Run max spend budget (`--max-spend-usd`):** $1.0000

| Candidate | Slot Acc | Colour Acc | Pattern Acc | Mean Latency (ms) | Total Cost (USD) | Status |
|---|---:|---:|---:|---:|---:|---|
| `fake` | 40.0% | 0.0% | 40.0% | 0.2 | $0.0000 | BELOW_BAR |

> **DRY-RUN SAMPLE REPORT (5 FAKE ITEMS — FORMAT PREVIEW ONLY)**
> Generated end-to-end from 5 synthetic `taxonomy.json` v1.1.0 CSV rows (`kurta`, `pyjama`, `saree`, `joggers`, `tie`).

## Projected Vendor Cost Preview (`D-015`, full R0 scale = 100 screenshots)

| Candidate | Model | Projected 5-Item Cost (USD) | Projected Full R0 Cost (USD) |
|---|---|---:|---:|
| `gemini_vlm` | `gemini-2.5-flash` | $0.0019 | $0.0480 |
| `openai_vlm` | `gpt-4.1-mini` | $0.0051 | $0.1280 |
| `anthropic_vlm` | `claude-sonnet-4-5` | $0.0432 | $1.0800 |
| `open_seg_hf` | `segformer_b2_clothes` | $0.0080 | $0.2000 |
