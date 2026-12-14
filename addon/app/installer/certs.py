"""The author and distributor signing identities, kept in the add-on's /data.

Keys are stored as unencrypted PEM in /data (only the add-on and the HA backup see it).
Passwords of imported .p12 files are used once and never stored.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.serialization import pkcs12

from .errors import InstallerError
from .vendor.samstream.samsung_cert import certificate_duids
from .vendor.samstream.signing import SigningError, SigningIdentity

ROLES = ("author", "distributor")
# Warn this many days before a certificate expires.
EXPIRY_WARNING_DAYS = 30


@dataclass
class Certificates:
    author: SigningIdentity | None
    distributor: SigningIdentity | None
    device_profile: bytes | None


class CertStore:
    def __init__(self, folder: Path) -> None:
        self.folder = folder

    def _paths(self, role: str) -> tuple[Path, Path]:
        return self.folder / f"{role}.key.pem", self.folder / f"{role}.chain.pem"

    def load(self) -> Certificates:
        ids = {role: self._load_identity(role) for role in ROLES}
        profile = self.folder / "device-profile.xml"
        return Certificates(ids["author"], ids["distributor"], profile.read_bytes() if profile.exists() else None)

    def _load_identity(self, role: str) -> SigningIdentity | None:
        key_path, chain_path = self._paths(role)
        if not key_path.exists() or not chain_path.exists():
            return None
        key = serialization.load_pem_private_key(key_path.read_bytes(), password=None)
        assert isinstance(key, rsa.RSAPrivateKey)
        chain = tuple(x509.load_pem_x509_certificates(chain_path.read_bytes()))
        return SigningIdentity(key=key, chain=chain)

    def save(self, role: str, identity: SigningIdentity, source: str) -> None:
        self.folder.mkdir(parents=True, exist_ok=True)
        key_path, chain_path = self._paths(role)
        key_path.write_bytes(
            identity.key.private_bytes(
                serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
            )
        )
        key_path.chmod(0o600)
        chain_path.write_bytes(b"".join(c.public_bytes(serialization.Encoding.PEM) for c in identity.chain))
        meta = self._meta()
        meta[role] = {"source": source, "saved": datetime.now(UTC).isoformat()}
        (self.folder / "meta.json").write_text(json.dumps(meta))

    def save_device_profile(self, data: bytes | None) -> None:
        path = self.folder / "device-profile.xml"
        if data:
            self.folder.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        elif path.exists():
            path.unlink()

    def _meta(self) -> dict[str, dict[str, str]]:
        path = self.folder / "meta.json"
        return json.loads(path.read_text()) if path.exists() else {}

    def import_p12(self, role: str, data: bytes, password: str) -> SigningIdentity:
        if role not in ROLES:
            raise InstallerError("bad_request", f"Unknown certificate role {role!r}")
        try:
            identity = SigningIdentity.from_p12(data, password)
        except SigningError as err:
            raise InstallerError("bad_p12", str(err)) from err
        if role == "distributor" and not certificate_duids(identity.chain[0]):
            raise InstallerError("not_distributor", "This file is not a distributor certificate (it lists no TV)")
        if role == "author" and certificate_duids(identity.chain[0]):
            raise InstallerError("not_author", "This file is a distributor certificate, not an author one")
        self.save(role, identity, "import")
        if role == "distributor":
            # A profile from an earlier sign-in belongs to another distributor certificate.
            self.save_device_profile(None)
        return identity

    def export_p12(self, role: str, password: str) -> bytes:
        identity = self._load_identity(role)
        if identity is None:
            raise InstallerError("no_cert", f"There is no {role} certificate to export")
        if len(password) < 4:
            raise InstallerError("weak_password", "Choose a password of at least 4 characters")
        return pkcs12.serialize_key_and_certificates(
            role.encode(),
            identity.key,
            identity.chain[0],
            list(identity.chain[1:]) or None,
            serialization.BestAvailableEncryption(password.encode()),
        )

    def summary(self, now: datetime | None = None) -> dict[str, object]:
        now = now or datetime.now(UTC)
        certs = self.load()
        meta = self._meta()
        out: dict[str, object] = {}
        for role in ROLES:
            identity = getattr(certs, role)
            if identity is None:
                out[role] = None
                continue
            leaf = identity.chain[0]
            days = (leaf.not_valid_after_utc - now).days
            item: dict[str, object] = {
                "not_after": leaf.not_valid_after_utc.isoformat(),
                "days_left": days,
                "expired": leaf.not_valid_after_utc <= now,
                "expiring": days < EXPIRY_WARNING_DAYS,
                "source": meta.get(role, {}).get("source", "unknown"),
            }
            if role == "distributor":
                item["duids"] = certificate_duids(leaf)
            out[role] = item
        return out


def check_usable(certs: Certificates, duid: str, now: datetime | None = None) -> None:
    """Raise unless both certificates exist, are valid and the distributor lists `duid`."""
    now = now or datetime.now(UTC)
    if certs.author is None or certs.distributor is None:
        raise InstallerError("no_cert", "Get the Samsung certificates first (sign in or import)")
    for role in ROLES:
        leaf = getattr(certs, role).chain[0]
        if leaf.not_valid_after_utc <= now:
            raise InstallerError("cert_expired", f"The {role} certificate expired; sign in to Samsung again", role=role)
    if duid not in certificate_duids(certs.distributor.chain[0]):
        raise InstallerError(
            "duid_not_covered",
            "The distributor certificate does not list this TV; sign in to Samsung again to add it",
            duid=duid,
        )
