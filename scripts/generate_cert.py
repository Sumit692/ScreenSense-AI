"""Generate an optional self-signed TLS certificate for local HTTPS Wi-Fi usage."""

from __future__ import annotations

import datetime
import ipaddress
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PROJECT_ROOT / "backend"))

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID

from network_utils import detect_local_ipv4, list_local_ipv4_addresses


def main() -> None:
    cert_dir = PROJECT_ROOT / "certs"
    cert_dir.mkdir(parents=True, exist_ok=True)
    cert_path = cert_dir / "screensense-local.crt"
    key_path = cert_dir / "screensense-local.key"

    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)

    subject = issuer = x509.Name(
        [
            x509.NameAttribute(NameOID.COMMON_NAME, "ScreenSense AI Local"),
            x509.NameAttribute(NameOID.ORGANIZATION_NAME, "ScreenSense AI"),
        ]
    )

    san_entries: list[x509.GeneralName] = [
        x509.DNSName("localhost"),
        x509.IPAddress(ipaddress.IPv4Address("127.0.0.1")),
        x509.IPAddress(ipaddress.IPv6Address("::1")),
    ]
    local_ips = {detect_local_ipv4(), *list_local_ipv4_addresses()}
    for ip_str in sorted(local_ips):
        try:
            addr = ipaddress.ip_address(ip_str)
            if not addr.is_loopback:
                san_entries.append(x509.IPAddress(addr))
        except ValueError:
            continue

    now = datetime.datetime.now(datetime.timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(issuer)
        .public_key(private_key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - datetime.timedelta(minutes=5))
        .not_valid_after(now + datetime.timedelta(days=365))
        .add_extension(x509.SubjectAlternativeName(san_entries), critical=False)
        .sign(private_key, hashes.SHA256())
    )

    key_path.write_bytes(
        private_key.private_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PrivateFormat.TraditionalOpenSSL,
            encryption_algorithm=serialization.NoEncryption(),
        )
    )
    cert_path.write_bytes(cert.public_bytes(serialization.Encoding.PEM))

    print("Generated self-signed local HTTPS certificate:")
    print(f"  Certificate : {cert_path}")
    print(f"  Private Key : {key_path}")
    print("\nTo enable HTTPS, add these lines to backend/.env:")
    print(f"  SSL_CERT_FILE={cert_path}")
    print(f"  SSL_KEY_FILE={key_path}")
    print("\nNote: Mobile browsers will show a self-signed certificate warning on first visit.")


if __name__ == "__main__":
    main()
