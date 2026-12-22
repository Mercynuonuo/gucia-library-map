"""Optional local HTTPS test for target/dist. Requires OpenSSL on PATH.
Trust the ephemeral certificate only inside this test process.
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import ssl
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.error import URLError

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "target/dist"
if not (Path(sys.executable).parent / "worker/release.py").is_file():
    sys.path.insert(0, str(ROOT / "worker"))
import release

requests = []


class LocalFiles(SimpleHTTPRequestHandler):
    def do_GET(self):
        requests.append(self.path)
        if self.path == "/moved.json":
            self.send_response(302)
            self.send_header("Location", "/latest.json")
            self.end_headers()
        elif self.path in ("/latest.json", "/" + asset):
            super().do_GET()
        else:
            self.send_error(404)


def verify(folder, address):
    source = address + "/latest.json"
    os.environ["NO_PROXY"] = "127.0.0.1"
    try:
        release.latest(source)
    except URLError as exc:
        assert isinstance(exc.reason, ssl.SSLCertVerificationError), exc
    else:
        raise AssertionError("Untrusted certificate was accepted")
    os.environ["SSL_CERT_FILE"] = str(folder / "cert.pem")
    try:
        release.latest(address + "/moved.json")
    except release.UpdateError as exc:
        assert "跳转" in str(exc)
    else:
        raise AssertionError("Unexpected redirect")
    info = release.latest(source)
    assert info["asset"] == asset
    staged = release.stage(source, info, folder)
    assert release.swap.digest(staged) == release.swap.digest(DIST / release.APP)
    assert requests == ["/moved.json", "/latest.json", "/" + asset]
    print("Verified local HTTPS release", info["tag"], info["size"], "bytes")


if __name__ == "__main__":
    asset = json.loads((DIST / "latest.json").read_text(encoding="utf-8"))["asset"]
    with TemporaryDirectory(dir=ROOT / "target") as tmp:
        folder = Path(tmp)
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                        "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1",
                        "-keyout", "key.pem", "-out", "cert.pem"],
                       cwd=tmp, check=True, stderr=subprocess.PIPE)
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(folder / "cert.pem", folder / "key.pem")
        with ThreadingHTTPServer(("127.0.0.1", 0), partial(LocalFiles, directory=str(DIST))) as server:
            server.socket = ctx.wrap_socket(server.socket, server_side=True)
            Thread(target=server.serve_forever, daemon=True).start()
            try:
                verify(folder, f"https://127.0.0.1:{server.server_port}")
            finally:
                server.shutdown()
