"""Test helpers: fake Samsung-like certificates and packages (no network, no TV)."""

import io
import sys
import zipfile
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.serialization import pkcs12
from cryptography.x509.oid import NameOID

sys.path.insert(0, str(Path(__file__).parents[1] / "app"))

CONFIG_XML = """<?xml version="1.0" encoding="UTF-8"?>
<widget xmlns="http://www.w3.org/ns/widgets" xmlns:tizen="http://tizen.org/ns/widgets" id="http://zenboard.local/tv" version="{version}">
  <tizen:application id="{app_id}" package="ZenBoardTV" required_version="3.0"/>
</widget>"""


def make_wgt(version: str = "0.2.0", app_id: str = "ZenBoardTV.ZenBoard") -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        z.writestr("config.xml", CONFIG_XML.format(version=version, app_id=app_id))
        z.writestr("index.html", "<html></html>")
    return out.getvalue()


def make_p12(*, duids: list[str] | None = None, days: int = 365, password: str = "secret") -> bytes:
    """A leaf signed by a throwaway CA; with `duids`, a distributor-like SAN."""
    now = datetime.now(UTC)
    ca_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    ca_name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Test CA")])
    ca = (
        x509.CertificateBuilder().subject_name(ca_name).issuer_name(ca_name).public_key(ca_key.public_key())
        .serial_number(1).not_valid_before(now - timedelta(days=1)).not_valid_after(now + timedelta(days=3650))
        .sign(ca_key, hashes.SHA256())
    )
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    builder = (
        x509.CertificateBuilder().subject_name(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Leaf")]))
        .issuer_name(ca_name).public_key(key.public_key()).serial_number(2)
        .not_valid_before(now - timedelta(days=2)).not_valid_after(now + timedelta(days=days))
    )
    if duids:
        names = [x509.UniformResourceIdentifier(f"URN:tizen:deviceid={d}") for d in duids]
        builder = builder.add_extension(x509.SubjectAlternativeName(names), critical=False)
    leaf = builder.sign(ca_key, hashes.SHA256())
    return pkcs12.serialize_key_and_certificates(
        b"t", key, leaf, [ca], serialization.BestAvailableEncryption(password.encode())
    )


@pytest.fixture
def data(tmp_path: Path) -> Path:
    return tmp_path / "data"
