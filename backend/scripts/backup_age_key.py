#!/usr/bin/env python3
"""Safe age key handling for encrypted BE BRAND backups.

The backup dump contains minors' data and password hashes.
``scripts/backup.sh`` encrypts it when ``BACKUP_AGE_RECIPIENT`` (an
age *public* key, ``age1...``) is set. This helper owns the key
lifecycle so the private key is never mishandled:

    # 1. Generate once, on the owner's machine (NOT only the server):
    python3 backend/scripts/backup_age_key.py generate
    #    -> writes the private key to ~/.config/be-brand/backup-age-key.txt
    #       (chmod 600, refuses to overwrite, refuses paths inside the
    #       repo) and prints ONLY the public recipient to configure.

    # 2. Validate the recipient you are about to configure:
    python3 backend/scripts/backup_age_key.py check-recipient age1...

    # 3. Prove the key pair round-trips before trusting it:
    python3 backend/scripts/backup_age_key.py verify

Rules enforced here, not just documented:
- The private key is NEVER printed, logged, or copied anywhere.
- Generation refuses to overwrite an existing key file (overwriting
  = every existing encrypted backup becomes unrecoverable).
- Generation refuses to write inside this git repo (a private key in
  the tree is one ``git add -A`` away from being committed; the repo
  .gitignore does not cover age key files).
- Without the ``age``/``age-keygen`` binaries it fails loudly with
  install instructions and generates nothing — it never invents its
  own cryptography.

See docs/BACKUP_AND_RESTORE.md ("Encryption") for the full runbook:
escrow copy, rotation, and what losing the key means.
"""

from __future__ import annotations

import argparse
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

# age X25519 recipient: bech32 "age1" + 58 chars from the bech32 charset.
_RECIPIENT_RE = re.compile(r"^age1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{58}$")
_DEFAULT_KEY_PATH = Path.home() / ".config" / "be-brand" / "backup-age-key.txt"
_REPO_ROOT = Path(__file__).resolve().parents[2]

_INSTALL_HINT = (
    "age is not installed. Install it, then re-run:\n"
    "  macOS:         brew install age\n"
    "  Debian/Ubuntu: sudo apt install age\n"
    "  Other:         https://age-encryption.org (single static binary)\n"
    "Nothing was generated."
)


def valid_recipient(value: str) -> bool:
    return bool(_RECIPIENT_RE.match(value.strip()))


def _recipient_from_key_file(path: Path) -> str | None:
    """Read ONLY the public-key comment line age-keygen writes.
    The secret line is never read into output or logs."""
    try:
        for line in path.read_text(encoding="utf-8").splitlines():
            if line.startswith("# public key:"):
                return line.split(":", 1)[1].strip()
    except OSError:
        return None
    return None


def cmd_generate(args: argparse.Namespace) -> int:
    if shutil.which("age-keygen") is None:
        print(_INSTALL_HINT, file=sys.stderr)
        return 2
    key_path = Path(args.output).expanduser()
    if not key_path.is_absolute():
        key_path = (Path.cwd() / key_path).resolve()
    if _REPO_ROOT in key_path.parents or key_path == _REPO_ROOT:
        print(
            f"refusing to write a private key inside the repo ({key_path}).\n"
            "Choose a path outside the checkout, e.g. the default "
            f"{_DEFAULT_KEY_PATH}",
            file=sys.stderr,
        )
        return 2
    if key_path.exists():
        print(
            f"refusing to overwrite existing key file: {key_path}\n"
            "Overwriting would make every backup encrypted to the old "
            "key unrecoverable. Move it aside deliberately first if "
            "you really mean to rotate (see the runbook).",
            file=sys.stderr,
        )
        return 2
    key_path.parent.mkdir(parents=True, exist_ok=True)
    # age-keygen prints the public key to stderr; capture it so the
    # only thing this tool ever prints is the recipient + next steps.
    proc = subprocess.run(
        ["age-keygen", "-o", str(key_path)],
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0 or not key_path.exists():
        print("age-keygen failed; no key was kept.", file=sys.stderr)
        key_path.unlink(missing_ok=True)
        return 1
    os.chmod(key_path, 0o600)
    recipient = _recipient_from_key_file(key_path)
    if not recipient or not valid_recipient(recipient):
        print(
            "key file written but its public key could not be read back; "
            f"inspect {key_path} manually (do not share it).",
            file=sys.stderr,
        )
        return 1
    print(f"private key written (chmod 600, never share/commit): {key_path}")
    print("public recipient — safe to configure on the backup host:")
    print(f"  BACKUP_AGE_RECIPIENT={recipient}")
    print(
        "Next: make an escrow copy of the private key somewhere separate "
        "from the backups (password manager / printed in a safe), then run "
        "`backup_age_key.py verify`."
    )
    return 0


def cmd_check_recipient(args: argparse.Namespace) -> int:
    value = args.recipient.strip()
    if "AGE-SECRET-KEY" in value.upper():
        print(
            "that is a PRIVATE key — never put it in BACKUP_AGE_RECIPIENT, "
            "env files, or chat. Configure the public age1... recipient.",
            file=sys.stderr,
        )
        return 2
    if not valid_recipient(value):
        print(
            "not a valid age recipient (expected age1 + 58 bech32 chars).",
            file=sys.stderr,
        )
        return 2
    print("valid age recipient format. (Format only — `verify` proves "
          "the matching private key actually decrypts.)")
    return 0


def cmd_verify(args: argparse.Namespace) -> int:
    if shutil.which("age") is None:
        print(_INSTALL_HINT, file=sys.stderr)
        return 2
    key_path = Path(args.key).expanduser()
    recipient = _recipient_from_key_file(key_path)
    if not recipient or not valid_recipient(recipient):
        print(f"could not read a public key from {key_path}", file=sys.stderr)
        return 2
    marker = b"be-brand backup key verification\n"
    with tempfile.TemporaryDirectory() as tmp:
        plain = Path(tmp) / "probe.txt"
        encrypted = Path(tmp) / "probe.txt.age"
        decrypted = Path(tmp) / "probe.out.txt"
        plain.write_bytes(marker)
        enc = subprocess.run(
            ["age", "-r", recipient, "-o", str(encrypted), str(plain)],
            capture_output=True, check=False,
        )
        if enc.returncode != 0:
            print("encryption probe failed.", file=sys.stderr)
            return 1
        dec = subprocess.run(
            ["age", "-d", "-i", str(key_path), "-o", str(decrypted),
             str(encrypted)],
            capture_output=True, check=False,
        )
        if dec.returncode != 0 or decrypted.read_bytes() != marker:
            print(
                "decryption probe FAILED — this private key does not "
                "match its public recipient. Do not trust backups "
                "encrypted to it.",
                file=sys.stderr,
            )
            return 1
    print(f"verify OK: {key_path} decrypts data encrypted to {recipient}")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="command", required=True)

    gen = sub.add_parser("generate", help="generate a new key pair safely")
    gen.add_argument("--output", default=str(_DEFAULT_KEY_PATH),
                     help=f"private key path (default {_DEFAULT_KEY_PATH})")
    gen.set_defaults(func=cmd_generate)

    check = sub.add_parser("check-recipient",
                           help="validate a BACKUP_AGE_RECIPIENT value")
    check.add_argument("recipient")
    check.set_defaults(func=cmd_check_recipient)

    verify = sub.add_parser("verify",
                            help="encrypt/decrypt probe with the key pair")
    verify.add_argument("--key", default=str(_DEFAULT_KEY_PATH),
                        help=f"private key path (default {_DEFAULT_KEY_PATH})")
    verify.set_defaults(func=cmd_verify)

    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
