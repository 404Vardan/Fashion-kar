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

# Editable install keeps the code in /srv/api, so the repo-relative paths in app/ still resolve.
# [bg] adds ONNX Runtime for background removal; the model (ISNet, Apache-2.0, ~180 MB) is baked
# in and checked against its SHA-256 so no container downloads it at run time.
ARG BG_MODEL_URL=https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx
ARG BG_MODEL_SHA256=60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a
ENV FASHION_TWIN_BG_MODEL_PATH=/srv/models/isnet-general-use.onnx
RUN pip install -e "./api[bg]" \
 && mkdir -p /srv/models \
 && python -c "import urllib.request,sys; urllib.request.urlretrieve(sys.argv[1], sys.argv[2])" "$BG_MODEL_URL" "$FASHION_TWIN_BG_MODEL_PATH" \
 && echo "$BG_MODEL_SHA256  $FASHION_TWIN_BG_MODEL_PATH" | sha256sum -c - \
 && useradd --create-home --uid 10001 appuser

WORKDIR /srv/api
USER appuser
EXPOSE 8000

# Cloud Run sets PORT; default to 8000 locally
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
