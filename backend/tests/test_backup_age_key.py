"""Age backup-key helper: safety paths only, no real secret anywhere.

Uses a fake `age-keygen` on PATH so the generate flow (chmod 600,
no-overwrite, refuse-in-repo, public-key-only output) is proven
without the real age binary and without creating a real key.
"""

import importlib.util
import os
import stat
from pathlib import Path

import pytest

_SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "backup_age_key.py"
_spec = importlib.util.spec_from_file_location("backup_age_key", _SCRIPT)
age_key = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(age_key)

# A syntactically valid recipient (bech32 charset, 58 chars) — not a
# real key pair, format only.
FAKE_RECIPIENT = "age1" + "q" * 58


def _fake_age_keygen(tmp_path: Path) -> Path:
    bindir = tmp_path / "bin"
    bindir.mkdir()
    script = bindir / "age-keygen"
    script.write_text(
        "#!/bin/sh\n"
        "# fake age-keygen: writes a key file like the real one\n"
        "out=''\n"
        "while [ $# -gt 0 ]; do case \"$1\" in -o) out=\"$2\"; shift 2;; *) shift;; esac; done\n"
        "{\n"
        "  echo '# created: fake'\n"
        f"  echo '# public key: {FAKE_RECIPIENT}'\n"
        "  echo 'AGE-SECRET-KEY-1FAKEFAKEFAKE'\n"
        "} > \"$out\"\n"
        f"echo 'Public key: {FAKE_RECIPIENT}' >&2\n"
    )
    script.chmod(0o755)
    return bindir


def test_recipient_format_validation():
    assert age_key.valid_recipient(FAKE_RECIPIENT)
    assert not age_key.valid_recipient("age1short")
    assert not age_key.valid_recipient("AGE-SECRET-KEY-1FAKE")
    assert not age_key.valid_recipient("")


def test_check_recipient_rejects_private_key(capsys):
    assert age_key.main(["check-recipient", "AGE-SECRET-KEY-1FAKE"]) == 2
    assert "PRIVATE" in capsys.readouterr().err
    assert age_key.main(["check-recipient", FAKE_RECIPIENT]) == 0


def test_generate_writes_600_and_prints_only_public(tmp_path, monkeypatch, capsys):
    bindir = _fake_age_keygen(tmp_path)
    monkeypatch.setenv("PATH", f"{bindir}:{os.environ['PATH']}")
    out = tmp_path / "keys" / "backup-age-key.txt"
    assert age_key.main(["generate", "--output", str(out)]) == 0
    assert stat.S_IMODE(out.stat().st_mode) == 0o600
    printed = capsys.readouterr().out
    assert FAKE_RECIPIENT in printed
    assert "AGE-SECRET-KEY" not in printed


def test_generate_refuses_overwrite(tmp_path, monkeypatch):
    bindir = _fake_age_keygen(tmp_path)
    monkeypatch.setenv("PATH", f"{bindir}:{os.environ['PATH']}")
    out = tmp_path / "backup-age-key.txt"
    out.write_text("existing key — must survive")
    assert age_key.main(["generate", "--output", str(out)]) == 2
    assert out.read_text() == "existing key — must survive"


def test_generate_refuses_inside_repo(tmp_path, monkeypatch):
    bindir = _fake_age_keygen(tmp_path)
    monkeypatch.setenv("PATH", f"{bindir}:{os.environ['PATH']}")
    inside = age_key._REPO_ROOT / "backup-age-key.txt"
    assert age_key.main(["generate", "--output", str(inside)]) == 2
    assert not inside.exists()


def test_generate_without_age_binary_fails_loudly(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("PATH", str(tmp_path))  # no age-keygen anywhere
    out = tmp_path / "backup-age-key.txt"
    assert age_key.main(["generate", "--output", str(out)]) == 2
    assert not out.exists()
    assert "not installed" in capsys.readouterr().err
