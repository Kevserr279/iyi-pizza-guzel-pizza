#!/usr/bin/env python3
"""Iyi Pizza Guzel Pizza icin kucuk yerel sunucu.

Kullanim:
    python serve.py            # http://localhost:8000
    python serve.py --https    # self-signed HTTPS (mobil test icin)

Kamera ve mikrofon yalnizca guvenli baglamlarda (localhost veya HTTPS)
calisir. Telefonla test ederken --https kullanip sertifika uyarisini kabul et.
"""
import argparse
import http.server
import socket
import socketserver
import ssl
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CERT = ROOT / "cert.pem"
KEY = ROOT / "key.pem"


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):
        sys.stdout.write("  %s\n" % (fmt % args))


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def ensure_cert(extra_ip=None) -> bool:
    if CERT.exists() and KEY.exists():
        return True
    print("HTTPS sertifikasi bulunamadi, openssl ile uretiliyor...")
    san = "DNS:localhost,IP:127.0.0.1"
    if extra_ip and extra_ip != "127.0.0.1":
        san += f",IP:{extra_ip}"
    try:
        subprocess.run(
            [
                "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
                "-keyout", str(KEY), "-out", str(CERT), "-days", "365",
                "-subj", "/CN=localhost",
                "-addext", f"subjectAltName={san}",
            ],
            check=True,
        )
        return True
    except (OSError, subprocess.CalledProcessError):
        print("\n[!] openssl bulunamadi.")
        print("    Mobilde kamera icin HTTPS gerekir. Secenekler:")
        print("    1) 'openssl' kurup tekrar dene (Git for Windows ile gelir).")
        print("    2) 'npx local-ssl-proxy --source 8443 --target 8000' kullan.")
        print("    3) 'ngrok http 8000' ile gecici https tuneli ac.")
        return False


def lan_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        return "127.0.0.1"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--https", action="store_true")
    ap.add_argument("--bind", default="0.0.0.0")
    args = ap.parse_args()

    ip = lan_ip()
    protocol = "http"
    use_https = False
    if args.https:
        if ensure_cert(ip if args.bind == "0.0.0.0" else None):
            protocol = "https"
            use_https = True
        else:
            print("[!] HTTPS baslatilamadi; HTTP ile devam ediliyor.")
            print("    Oyun PC'de calisir, ancak telefonda kamera/mikrofon icin HTTPS gerekir.\n")

    handler = Handler
    with Server((args.bind, args.port), handler) as httpd:
        if use_https:
            ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            ctx.load_cert_chain(certfile=str(CERT), keyfile=str(KEY))
            httpd.socket = ctx.wrap_socket(httpd.socket, server_side=True)

        print("\n  Iyi Pizza Guzel Pizza\n  ------------------------------")
        print(f"  PC      : {protocol}://localhost:{args.port}")
        if args.bind == "0.0.0.0":
            print(f"  Telefon : {protocol}://{ip}:{args.port}")
            if protocol == "http":
                print("  NOT: Telefonda kamera/mikrofon icin --https kullan.")
        print("  Durdurmak icin Ctrl+C\n")

        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\n  Sunucu kapatildi.")


if __name__ == "__main__":
    main()
