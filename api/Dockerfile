# Build from the repo root so taxonomy/ sits beside api/, where app/taxonomy.py expects it:
#   docker build -f api/Dockerfile -t fashion-twin-api .
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /srv
COPY taxonomy/ taxonomy/
COPY api/pyproject.toml api/
COPY api/app/ api/app/
COPY api/config/ api/config/

# Editable install keeps the code in /srv/api, so the repo-relative paths in app/ still resolve
RUN pip install -e ./api && useradd --create-home --uid 10001 appuser

WORKDIR /srv/api
USER appuser
EXPOSE 8000

# Cloud Run sets PORT; default to 8000 locally
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
