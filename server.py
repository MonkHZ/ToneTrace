"""ToneTrace local server: serves the web app and runs Demucs stem separation.

Usage (after setup-stems.ps1):
    ~/.venvs/tonetrace/Scripts/python.exe server.py [--port 5173]

API
  GET  /api/health    -> {"ok": true, "model": "htdemucs_6s", "ready": bool}
  POST /api/separate  body: float32 little-endian PCM, interleaved, 44.1 kHz
                      headers: X-Channels (1 or 2)
                      query:   stems=guitar,bass (any of drums,bass,other,vocals,guitar,piano)
                      reply:   concatenated mono float32 stems, in the order of the
                               X-Stems response header; X-Length = samples per stem.

Audio is decoded in the browser, so no ffmpeg is needed. Everything stays on this machine.
"""

import argparse
import json
import os
import sys
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

ROOT = os.path.dirname(os.path.abspath(__file__))
MODEL_NAME = "htdemucs_6s"  # 6 sources, including guitar and piano
SAMPLE_RATE = 44100
MAX_SECONDS = 15 * 60

_model = None
_model_lock = threading.Lock()
_run_lock = threading.Lock()


def get_model():
    """Load Demucs once (downloads weights on first use)."""
    global _model
    with _model_lock:
        if _model is None:
            from demucs.pretrained import get_model as load

            m = load(MODEL_NAME)
            m.eval()
            _model = m
    return _model


def separate(pcm, channels, wanted):
    import numpy as np
    import torch
    from demucs.apply import apply_model

    model = get_model()
    audio = np.frombuffer(pcm, dtype="<f4").reshape(-1, channels).T.copy()
    if channels == 1:
        audio = np.repeat(audio, 2, axis=0)
    wav = torch.from_numpy(audio)
    ref = wav.mean(0)
    mean, std = ref.mean(), ref.std() + 1e-8
    wav = (wav - mean) / std
    threads = max(1, (os.cpu_count() or 2) - 1)
    torch.set_num_threads(threads)
    with _run_lock, torch.no_grad():
        out = apply_model(model, wav[None], device="cpu", shifts=0, split=True, overlap=0.25, progress=False)[0]
    out = out * std + mean
    names = list(model.sources)
    result = []
    for name in wanted:
        stem = out[names.index(name)].mean(0).numpy().astype("<f4")  # mono
        result.append(stem)
    return result


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):
        if "/api/" in (self.path or ""):
            sys.stderr.write("[api] " + fmt % args + "\n")

    def _json(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.startswith("/api/health"):
            return self._json(200, {"ok": True, "model": MODEL_NAME, "ready": _model is not None,
                                    "sources": ["drums", "bass", "other", "vocals", "guitar", "piano"]})
        return super().do_GET()

    def do_POST(self):
        url = urlparse(self.path)
        if url.path != "/api/separate":
            return self._json(404, {"error": "not found"})
        try:
            channels = int(self.headers.get("X-Channels", "2"))
            length = int(self.headers.get("Content-Length", "0"))
            if channels not in (1, 2) or length <= 0:
                return self._json(400, {"error": "bad audio header"})
            if length > MAX_SECONDS * SAMPLE_RATE * channels * 4:
                return self._json(413, {"error": "audio too long (max 15 minutes)"})
            wanted = [s for s in parse_qs(url.query).get("stems", ["guitar,bass"])[0].split(",") if s]
            valid = {"drums", "bass", "other", "vocals", "guitar", "piano"}
            if not wanted or any(s not in valid for s in wanted):
                return self._json(400, {"error": "unknown stem"})
            pcm = self.rfile.read(length)
            t0 = time.time()
            stems = separate(pcm, channels, wanted)
            sys.stderr.write(f"[api] separated {len(pcm) / 4 / channels / SAMPLE_RATE:.1f}s of audio in {time.time() - t0:.1f}s\n")
            body = b"".join(s.tobytes() for s in stems)
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("X-Stems", ",".join(wanted))
            self.send_header("X-Length", str(len(stems[0])))
            self.send_header("Access-Control-Expose-Headers", "X-Stems, X-Length")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except Exception as e:  # report failures to the page instead of dropping the connection
            sys.stderr.write(f"[api] separation failed: {e!r}\n")
            return self._json(500, {"error": str(e)})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=5173)
    ap.add_argument("--preload", action="store_true", help="load the model at startup")
    args = ap.parse_args()
    if args.preload:
        threading.Thread(target=get_model, daemon=True).start()
    srv = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"ToneTrace running at http://127.0.0.1:{args.port}  (stem separation: {MODEL_NAME})", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
