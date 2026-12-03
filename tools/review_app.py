"""A small local app to decide what to do with the flags marked for review (tools/review_flags.py).

    python tools/review_app.py          then open http://localhost:8766/tools/review/

It serves the repository and keeps the decisions in tools/review_decisions.json
({code: {"action": ..., "note": ...}}), saved on every click: Claude (or a script) reads them
from there and applies them. Only the standard library is used.
"""
import json
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DECISIONS = ROOT / "tools" / "review_decisions.json"
PORT = 8766


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/api/decisions":
            body = DECISIONS.read_bytes() if DECISIONS.exists() else b"{}"
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()

    def do_POST(self):
        if self.path != "/api/decisions":
            self.send_error(404)
            return
        data = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
        DECISIONS.write_text(json.dumps(data, indent=1, ensure_ascii=False, sort_keys=True) + "\n", encoding="utf-8")
        self.send_response(204)
        self.end_headers()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", PORT), partial(Handler, directory=str(ROOT)))
    print(f"Review app: http://localhost:{PORT}/tools/review/   (Ctrl+C to stop)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        sys.exit(0)
