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

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY . ./

ENV PORT=8000
EXPOSE 8000

CMD ["sh", "-c", "alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
