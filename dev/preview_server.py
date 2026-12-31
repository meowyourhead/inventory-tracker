"""Browser preview of the Inventory UI for development checks.

Serves the real ui/index.html plus its embedded assets, and answers /api/*
with an in-memory stub so the page runs in an ordinary browser. Saves are kept
in memory only; the data file is never written.

    python dev/preview_server.py [--port 8765] [--readonly] [--data PATH]
"""

import argparse
import json
import mimetypes
import tomllib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VERSION = tomllib.loads((ROOT / "Cargo.toml").read_text(encoding="utf-8"))["package"]["version"]

# Mirrors the asset map in src/main.rs (serve).
ASSETS = {
    "/barcodes.js": "ui/barcodes.js",
    **{f"/fonts/tiempos-{face}.otf": str(ROOT.parent / "fonts" / f"tiempos-{face}.otf")
       for face in ("headline", "text", "medium")},
    "/build/icon.png": "assets/icon.png",
    "/animals/tabby.png": "assets/icon.png",
    **{f"/animals/{p.name}": str(p) for p in (ROOT / "assets/animals").glob("*.png")},
    "/theme/cyberpunk-logo.svg": "assets/cyberpunk-logo.svg",
    "/theme/genshin-logo.svg": "assets/genshin-logo.svg",
    "/theme/zzz-logo.png": "assets/zzz-logo.png",
    "/fonts/zh-cn.ttf": "zh-cn.ttf",
    "/fonts/yinpin-hongmeng.ttf": "fonts/yinpin-hongmeng.ttf",
    "/fonts/rajdhani-500.woff2": "fonts/rajdhani-latin-500-normal.woff2",
    "/fonts/rajdhani-600.woff2": "fonts/rajdhani-latin-600-normal.woff2",
    "/fonts/rajdhani-700.woff2": "fonts/rajdhani-latin-700-normal.woff2",
    "/fonts/share-tech-mono-400.woff2": "fonts/share-tech-mono-latin-400-normal.woff2",
    "/fonts/Jersey10-Regular.ttf": "fonts/Jersey10-Regular.ttf",
    "/fonts/alegreya-sans-400.woff2": "fonts/alegreya-sans-latin-400-normal.woff2",
    "/fonts/alegreya-sans-500.woff2": "fonts/alegreya-sans-latin-500-normal.woff2",
    "/fonts/alegreya-sans-700.woff2": "fonts/alegreya-sans-latin-700-normal.woff2",
    "/fonts/hanken-grotesk.woff2": "fonts/hanken-grotesk-latin-wght-normal.woff2",
    "/fonts/source-serif-4.woff2": "fonts/source-serif-4-latin-opsz-normal.woff2",
    "/cursors/gi_arrow.cur": "cursors/gi_arrow.cur",
    "/cursors/gi_link.cur": "cursors/gi_link.cur",
    "/cursors/gi_busy.cur": "cursors/gi_busy.cur",
    "/cursors/gi_working.cur": "cursors/gi_working.cur",
}

EMPTY = {"items": [], "transactions": [], "catalogLog": [], "settings": {}}


def make_handler(data, readonly):
    state = {"data": data}

    def status():
        return {"owned": not readonly, "user": "preview", "lock": None, "dataFile": "(preview)"}

    def api(method):
        if method == "admin":
            return {"ok": True, "admin": False, "user": "Preview", "locked": ["name","order","restore","delete","import","backup","scope","timeout"]}
        if method == "update-info":
            return {"version": VERSION}
        if method == "update-check":
            return {"ok": True, "current": VERSION, "latest": VERSION, "available": False}
        if method == "load":
            return {"ok": True, "data": state["data"], "status": status()}
        if method == "lock":
            return {"ok": not readonly, "status": status()}
        if method == "unlock":
            return {"ok": True, "status": status()}
        if method == "activity":
            return True
        if method == "snapshot":
            return {"ok": not readonly}
        if method == "backup-status":
            return {"ok": True, "path": "(preview)", "isDefault": True, "exists": True}
        if method.startswith("window-") or method == "resize":
            return {"ok": True, "maximized": True, "width": 1496, "height": 946}
        return {"ok": False, "error": "preview stub"}

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            pass

        def send(self, code, body, ctype):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            path = self.path.split("?", 1)[0]
            if path in ("/", "/index.html"):
                file = ROOT / "ui" / "index.html"
            elif path in ASSETS:
                file = ROOT / ASSETS[path]
            elif path.startswith("/dev/") and ".." not in path:
                file = ROOT / path.lstrip("/")
            else:
                return self.send(404, b"not found", "text/plain")
            if not file.is_file():
                return self.send(404, b"not found", "text/plain")
            ctype = mimetypes.guess_type(file.name)[0] or "application/octet-stream"
            if file.suffix in (".js", ".mjs"):
                ctype = "text/javascript"
            if file.suffix == ".html":
                ctype = "text/html; charset=utf-8"
            self.send(200, file.read_bytes(), ctype)

        def do_POST(self):
            path = self.path.split("?", 1)[0]
            if not path.startswith("/api/"):
                return self.send(404, b"not found", "text/plain")
            length = int(self.headers.get("Content-Length") or 0)
            body = self.rfile.read(length) if length else b"null"
            method = path[len("/api/"):]
            if method in ("save", "save-name", "save-icon", "save-import", "save-restore", "save-clear"):
                if readonly:
                    result = {"ok": False, "error": "read-only preview"}
                else:
                    state["data"] = json.loads(body or b"null")
                    result = {"ok": True}
            else:
                result = api(method)
            self.send(200, json.dumps(result).encode(), "application/json")

    return Handler


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--readonly", action="store_true")
    ap.add_argument("--data", default=str(ROOT / "inventory.json"))
    args = ap.parse_args()
    path = Path(args.data)
    data = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else dict(EMPTY)
    server = ThreadingHTTPServer(("127.0.0.1", args.port), make_handler(data, args.readonly))
    print(f"Inventory UI preview on http://localhost:{args.port}/ (readonly={args.readonly})", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
