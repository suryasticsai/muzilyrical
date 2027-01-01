#!/usr/bin/env python3
"""Muzilyrical — generate a song with sunoapi.org using the SUNOAPI_KEY repo secret.

Modes:
  --check                    Read-only auth check (record-info with a fake task id).
                             Valid key -> code 200. Spends NO credits.
  (default) generate         POST /api/v1/generate, poll record-info until SUCCESS,
                             download audio into library/<Author>/<Title>/song.mp3
                             (+ meta.json). Used by .github/workflows/generate-suno.yml.

Env: SUNOAPI_KEY (required). Stdlib only — no pip installs.
"""
import argparse
import json
import os
import re
import sys
import time
import urllib.request
import urllib.error

BASE = "https://api.sunoapi.org/api/v1"


def api(method, path, key, body=None):
    url = BASE + path
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Authorization", f"Bearer {key}")
    req.add_header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")
    req.add_header("Accept", "application/json")
    if body is not None:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        raw = e.read().decode(errors="replace")
        try:
            return json.loads(raw)
        except Exception:
            raise SystemExit(f"HTTP {e.code} on {path}: {raw[:300]}")


def check_key(key):
    res = api("GET", "/generate/record-info?taskId=muzilyrical_key_check", key)
    if res.get("code") == 200:
        print("OK: SUNOAPI_KEY is valid (auth accepted).")
        return True
    print(f"FAIL: key rejected -> {res}")
    return False


def config_value(key, default):
    try:
        text = open("config.yml", encoding="utf-8").read()
    except Exception:
        return default
    m = re.search(rf"^{key}:\s*(.+)$", text, re.M)
    return m.group(1).strip().strip('"').strip("'") if m else default


def safe(name):
    return re.sub(r'[\\/:*?"<>|]+', " ", str(name)).strip()[:120] or "Untitled"


def download(url, dest):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=300) as r, open(dest, "wb") as f:
        while True:
            chunk = r.read(1 << 20)
            if not chunk:
                break
            f.write(chunk)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="read-only key validation (no credits)")
    ap.add_argument("--prompt", default="")
    ap.add_argument("--title", default="Untitled")
    ap.add_argument("--style", default="")
    ap.add_argument("--instrumental", action="store_true")
    args = ap.parse_args()

    key = os.environ.get("SUNOAPI_KEY", "").strip()
    if not key:
        sys.exit("SUNOAPI_KEY env var is missing (set it as a repo secret).")

    if args.check:
        sys.exit(0 if check_key(key) else 1)

    if not args.prompt.strip():
        sys.exit("--prompt is required for generation")

    payload = {
        "prompt": args.prompt,
        "customMode": bool(args.style or args.title),
        "instrumental": bool(args.instrumental),
        "model": "V6",
    }
    if args.style:
        payload["style"] = args.style
    if args.title:
        payload["title"] = args.title[:80]
    payload["callBackUrl"] = "https://example.com/muzilyrical-callback"

    print("Creating generation task on sunoapi.org…")
    res = api("POST", "/generate", key, payload)
    if res.get("code") != 200 or not res.get("data", {}).get("taskId"):
        sys.exit(f"Generate failed: {res}")
    task_id = res["data"]["taskId"]
    print(f"Task: {task_id} — polling (generation takes ~1–3 min)…")

    deadline = time.time() + 600
    tracks = None
    while time.time() < deadline:
        time.sleep(15)
        info = api("GET", f"/generate/record-info?taskId={task_id}", key)
        data = info.get("data") or {}
        status = data.get("status")
        print(f"  status: {status}")
        if status == "SUCCESS":
            tracks = (data.get("response") or {}).get("data") or []
            break
        if status in ("FAILED", "CREATE_TASK_FAILED", "GENERATE_FAILED"):
            sys.exit(f"Generation failed: {data}")
    if not tracks:
        sys.exit("Timed out waiting for generation.")

    author = config_value("author", "Artist Name")
    label = config_value("label", "Independent")
    title = tracks[0].get("title") or args.title or "Untitled"
    out_dir = os.path.join("library", safe(author), safe(title))
    os.makedirs(out_dir, exist_ok=True)

    for i, tr in enumerate(tracks):
        url = tr.get("audio_url")
        if not url:
            continue
        name = "song.mp3" if i == 0 else f"song-{i + 1}.mp3"
        dest = os.path.join(out_dir, name)
        print(f"Downloading {url} -> {dest}")
        download(url, dest)

    meta = {
        "title": title,
        "author": author,
        "label": label,
        "source": "sunoapi.org",
        "taskId": task_id,
        "tracks": tracks,
    }
    with open(os.path.join(out_dir, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)
    print(f"Saved to {out_dir}")


if __name__ == "__main__":
    main()
