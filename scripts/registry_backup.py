"""Offline AES-256-GCM encrypted SQLite registry backup/restore (operator only).

Separate dedicated backup and HMAC chain keys are required. An offline backup is
not a production off-account, immutable or automatically scheduled backup.
"""
from __future__ import annotations
import json
import os
from pathlib import Path
import secrets
import sqlite3
import sys
import tempfile
from research_registry import database, key_from_env, verify

MAGIC = b"CERBRO_REGISTRY_BACKUP_V1\n"
MAX_DB = 64 * 1024 * 1024

def backup_key():
    raw = os.environ.get("CEREBRO_REGISTRY_BACKUP_KEY", "")
    if len(raw) != 64 or any(c not in "0123456789abcdef" for c in raw) or raw == os.environ.get("CEREBRO_REGISTRY_KEY") or raw == "0" * 64:
        raise ValueError("Independent 256-bit private backup key is required")
    return bytes.fromhex(raw)

def check_parent(path):
    out = Path(path).expanduser().absolute()
    if out.exists() and out.is_symlink():
        raise ValueError("Refusing symbolic link")
    parent = out.parent.resolve(strict=True)
    if parent.stat().st_mode & 0o077:
        raise ValueError("Backup folder must be private (0700)")
    return out

def encrypt_backup(db_path, dest, *, mac_key=None, encryption_key=None):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    mac_key = mac_key or key_from_env()
    encryption_key = encryption_key or backup_key()
    if len(mac_key) != 32 or len(encryption_key) != 32 or mac_key == encryption_key:
        raise ValueError("Dedicated independent 256-bit keys required")
    target = check_parent(dest)
    if target.exists():
        raise ValueError("Never overwrite an existing backup")
    with tempfile.TemporaryDirectory(prefix="cerebro-registry-", dir=str(target.parent)) as td:
        snapshot = Path(td) / "sqlite.backup"
        with database(db_path) as source:
            verify(source, mac_key)
            with sqlite3.connect(snapshot) as backup:
                source.backup(backup)
                if backup.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                    raise ValueError("SQLite backup integrity failed")
                verify(backup, mac_key)
        if snapshot.stat().st_size > MAX_DB:
            raise ValueError("Registry snapshot exceeds encrypted-backup pilot budget")
        nonce = secrets.token_bytes(12)
        encrypted = MAGIC + nonce + AESGCM(encryption_key).encrypt(nonce, snapshot.read_bytes(), MAGIC)
        fd = os.open(target, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        try:
            with os.fdopen(fd, "wb") as stream:
                stream.write(encrypted)
                stream.flush()
                os.fsync(stream.fileno())
        except BaseException:
            target.unlink(missing_ok=True)
            raise
    return {"schema": "cerebro-registry-encrypted-backup-v1", "encryptedBytes": len(encrypted),
            "destination": "private offline file", "restoreTested": False}

def decrypt_restore(source_path, destination_db, *, mac_key=None, encryption_key=None):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    mac_key = mac_key or key_from_env()
    encryption_key = encryption_key or backup_key()
    if len(mac_key) != 32 or len(encryption_key) != 32 or mac_key == encryption_key:
        raise ValueError("Dedicated independent 256-bit keys required")
    source_input = Path(source_path).expanduser().absolute()
    if source_input.is_symlink():
        raise ValueError("Encrypted backup source must not be a symbolic link")
    source, target = source_input.resolve(strict=True), check_parent(destination_db)
    if target.exists() or not source.is_file() or source.is_symlink() or (source.stat().st_mode & 0o077) or source.stat().st_size > MAX_DB + 8192:
        raise ValueError("Restore destination must not exist and backup must be within budget")
    data = source.read_bytes()
    if not data.startswith(MAGIC) or len(data) < len(MAGIC) + 12 + 16:
        raise ValueError("Invalid encrypted backup format")
    pos = len(MAGIC)
    plaintext = AESGCM(encryption_key).decrypt(data[pos:pos + 12], data[pos + 12:], MAGIC)
    if len(plaintext) > MAX_DB:
        raise ValueError("Uncompressed snapshot exceeds restore budget")
    with tempfile.TemporaryDirectory(prefix="cerebro-restore-", dir=str(target.parent)) as td:
        candidate = Path(td) / "restored.sqlite"
        candidate.write_bytes(plaintext)
        candidate.chmod(0o600)
        with sqlite3.connect(candidate) as db:
            if db.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise ValueError("Restored SQLite integrity failed")
            result = verify(db, mac_key)
        os.link(candidate, target, follow_symlinks=False)
    return {"schema": "cerebro-registry-restored-v1", "integrity": result["integrity"], "events": result["events"],
            "requiresIndependentRecoveryReview": True}

def main(argv=None):
    import argparse
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("action", choices=("backup", "restore"))
    p.add_argument("source")
    p.add_argument("destination")
    args = p.parse_args(argv)
    try:
        if args.action == "backup":
            status = encrypt_backup(args.source, args.destination)
        else:
            status = decrypt_restore(args.source, args.destination)
        print(json.dumps(status, sort_keys=True))
        return 0
    except Exception:
        print("Encrypted registry backup/restore refused: private key, storage, authenticity or integrity gate failed", file=sys.stderr)
        return 1

if __name__ == '__main__':
    sys.exit(main())
