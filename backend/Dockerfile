# BE BRAND backend — Docker image (alternative runtime).
# Use when the host takes a container instead of native Python
# (Railway, Fly.io, any Docker host). Render uses render.yaml instead.
#
#   docker build -t be-brand-api ./backend
#   docker run -e DATABASE_URL=... -e JWT_SECRET_KEY=... \
#     -e VIDEO_SIGNING_SECRET=... -e CORS_ALLOW_ORIGINS=... \
#     -p 8000:8000 be-brand-api
#
# DATABASE_URL may be postgres://... (Render/Heroku style) — the app
# normalizes it to postgresql+asyncpg:// (see app/config.py).

FROM python:3.12-slim

# ffmpeg: the burned-in video watermark (Phase 17 Step 6) runs
# ffmpeg/ffprobe at upload time. Without it every upload fails
# loudly (503) instead of storing an un-watermarked video.
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

# Production deps only — pytest/fakeredis/ruff/mypy live in
# requirements-dev.txt (CI/local) and stay out of this image.
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY . ./

ENV PORT=8000
EXPOSE 8000

CMD ["sh", "-c", "alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
