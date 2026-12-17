#!/usr/bin/env python3
"""LAN server for the Japanese A1 Conversation Tutor.

Serves the app to this PC (http://127.0.0.1:8770) and to phones on the same Wi-Fi
(http://<lan-ip>:8770, plus https://<lan-ip>:8771 with a self-signed certificate so the
phone browser allows the microphone). Also serves /api/info and /qr.svg for the
"Open on your phone" panel in the app.

Used in two ways:
  * `python serve.py`            - console launcher (Start Japanese Tutor.cmd)
  * imported by tutor_app.py     - the PyInstaller .exe entry point

Stdlib only, except that HTTPS and the QR code use the optional `cryptography` / `qrcode`
packages when they are installed; everything degrades gracefully without them.
"""
from __future__ import annotations

import argparse
import errno
import io
import json
import os
import socket
import ssl
import sys
import threading
import time
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

FROZEN = getattr(sys, "frozen", False)

# Static files: the bundle directory when frozen (PyInstaller onefile), else this folder.
if FROZEN and hasattr(sys, "_MEIPASS"):
    ROOT = sys._MEIPASS  # type: ignore[attr-defined]
else:
    ROOT = os.path.dirname(os.path.abspath(__file__))

# Writable data (certs) must live outside the onefile temp folder.
if FROZEN:
    _APPDATA = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    CERT_DIR = os.path.join(_APPDATA, "JapaneseTutor", "certs")
else:
    CERT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "certs")

QR_CACHE: dict[str, bytes] = {}
_EXIT = threading.Event()
_STATE = {"bye": 0.0, "index": time.time(), "loaded": 0.0}


class AlreadyRunning(Exception):
    """The HTTP port is already bound (another tutor instance is serving)."""


# --------------------------------------------------------------------------- #
# Network helpers
# --------------------------------------------------------------------------- #
def _is_lan_ip(ip: str) -> bool:
    if ip.startswith("127.") or ip.startswith("169.254.") or ip == "0.0.0.0":
        return False
    parts = ip.split(".")
    if len(parts) != 4:
        return False
    a, b = int(parts[0]), int(parts[1])
    return a == 10 or (a == 192 and b == 168) or (a == 172 and 16 <= b <= 31)


def lan_ips() -> list[str]:
    """Best-effort list of this machine's LAN addresses, best candidate first."""
    found: list[str] = []

    def add(ip: str) -> None:
        if _is_lan_ip(ip) and ip not in found:
            found.append(ip)

    # route lookup (no packets are sent for a UDP connect)
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.connect(("10.255.255.255", 1))
            add(s.getsockname()[0])
        finally:
            s.close()
    except OSError:
        pass
    # hostname resolution and all interface addresses
    try:
        for ip in socket.gethostbyname_ex(socket.gethostname())[2]:
            add(ip)
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            add(info[4][0])
    except OSError:
        pass
    return found


# --------------------------------------------------------------------------- #
# Self-signed certificate for HTTPS (phone microphone needs a secure origin)
# --------------------------------------------------------------------------- #
def ensure_cert(ips: list[str], force: bool = False):
    """Return (cert_path, key_path) or (None, None) if HTTPS cannot be set up."""
    cert_path = os.path.join(CERT_DIR, "cert.pem")
    key_path = os.path.join(CERT_DIR, "key.pem")
    meta_path = os.path.join(CERT_DIR, "meta.json")
    wanted = sorted(set(ips) | {"127.0.0.1", "localhost"})
    if not force and os.path.exists(cert_path) and os.path.exists(key_path):
        try:
            meta = json.load(open(meta_path, encoding="utf-8"))
            if meta.get("names") == wanted:
                return cert_path, key_path
        except Exception:
            pass
    try:
        import datetime
        import ipaddress

        from cryptography import x509
        from cryptography.hazmat.primitives import hashes, serialization
        from cryptography.hazmat.primitives.asymmetric import rsa
        from cryptography.x509.oid import NameOID
    except Exception as exc:  # pragma: no cover - optional dependency
        print(f"[https] skipped ({exc.__class__.__name__}: {exc})")
        return None, None

    os.makedirs(CERT_DIR, exist_ok=True)
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    subject = issuer = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Japanese Tutor (local)")])
    alt = [x509.DNSName("localhost")]
    for name in wanted:
        if name == "localhost":
            continue
        try:
            alt.append(x509.IPAddress(ipaddress.ip_address(name)))
        except ValueError:
            alt.append(x509.DNSName(name))
    now = datetime.datetime.now(datetime.timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(issuer)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - datetime.timedelta(days=1))
        .not_valid_after(now + datetime.timedelta(days=365))
        .add_extension(x509.SubjectAlternativeName(alt), critical=False)
        .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=False)
        .add_extension(x509.ExtendedKeyUsage([x509.oid.ExtendedKeyUsageOID.SERVER_AUTH]), critical=False)
        .sign(key, hashes.SHA256())
    )
    with open(key_path, "wb") as f:
        f.write(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.TraditionalOpenSSL,
                                  serialization.NoEncryption()))
    with open(cert_path, "wb") as f:
        f.write(cert.public_bytes(serialization.Encoding.PEM))
    json.dump({"names": wanted}, open(meta_path, "w", encoding="utf-8"))
    return cert_path, key_path


# --------------------------------------------------------------------------- #
# HTTP handler
# --------------------------------------------------------------------------- #
class Handler(SimpleHTTPRequestHandler):
    server_version = "JapaneseTutor/1.0"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def log_message(self, fmt, *args):  # keep the console quiet
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        if path == "/api/info":
            return self._send_json(self.server.info)  # type: ignore[attr-defined]
        if path == "/api/bye":
            return self._bye()
        if path in ("/qr.svg", "/qr.png"):
            url = parse_qs(parsed.query).get("u", [""])[0]
            return self._send_qr(url)
        if path in ("/", "/index.html"):
            _STATE["index"] = time.time()
            _STATE["bye"] = 0.0          # a fresh page load cancels a pending app-window exit
            if not _STATE["loaded"]:
                _STATE["loaded"] = time.time()
        if path in ("/", ""):
            self.path = "/index.html"
        return super().do_GET()

    def do_POST(self):
        if urlparse(self.path).path == "/api/bye":
            # drain the beacon body so the connection closes cleanly
            try:
                length = int(self.headers.get("Content-Length") or 0)
                if length:
                    self.rfile.read(length)
            except Exception:
                pass
            return self._bye()
        self.send_error(404)

    def _bye(self) -> None:
        _STATE["bye"] = time.time()
        self.send_response(204)
        self.end_headers()

    def _send_json(self, obj) -> None:
        body = json.dumps(obj).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _send_qr(self, url: str) -> None:
        if not url:
            self.send_error(400, "missing u")
            return
        data = QR_CACHE.get(url)
        if data is None:
            try:
                import qrcode
                import qrcode.image.svg

                img = qrcode.make(url, image_factory=qrcode.image.svg.SvgPathImage, box_size=12, border=2)
                data = img.to_string()
            except Exception as exc:
                self.send_error(503, f"QR unavailable: {exc}")
                return
            QR_CACHE[url] = data
        self.send_response(200)
        self.send_header("Content-Type", "image/svg+xml")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    # On Windows SO_REUSEADDR lets a second process bind the same port silently (two servers
    # fighting over one port). Without it a second launch gets WSAEADDRINUSE and can just hand
    # over to the instance that is already running.
    allow_reuse_address = os.name != "nt"


def make_server(port: int, info: dict, ssl_ctx: ssl.SSLContext | None = None) -> Server:
    srv = Server(("0.0.0.0", port), Handler)
    srv.info = info  # type: ignore[attr-defined]
    if ssl_ctx is not None:
        srv.socket = ssl_ctx.wrap_socket(srv.socket, server_side=True)
    return srv


# --------------------------------------------------------------------------- #
# Server lifecycle
# --------------------------------------------------------------------------- #
def start_servers(port: int = 8770, https_port: int = 8771, use_https: bool = True):
    """Start the HTTP (and optionally HTTPS) servers in daemon threads.

    Returns (info, servers). Raises AlreadyRunning if `port` is taken.
    """
    ips = lan_ips()
    info = {"ips": ips, "hostname": socket.gethostname(), "http": port, "https": None}
    _STATE["bye"] = 0.0
    _STATE["index"] = time.time()
    _STATE["loaded"] = 0.0
    _EXIT.clear()

    try:
        http_srv = make_server(port, info)
    except OSError as exc:
        if exc.errno in (errno.EADDRINUSE, 10048, 98, 48):
            raise AlreadyRunning(port) from exc
        raise

    servers = [http_srv]
    if use_https:
        cert, key = ensure_cert(ips)
        if cert and key:
            try:
                ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
                ctx.minimum_version = ssl.TLSVersion.TLSv1_2
                ctx.load_cert_chain(cert, key)
                info["https"] = https_port
                servers.append(make_server(https_port, info, ctx))
            except Exception as exc:
                print(f"[https] could not start on {https_port}: {exc}")
                info["https"] = None

    for srv in servers:
        threading.Thread(target=srv.serve_forever, kwargs={"poll_interval": 0.2}, daemon=True).start()
    return info, servers


def stop_servers(servers) -> None:
    for srv in servers:
        try:
            srv.shutdown()
            srv.server_close()
        except Exception:
            pass


def start_close_watchdog(grace: float = 5.0, launch_timeout: float = 90.0) -> None:
    """Used by the desktop .exe: exit a few seconds after the app window page is gone.

    The page served with ?app=1 sends a beacon to /api/bye on pagehide. A reload immediately
    requests /index.html again, which pushes _STATE["index"] forward and cancels the exit.
    Other clients (phone browsers) never send the beacon, so they cannot stop the server.
    If no window ever loads the page within `launch_timeout` seconds, exit anyway.
    """
    started = time.time()

    def run():
        while not _EXIT.is_set():
            time.sleep(1.0)
            now = time.time()
            b = _STATE["bye"]
            if b and _STATE["index"] < b and (now - b) > grace:
                _EXIT.set()
                return
            if not _STATE["loaded"] and (now - started) > launch_timeout:
                _EXIT.set()
                return
    threading.Thread(target=run, daemon=True).start()


def exit_event() -> threading.Event:
    return _EXIT


def banner(lines: list[str]) -> None:
    bar = "=" * 64
    print(bar)
    for ln in lines:
        print("  " + ln)
    print(bar)
    sys.stdout.flush()


def main() -> int:
    ap = argparse.ArgumentParser(description="Japanese Tutor LAN server")
    ap.add_argument("--port", type=int, default=8770)
    ap.add_argument("--https-port", type=int, default=8771)
    ap.add_argument("--no-https", action="store_true")
    ap.add_argument("--no-open", action="store_true")
    args = ap.parse_args()

    try:
        info, servers = start_servers(args.port, args.https_port, use_https=not args.no_https)
    except AlreadyRunning:
        print(f"Server already running on port {args.port} - opening the browser.")
        if not args.no_open:
            webbrowser.open(f"http://127.0.0.1:{args.port}/index.html")
        return 0

    ips = info["ips"]
    lines = ["Japanese Tutor server - keep this window open while you use the app (close it to stop)", ""]
    lines.append(f"PC        : http://127.0.0.1:{args.port}/index.html")
    if ips:
        lines.append("")
        lines.append("Phone (same Wi-Fi):")
        if info["https"]:
            lines.append(f"  with mic : https://{ips[0]}:{info['https']}/index.html")
            lines.append("             (first time: Advanced -> Continue past the certificate warning)")
        lines.append(f"  typing   : http://{ips[0]}:{args.port}/index.html")
        for extra in ips[1:]:
            lines.append(f"  other IP : http://{extra}:{args.port}/index.html")
        lines.append("")
        lines.append("On the PC start screen there is a QR code for the phone.")
        lines.append("If Windows Firewall asks, allow Python on Private networks.")
    else:
        lines.append("No LAN address found - phone access needs Wi-Fi/Ethernet.")
    banner(lines)

    if not args.no_open:
        threading.Timer(0.9, lambda: webbrowser.open(f"http://127.0.0.1:{args.port}/index.html")).start()

    try:
        while True:
            time.sleep(0.5)
    except KeyboardInterrupt:
        pass
    finally:
        stop_servers(servers)
    return 0


if __name__ == "__main__":
    sys.exit(main())
