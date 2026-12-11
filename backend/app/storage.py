"""File storage (Phase 22B) — one small abstraction, one backend.

The white-label logo upload stores files through this module so the
app can swap in durable object storage later (Supabase Storage is
only a candidate, step 7) without touching the white-label service:
``save`` / ``delete`` / ``resolve`` are the whole interface, and
the only backend today is local disk.

HONEST LIMIT: local disk on Railway is ephemeral — files vanish on
redeploy. Callers must say so (the logo upload response carries
``ephemeral: true`` and the UI repeats it next to the upload).
"""

from pathlib import Path

from app.config import settings


class LocalDiskStorage:
    """Files live under <root>/<relative path> on the container disk."""

    def __init__(self, root: Path | None = None):
        self.root = root or (
            Path(__file__).resolve().parent.parent / settings.storage_dir
        )

    def save(self, relative_path: str, data: bytes) -> Path:
        path = self.root / relative_path
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return path

    def delete(self, relative_path: str | None) -> None:
        if not relative_path:
            return
        path = self.root / relative_path
        if path.is_file():
            path.unlink(missing_ok=True)

    def resolve(self, relative_path: str | None) -> Path | None:
        """The file's path when it exists, else None."""
        if not relative_path:
            return None
        path = self.root / relative_path
        return path if path.is_file() else None


# The single shared backend for now: local disk. Swap this line
# (not the callers) when durable storage lands.
storage = LocalDiskStorage()
