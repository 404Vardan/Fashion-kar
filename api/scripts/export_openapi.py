"""Export FastAPI OpenAPI schema to api/openapi.json for frontend typegen."""

from __future__ import annotations

import json
from pathlib import Path

from app.main import app


def main() -> None:
    out_path = Path(__file__).resolve().parents[1] / "openapi.json"
    schema = app.openapi()
    out_path.write_text(json.dumps(schema, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote OpenAPI schema to {out_path}")


if __name__ == "__main__":
    main()
