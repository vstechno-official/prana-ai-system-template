"""At-rest encryption for sensitive Prana AI data (files + patient PII).

Uses AES-256-GCM via the `cryptography` package. Values written to the
database are prefixed with ``enc:v1:`` so reads remain backward compatible:
anything without the prefix (legacy plaintext rows, seed data) is returned
as-is and gets encrypted the next time it is written.

Key management:
- Set ``DATA_ENCRYPTION_KEY`` in the environment to a 32-byte base64 (or
  hex/passphrase) value for stable deployments.
- If unset, a random key is generated once and persisted to
  ``backend/.encryption_key`` so existing rows stay decryptable across
  restarts. Keep that file safe; losing it makes encrypted data unreadable.
"""

import base64
import hashlib
import logging
import os
import secrets
from pathlib import Path
from typing import Optional

logger = logging.getLogger("prana.encryption")

_PREFIX = "enc:v1:"
_BACKEND_DIR = Path(__file__).resolve().parent.parent.parent
_KEY_FILE = _BACKEND_DIR / ".encryption_key"

try:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM  # type: ignore

    _AVAILABLE = True
except ImportError:  # pragma: no cover - only hit when deps are missing
    AESGCM = None  # type: ignore[assignment]
    _AVAILABLE = False
    logger.warning(
        "The 'cryptography' package is not installed - at-rest encryption is "
        "DISABLED. Run: pip install -r requirements.txt"
    )


def _load_key() -> bytes:
    """Resolve the 32-byte AES key from env or the local key file."""
    from app.config import settings

    raw = (settings.data_encryption_key or "").strip()
    if raw:
        # Accept raw base64 (32 bytes), hex (64 chars), or any passphrase
        # (stretched with SHA-256) so the setting is easy to provision.
        try:
            decoded = base64.b64decode(raw, validate=True)
            if len(decoded) == 32:
                return decoded
        except Exception:
            pass
        if len(raw) == 64:
            try:
                return bytes.fromhex(raw)
            except ValueError:
                pass
        return hashlib.sha256(raw.encode("utf-8")).digest()

    if _KEY_FILE.exists():
        material = _KEY_FILE.read_text(encoding="utf-8").strip()
        if material:
            return base64.urlsafe_b64decode(material)

    key = secrets.token_bytes(32)
    _KEY_FILE.write_text(
        base64.urlsafe_b64encode(key).decode("ascii"), encoding="ascii"
    )
    try:
        os.chmod(_KEY_FILE, 0o600)
    except OSError:  # pragma: no cover - Windows may not support chmod fully
        pass
    logger.info("Generated new data encryption key at %s", _KEY_FILE)
    return key


def _aesgcm():
    if not _AVAILABLE:
        return None
    return AESGCM(_load_key())


def is_encrypted(value: Optional[str]) -> bool:
    return isinstance(value, str) and value.startswith(_PREFIX)


def encryption_available() -> bool:
    return _AVAILABLE


def encrypt_text(value: Optional[str]) -> Optional[str]:
    """Encrypt a string for storage. Empty/prefixed values pass through."""
    if not value or not _AVAILABLE or is_encrypted(value):
        return value
    try:
        nonce = secrets.token_bytes(12)
        ciphertext = _aesgcm().encrypt(nonce, value.encode("utf-8"), None)
        return _PREFIX + base64.urlsafe_b64encode(nonce + ciphertext).decode("ascii")
    except Exception:  # pragma: no cover - fail open rather than lose writes
        logger.exception("Encryption failed; storing value in plaintext")
        return value


def decrypt_text(value: Optional[str]) -> Optional[str]:
    """Decrypt a stored string. Plaintext (legacy) values pass through."""
    if not value or not is_encrypted(value) or not _AVAILABLE:
        return value
    try:
        blob = base64.urlsafe_b64decode(value[len(_PREFIX):])
        nonce, ciphertext = blob[:12], blob[12:]
        return _aesgcm().decrypt(nonce, ciphertext, None).decode("utf-8")
    except Exception:
        logger.exception("Decryption failed; returning value unreadable marker")
        return ""


# Convenience aliases for nullable columns.
encrypt_optional = encrypt_text
decrypt_optional = decrypt_text


def encrypt_fields(record: dict, fields: list) -> dict:
    """Return a copy of ``record`` with the given string fields encrypted."""
    out = dict(record)
    for field in fields:
        if out.get(field):
            out[field] = encrypt_text(out[field])
    return out


def decrypt_fields(record: dict, fields: list) -> dict:
    """Return a copy of ``record`` with the given string fields decrypted."""
    out = dict(record)
    for field in fields:
        if out.get(field):
            out[field] = decrypt_text(out[field])
    return out
