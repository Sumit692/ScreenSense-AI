"""Network discovery and QR code generation for local Wi-Fi mobile access."""

from __future__ import annotations

import base64
import io
import ipaddress
import socket
from typing import Any

import qrcode


def _is_usable_lan_ipv4(ip_str: str) -> bool:
    try:
        addr = ipaddress.IPv4Address(ip_str)
    except ipaddress.AddressValueError:
        return False
    if addr.is_loopback or addr.is_link_local or addr.is_unspecified or addr.is_multicast:
        return False
    return True


def _is_private_ipv4(ip_str: str) -> bool:
    try:
        addr = ipaddress.IPv4Address(ip_str)
        return addr.is_private and not addr.is_loopback and not addr.is_link_local
    except ipaddress.AddressValueError:
        return False


def detect_local_ipv4() -> str:
    """Detect the laptop's active private LAN/Wi-Fi IPv4 address without sending packets."""
    candidates: list[str] = []

    # Primary heuristic: routing table lookup for default interface (no packets leave host for UDP connect).
    for target in ("10.255.255.255", "192.0.2.1", "8.8.8.8"):
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            sock.settimeout(0.2)
            sock.connect((target, 80))
            ip = sock.getsockname()[0]
            if _is_usable_lan_ipv4(ip):
                candidates.append(ip)
                break
        except OSError:
            continue
        finally:
            sock.close()

    # Fallback: enumerate host addresses.
    for ip in list_local_ipv4_addresses():
        if ip not in candidates:
            candidates.append(ip)

    private_candidates = [ip for ip in candidates if _is_private_ipv4(ip)]
    if private_candidates:
        return private_candidates[0]
    if candidates:
        return candidates[0]
    return "127.0.0.1"


def list_local_ipv4_addresses() -> list[str]:
    """Return sorted unique non-loopback IPv4 addresses bound to local interfaces."""
    found: list[str] = []
    try:
        hostname = socket.gethostname()
        infos = socket.getaddrinfo(hostname, None, family=socket.AF_INET)
        for info in infos:
            ip = info[4][0]
            if _is_usable_lan_ipv4(ip) and ip not in found:
                found.append(ip)
    except OSError:
        pass

    # Also test UDP route to ensure active hotspot/Wi-Fi IP is included.
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect(("8.8.8.8", 80))
        ip = sock.getsockname()[0]
        if _is_usable_lan_ipv4(ip) and ip not in found:
            found.insert(0, ip)
    except OSError:
        pass
    finally:
        sock.close()

    # Prefer private RFC1918 addresses (192.168.*, 10.*, 172.16-31.*), especially 192.168.*.
    def sort_key(ip_str: str) -> tuple[int, str]:
        if ip_str.startswith("192.168."):
            return (0, ip_str)
        if ip_str.startswith("10."):
            return (1, ip_str)
        if _is_private_ipv4(ip_str):
            return (2, ip_str)
        return (3, ip_str)

    return sorted(found, key=sort_key)


def generate_qr_data_uri(url: str) -> str:
    """Generate a high-contrast PNG QR code encoded as a base64 data URI."""
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=8,
        border=2,
    )
    qr.add_data(url)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#0f172a", back_color="#ffffff")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    encoded = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{encoded}"


def get_network_info(port: int, *, tls_enabled: bool = False) -> dict[str, Any]:
    """Return active LAN details, mobile access URL, QR code, and Wi-Fi troubleshooting tips."""
    scheme = "https" if tls_enabled else "http"
    local_ip = detect_local_ipv4()
    all_ips = list_local_ipv4_addresses()
    if local_ip != "127.0.0.1" and local_ip not in all_ips:
        all_ips.insert(0, local_ip)

    mobile_url = f"{scheme}://{local_ip}:{port}/mobile"
    laptop_url = f"{scheme}://127.0.0.1:{port}"
    alternate_urls = [
        f"{scheme}://{ip}:{port}/mobile" for ip in all_ips if ip != local_ip
    ]

    return {
        "local_ip": local_ip,
        "port": port,
        "scheme": scheme,
        "tls_enabled": tls_enabled,
        "laptop_url": laptop_url,
        "mobile_url": mobile_url,
        "alternate_urls": alternate_urls,
        "all_ipv4": all_ips,
        "qr_code_data_uri": generate_qr_data_uri(mobile_url),
        "lan_reachable": local_ip != "127.0.0.1",
        "troubleshooting": [
            {
                "title": "Same Wi-Fi or Hotspot",
                "detail": "Confirm both your Windows laptop and phone are connected to the same private Wi-Fi network or mobile hotspot (not Guest Wi-Fi).",
            },
            {
                "title": "Windows Defender Firewall",
                "detail": f"Allow inbound TCP port {port} on Private networks in Windows Defender Firewall (or allow python.exe when prompted). Do not disable the firewall entirely.",
            },
            {
                "title": "Wi-Fi Client / AP Isolation",
                "detail": "Public, campus, and office Wi-Fi networks often block device-to-device traffic. Switch to a trusted home network or turn on Windows Mobile Hotspot / phone hotspot.",
            },
            {
                "title": "Local HTTP Security Note",
                "detail": "Local Wi-Fi traffic defaults to HTTP. Use only on trusted private networks. For encrypted local traffic, run scripts/generate_cert.py and set SSL_CERT_FILE and SSL_KEY_FILE in backend/.env.",
            },
        ],
    }
