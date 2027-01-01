#!/usr/bin/env python3
"""Muzilyrical — auto-fetch a public Suno song's metadata + lyrics (server-side).

Browsers can't read suno.com pages (no CORS headers), so this runs in GitHub
Actions (or anywhere server-side): it downloads the public song page, extracts
the embedded clip object (title, author handle, style/tags description,
duration, model, plays, cover art) and metadata.prompt (full lyrics), then
writes library/<handle>/<title>/metadata.json + lyrics.txt (+ cover.jpg,
and the audio file with --download-audio).

Stdlib only. No API key needed — uses only public pages.
"""
import argparse
import json
import os
import re
import sys
import urllib.request

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}


def fetch_text(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode("utf-8", errors="replace")


def download(url, dest):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=300) as r, open(dest, "wb") as f:
        while True:
            chunk = r.read(1 << 20)
            if not chunk:
                break
            f.write(chunk)


def field(win, key):
    m = re.search(re.escape(key) + r'"?\s*:\s*("(?:[^"\\]|\\.)*"|[0-9.]+|true|false|null)', win)
    if not m:
        return None
    raw = m.group(1)
    if raw.startswith('"'):
        try:
            return json.loads(raw)
        except Exception:
            return raw[1:-1]
    if raw in ("true", "false"):
        return raw == "true"
    if raw == "null":
        return None
    try:
        return float(raw) if "." in raw else int(raw)
    except ValueError:
        return raw


def decrypt_audio(uuid):
    """Suno encrypts the CloudFront stream. Rights flow: POST /a/api/mango/rights
    -> SHA256(glt) wrapping key -> AES-GCM unwrap content key/IV (AAD = uuid)
    -> AES-CTR decrypt. Returns (plaintext_bytes, ext). Needs `cryptography`."""
    import base64
    import hashlib
    from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    body = json.dumps({"content_params": {"content_id": uuid, "content_type": "clip"}}).encode()
    req = urllib.request.Request(
        "https://suno.com/a/api/mango/rights", data=body, method="POST",
        headers={**UA, "Content-Type": "application/json", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        rights = json.loads(r.read().decode())
    wrapping = hashlib.sha256(rights["glt"].encode()).digest()

    def unwrap(v):
        b = base64.urlsafe_b64decode(v + "=" * (-len(v) % 4))
        return AESGCM(wrapping).decrypt(b[:12], b[12:], uuid.encode())

    key, iv = unwrap(rights["key"]), unwrap(rights["iv"])
    enc_req = urllib.request.Request(
        f"https://d2lwuy8qc234o3.cloudfront.net/1/clip/{uuid}.m4a", headers=UA)
    with urllib.request.urlopen(enc_req, timeout=300) as r:
        encrypted = r.read()
    dec = Cipher(algorithms.AES(key), modes.CTR(iv)).decryptor()
    plain = dec.update(encrypted) + dec.finalize()
    if plain[4:8] == b"ftyp":
        ext = "m4a"
    elif plain[:4] == b"\x1a\x45\xdf\xa3":
        ext = "webm"
    elif plain[:3] == b"ID3" or (plain[0] == 0xFF and (plain[1] & 0xE0) == 0xE0):
        ext = "mp3"
    elif plain[:4] == b"RIFF":
        ext = "wav"
    else:
        raise SystemExit("Decrypted audio is not a recognized container")
    return plain, ext


def safe(name):
    return re.sub(r'[\\/:*?"<>|]+', " ", str(name)).strip()[:120] or "Untitled"


def extract(uuid, html):
    un = html.replace('\\"', '"')
    anchor = un.find("audio_url")
    win = un[max(0, anchor - 3500): anchor + 12000] if anchor >= 0 else un

    def og(prop):
        m = re.search(rf'property="{prop}" content="([^"]*)"', html)
        return m.group(1) if m else None

    lyrics = None
    m = re.search(r'"metadata"\s*:\s*\{[^}]*"prompt"\s*:\s*"((?:[^"\\]|\\.)*)"', un)
    if m:
        try:
            lyrics = json.loads('"' + m.group(1) + '"')
        except Exception:
            lyrics = m.group(1)
        # RSC payloads double-escape newlines — normalize literal \n to real newlines
        if "\\n" in lyrics:
            lyrics = lyrics.replace("\\n", "\n")

    m4a = re.search(r"https://d2lwuy8qc234o3\.cloudfront\.net/1/clip/" + re.escape(uuid) + r"\.m4a", html)
    meta = {
        "id": field(win, '"id"') or uuid,
        "title": field(win, '"title"') or og("og:title") or f"Suno Song {uuid[:8]}",
        "author_handle": field(win, '"handle"'),
        "description": field(win, '"tags"') or og("og:description"),
        "display_tags": field(win, '"display_tags"'),
        "duration": field(win, '"duration"'),
        "image_url": field(win, '"image_url"') or og("og:image"),
        "image_large_url": field(win, '"image_large_url"') or og("og:image"),
        "avatar_url": field(win, '"avatar_image_url"'),
        "created_at": field(win, '"created_at"'),
        "updated_at": field(win, '"updated_at"'),
        "model_version": field(win, '"major_model_version"'),
        "model_name": field(win, '"model_name"'),
        "status": field(win, '"status"'),
        "play_count": field(win, '"play_count"'),
        "upvote_count": field(win, '"upvote_count"'),
        "audio_m4a": m4a.group(0) if m4a else f"https://d2lwuy8qc234o3.cloudfront.net/1/clip/{uuid}.m4a",
        "page_url": f"https://suno.com/song/{uuid}",
        "lyrics": lyrics,
    }
    return meta


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--song", required=True, help="Suno song URL or UUID")
    ap.add_argument("--out-dir", default="library")
    ap.add_argument("--download-audio", action="store_true")
    args = ap.parse_args()

    m = re.search(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", args.song, re.I)
    if not m:
        sys.exit(f"Could not find a song UUID in: {args.song}")
    uuid = m.group(0).lower()

    html = fetch_text(f"https://suno.com/song/{uuid}")
    meta = extract(uuid, html)
    author_dir = safe(meta.get("author_handle") or "Unknown Author")
    title_dir = safe(meta.get("title") or uuid)
    out = os.path.join(args.out_dir, author_dir, title_dir)
    os.makedirs(out, exist_ok=True)

    with open(os.path.join(out, "metadata.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)
    print(f"Title:    {meta['title']}")
    print(f"Author:   @{meta.get('author_handle')}  Duration: {meta.get('duration')}s  Model: {meta.get('model_version')}")
    print(f"Tags:     {str(meta.get('display_tags'))}  Plays: {meta.get('play_count')}")

    if meta.get("lyrics"):
        with open(os.path.join(out, "lyrics.txt"), "w", encoding="utf-8") as f:
            f.write(meta["lyrics"])
        print(f"Lyrics:   {len(meta['lyrics'])} chars -> lyrics.txt")
    else:
        print("Lyrics:   not present on the public page for this song")

    if meta.get("image_large_url"):
        try:
            download(meta["image_large_url"], os.path.join(out, "cover.jpg"))
            print("Cover:    cover.jpg downloaded")
        except Exception as e:
            print(f"Cover:    download failed ({e})")

    if args.download_audio:
        try:
            plain, ext = decrypt_audio(uuid)
        except ImportError:
            sys.exit("The 'cryptography' package is required for audio decryption (pip install cryptography)")
        dest = os.path.join(out, f"song.{ext}")
        with open(dest, "wb") as f:
            f.write(plain)
        print(f"Audio:    decrypted {ext} -> {dest} ({len(plain)} bytes)")

    print(f"Saved to {out}")


if __name__ == "__main__":
    main()
