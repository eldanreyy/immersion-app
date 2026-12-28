"""Runs the shadowing app on this computer and saves uploads in the "sets" folder.

Start it with start.bat. Nothing outside this computer can reach it.

sets/<id>/set.json     the name and lines of a set
sets/<id>/audio.json   which audio the set uses
sets/<id>/episode/     the episode file
sets/<id>/clips/       the Anki clips
sets/.trash/           sets removed in the app

Each video is also saved as one .zip for the phone, in the OneDrive folder "Shadowing".
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import webbrowser
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlsplit

HERE = Path(__file__).resolve().parent
PAGES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/index.html": ("index.html", "text/html; charset=utf-8"),
    "/style.css": ("style.css", "text/css; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/builtin/hikaru1/lines.js": ("builtin/hikaru1/lines.js", "text/javascript; charset=utf-8"),
}
MEDIA_TYPES = {
    ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".aac": "audio/aac", ".wav": "audio/wav",
    ".ogg": "audio/ogg", ".oga": "audio/ogg", ".opus": "audio/ogg", ".flac": "audio/flac",
    ".mp4": "video/mp4", ".m4v": "video/mp4", ".mov": "video/quicktime",
    ".webm": "video/webm", ".mkv": "video/x-matroska",
    ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp",
}
MAX_JSON = 20 * 1024 * 1024
BLOCK = 256 * 1024
LOCK = threading.RLock()

# Added to the page by this server: refreshes it when the code changes.
LIVE_RELOAD = b"""<script>
(()=>{let last=null;setInterval(async()=>{
  let now;try{now=await(await fetch('api/changed')).json()}catch(e){return}
  if(last){
    if(now.page!==last.page){last=now;location.reload();return}
    if(now.css!==last.css)document.querySelector('link[href^="style.css"]').href='style.css?'+now.css;
  }
  last=now;
},1000)})();
</script>
"""


# What YouTube's own Android app sends. Newer versions may be needed one day.
YOUTUBE_APP = {"clientName": "ANDROID", "clientVersion": "20.10.38", "hl": "en"}
CAPTIONS = "https://www.youtube.com/api/timedtext?"


def commits():
    """Every git commit, newest first. Each one is a version, numbered by itself: 1.1 is the first commit. android/build.py uses this too."""
    try:
        log = subprocess.run(["git", "log", "-z", "--format=%aI%x1f%s%x1f%b"], cwd=HERE, capture_output=True, timeout=10,
                             check=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).stdout.decode("utf-8", "replace")
    except (OSError, subprocess.SubprocessError):
        log = ""
    found = []
    entries = [e for e in log.split("\0") if e]
    for i, entry in enumerate(entries):
        date, title, text = entry.split("\x1f", 2)
        text = re.sub(r"(?mi)^(co-authored-by|signed-off-by):.*$", "", text).strip()
        text = re.sub(r"(?<!\n)\n(?![\n*-])", " ", text)  # commit messages are wrapped by hand
        found.append({"version": f"1.{len(entries) - i}", "date": date, "title": title, "text": text})
    return found


def updates():
    """updates.js, for the Updates page."""
    return ("window.UPDATES=" + json.dumps(commits(), ensure_ascii=False) + ";\n").encode("utf-8")


class Problem(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def ask_youtube(url, data=None):
    headers = {"User-Agent": "com.google.android.youtube/20.10.38 (Linux; U; Android 14)", "Content-Type": "application/json"}
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data, headers), timeout=15) as r:
            return r.read(MAX_JSON)
    except urllib.error.HTTPError as e:
        raise Problem(502, "YouTube is refusing requests for now. Try again later." if e.code == 429 else f"YouTube answered with error {e.code}.")
    except OSError:
        raise Problem(502, "YouTube couldn't be reached. Check the internet connection.")


def youtube_tracks(video):
    """Title and length of a video, and its subtitles: language, whether YouTube generated them, and where to get them."""
    question = {"context": {"client": YOUTUBE_APP}, "videoId": video}
    try:
        x = json.loads(ask_youtube("https://www.youtube.com/youtubei/v1/player", json.dumps(question).encode()))
    except ValueError:
        raise Problem(502, "YouTube's answer couldn't be read.")
    state = x.get("playabilityStatus", {})
    if state.get("status") != "OK":
        raise Problem(502, "YouTube says: " + (state.get("reason") or "this video can't be played") + ".")
    tracks = x.get("captions", {}).get("playerCaptionsTracklistRenderer", {}).get("captionTracks", [])
    about = x.get("videoDetails", {})
    return {"title": about.get("title", ""), "length": int(about.get("lengthSeconds") or 0),
            "tracks": [{"lang": t["languageCode"], "auto": t.get("kind") == "asr", "url": t["baseUrl"]} for t in tracks]}


def check_id(value):
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", value):
        raise Problem(400, "Bad set id.")
    return value


def safe_name(value):
    """A file name that is allowed on Windows, or an error."""
    stem = value.split(".")[0].strip().upper()
    if (not value or len(value) > 200 or value != value.strip() or value[0] == "." or value[-1] == "."
            or re.search(r'[\x00-\x1f<>:"/\\|?*]', value)
            or re.fullmatch(r"CON|PRN|AUX|NUL|COM\d|LPT\d", stem)):
        raise Problem(400, "That file name can't be used. Rename the file and try again.")
    if Path(value).suffix.lower() not in MEDIA_TYPES:
        raise Problem(400, "That isn't an audio, video or picture type the app can save.")
    return value


def patiently(action):
    """Windows refuses to move a file that is still being played, so try for a moment."""
    for attempt in range(12):
        try:
            return action()
        except PermissionError:
            if attempt == 11:
                raise
            time.sleep(0.2)


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(path.name + ".part")
    temp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    patiently(lambda: os.replace(temp, path))


def check_set(data, set_id):
    number = lambda x: isinstance(x, (int, float)) and not isinstance(x, bool)
    ok = (isinstance(data, dict) and data.get("id") == set_id and isinstance(data.get("name"), str)
          and isinstance(data.get("lines"), list) and data["lines"]
          and all(isinstance(l, dict) and isinstance(l.get("ja"), str)
                  and number(l.get("n")) and number(l.get("s")) and number(l.get("e")) for l in data["lines"]))
    if not ok:
        raise Problem(400, "That set isn't in the right format.")
    return data


def phone_folder():
    """At the top of OneDrive, where it is easy to find on the phone."""
    drive = os.environ.get("OneDrive")
    return Path(drive) / "Shadowing" if drive and Path(drive).is_dir() else HERE / "For phone"


class Library:
    def __init__(self, root, phone):
        self.root = Path(root)
        self.phone = Path(phone)

    def phone_file(self, set_id):
        """The .zip that was made for a set earlier, whatever its name."""
        for path in self.phone.glob("*.zip"):
            try:
                with zipfile.ZipFile(path) as z:
                    if json.loads(z.read("info.json")).get("id") == set_id:
                        return path
            except (OSError, ValueError, KeyError, AttributeError, zipfile.BadZipFile):
                pass
        return None

    def pack(self, set_id, info):
        """Put a set and its files in one .zip. Uncompressed, because app.js reads it without a library."""
        audio, files = self.audio(set_id), []
        if audio and audio["kind"] == "ep":
            files = [self.root / set_id / "episode" / audio["name"]]
        elif audio:
            wanted = info["set"] and {l.get(k) for l in info["set"]["lines"] for k in ("a", "img")}
            files = [self.root / set_id / "clips" / n for n in audio["clips"] if not wanted or n in wanted]
        info["audio"] = {"kind": audio["kind"], "video": audio.get("video", False)} if files else None
        self.phone.mkdir(parents=True, exist_ok=True)
        size = sum(f.stat().st_size for f in files)
        if size > 3.9 * 1024 ** 3:
            raise Problem(413, "The video file is too big for this. Use a YouTube link instead.")
        if shutil.disk_usage(self.phone).free < size + 50 * 1024 * 1024:
            raise Problem(507, "There isn't enough free space on this computer.")
        temp = self.phone / f"{time.time_ns()}.tmp"  # OneDrive doesn't upload .tmp files
        try:
            with zipfile.ZipFile(temp, "w", zipfile.ZIP_STORED) as z:
                z.writestr("info.json", json.dumps(info, ensure_ascii=False))
                for f in files:
                    z.write(f, f.name)
            with LOCK:
                target = self.phone_file(set_id)
                if not target:
                    name = re.sub(r'[\x00-\x1f<>:"/\\|?*]', " ", info["name"]).strip(" .")[:80] or "Video"
                    target, n = self.phone / f"{name}.zip", 2
                    while target.exists():
                        target, n = self.phone / f"{name} ({n}).zip", n + 1
                patiently(lambda: os.replace(temp, target))
        finally:
            temp.unlink(missing_ok=True)
        return {"file": target.name, "size": target.stat().st_size}

    def audio(self, set_id):
        folder = self.root / set_id
        try:
            info = json.loads((folder / "audio.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        base = "media/" + set_id + "/"
        if info.get("kind") == "ep":
            name = str(info.get("file"))
            if (folder / "episode" / name).is_file():
                return {"kind": "ep", "name": name, "video": bool(info.get("video")),
                        "url": base + "episode/" + quote(name)}
        if info.get("kind") == "clips" and (folder / "clips").is_dir():
            clips = {p.name: base + "clips/" + quote(p.name) for p in (folder / "clips").iterdir()
                     if p.suffix.lower() in MEDIA_TYPES}
            if clips:
                return {"kind": "clips", "clips": clips}
        return None

    def everything(self):
        sets, audio, unreadable = [], {}, []
        if self.root.is_dir():
            for folder in sorted(self.root.iterdir()):
                if not folder.is_dir() or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", folder.name):
                    continue
                found = self.audio(folder.name)
                if found:
                    audio[folder.name] = found
                if (folder / "set.json").exists():
                    try:
                        text = (folder / "set.json").read_text(encoding="utf-8-sig")
                        sets.append(check_set(json.loads(text), folder.name))
                    except (OSError, ValueError, Problem):
                        unreadable.append(folder.name)
        return {"app": "shadowing", "sets": sets, "audio": audio, "unreadable": unreadable,
                "phone": f"{self.phone.parent.name} > {self.phone.name}"}

    def remove(self, set_id):
        folder = self.root / set_id
        if folder.is_dir():
            trash = self.root / ".trash"
            trash.mkdir(exist_ok=True)
            patiently(lambda: os.rename(folder, trash / f"{set_id} {time.time_ns()}"))
        packed = self.phone_file(set_id)
        if packed:
            patiently(packed.unlink)


class Server(ThreadingHTTPServer):
    allow_reuse_address = False
    daemon_threads = True


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    library = None
    unread = 0

    def log_message(self, *args):
        pass

    def reply(self, status, body, kind="application/json; charset=utf-8"):
        if not isinstance(body, bytes):
            body = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if status >= 400:
            # Take in the rest of a refused upload, or the browser never sees the reason.
            while self.unread and self.take(BLOCK):
                pass
            self.send_header("Connection", "close")
            self.close_connection = True
        self.end_headers()
        self.wfile.write(body)

    def handle_safely(self, action):
        try:
            port = self.server.server_address[1]
            hosts = (f"127.0.0.1:{port}", f"localhost:{port}")
            if self.headers.get("Host") not in hosts:
                raise Problem(403, "Not allowed.")
            origin = self.headers.get("Origin")
            if origin and origin not in ["http://" + h for h in hosts]:
                raise Problem(403, "Not allowed.")
            action()
        except Problem as e:
            self.reply(e.status, {"error": str(e)})
        except (ConnectionError, TimeoutError):
            self.close_connection = True
        except PermissionError:
            self.reply(500, {"error": "Windows says a file is in use. Stop the audio and try again."})
        except OSError as e:
            self.reply(500, {"error": e.strerror or "The file couldn't be saved."})

    def do_GET(self):
        self.handle_safely(self.get)

    def take(self, most):
        block = self.rfile.read(min(most, self.unread))
        self.unread -= len(block)
        return block

    def do_PUT(self):
        length = self.headers.get("Content-Length", "")
        self.unread = int(length) if length.isdecimal() else 0
        self.handle_safely(self.put)

    def do_DELETE(self):
        self.handle_safely(self.delete)

    def parts(self):
        url = urlsplit(self.path)
        return [unquote(p) for p in url.path.strip("/").split("/")], parse_qs(url.query)

    def get(self):
        path = urlsplit(self.path).path
        if path in PAGES:
            name, kind = PAGES[path]
            body = (HERE / name).read_bytes()
            if name == "index.html":
                body = body.replace(b"</body>", LIVE_RELOAD + b"</body>", 1)
            return self.reply(200, body, kind)
        if path == "/updates.js":
            return self.reply(200, updates(), "text/javascript; charset=utf-8")
        if path == "/api/sets":
            with LOCK:
                return self.reply(200, self.library.everything())
        if path == "/api/changed":
            stamp = lambda n: (HERE / n).stat().st_mtime_ns
            return self.reply(200, {"page": f"{stamp('index.html')}-{stamp('app.js')}-{stamp('builtin/hikaru1/lines.js')}", "css": str(stamp("style.css"))})
        parts, query = self.parts()
        if len(parts) == 3 and parts[:2] == ["api", "youtube"]:
            return self.reply(200, youtube_tracks(check_id(parts[2])))
        if path == "/api/captions":
            url = query.get("url", [""])[0]
            if not url.startswith(CAPTIONS):
                raise Problem(400, "Bad address.")
            return self.reply(200, ask_youtube(url))
        if len(parts) == 4 and parts[0] == "media" and parts[2] in ("episode", "clips"):
            return self.send_media(self.library.root / check_id(parts[1]) / parts[2] / safe_name(parts[3]))
        if len(parts) == 3 and parts[0] == "builtin":
            return self.send_media(HERE / "builtin" / check_id(parts[1]) / safe_name(parts[2]))
        raise Problem(404, "Not found.")

    def send_media(self, path):
        if not path.is_file():
            raise Problem(404, "Not found.")
        with open(path, "rb") as f:
            size = os.fstat(f.fileno()).st_size
            first, last, status = 0, size - 1, 200
            match = re.fullmatch(r"bytes=(\d*)-(\d*)", self.headers.get("Range", ""))
            if match and (match[1] or match[2]):
                if match[1]:
                    first = int(match[1])
                    last = min(int(match[2]), size - 1) if match[2] else size - 1
                else:
                    first = max(0, size - int(match[2]))
                if first > last:
                    raise Problem(416, "Nothing there.")
                status = 206
            self.send_response(status)
            self.send_header("Content-Type", MEDIA_TYPES[path.suffix.lower()])
            self.send_header("Content-Length", str(last - first + 1))
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Cache-Control", "no-cache")
            if status == 206:
                self.send_header("Content-Range", f"bytes {first}-{last}/{size}")
            self.end_headers()
            f.seek(first)
            left = last - first + 1
            try:
                while left:
                    block = f.read(min(BLOCK, left))
                    if not block:
                        break
                    self.wfile.write(block)
                    left -= len(block)
            except OSError:
                pass  # the browser stopped listening
            if left:
                self.close_connection = True

    def length(self):
        if not self.unread:
            raise Problem(400, "The file is empty.")
        return self.unread

    def receive(self, folder):
        """Save the upload under a temporary name, so a half upload never counts."""
        size = self.length()
        folder.mkdir(parents=True, exist_ok=True)
        if shutil.disk_usage(folder).free < size + 50 * 1024 * 1024:
            raise Problem(507, "There isn't enough free space on this computer.")
        temp = folder / f"upload-{time.time_ns()}.part"
        try:
            with open(temp, "wb") as f:
                while self.unread:
                    block = self.take(BLOCK)
                    if not block:
                        raise ConnectionError
                    f.write(block)
        except BaseException:
            temp.unlink(missing_ok=True)
            raise
        return temp

    def put(self):
        parts, query = self.parts()
        if len(parts) == 3 and parts[:2] == ["api", "phone"]:
            return self.reply(200, self.save_for_phone(check_id(parts[2])))
        if len(parts) < 3 or parts[:2] != ["api", "sets"]:
            raise Problem(404, "Not found.")
        set_id = check_id(parts[2])
        folder = self.library.root / set_id
        what = parts[3:]
        if not what:
            size = self.length()
            if size > MAX_JSON:
                raise Problem(413, "That set is too big.")
            try:
                data = json.loads(self.take(size))
            except ValueError:
                raise Problem(400, "That set isn't in the right format.")
            with LOCK:
                write_json(folder / "set.json", check_set(data, set_id))
        elif len(what) == 2 and what[0] == "clips":
            name = safe_name(what[1])
            temp = self.receive(folder / "clips")
            try:
                with LOCK:
                    patiently(lambda: os.replace(temp, folder / "clips" / name))
                    write_json(folder / "audio.json", {"kind": "clips"})
            finally:
                temp.unlink(missing_ok=True)
        elif len(what) == 2 and what[0] == "episode":
            self.save_episode(folder, safe_name(what[1]), query.get("video") == ["1"])
        else:
            raise Problem(404, "Not found.")
        self.reply(200, {"audio": self.library.audio(set_id)})

    def save_for_phone(self, set_id):
        size = self.length()
        if size > MAX_JSON:
            raise Problem(413, "That set is too big.")
        try:
            info = json.loads(self.take(size))
        except ValueError:
            info = None
        if not isinstance(info, dict) or info.get("id") != set_id or not isinstance(info.get("name"), str):
            raise Problem(400, "That set isn't in the right format.")
        info = {"id": set_id, "name": info["name"], "yt": str(info.get("yt") or ""),
                "set": check_set(info["set"], set_id) if info.get("set") else None}
        return self.library.pack(set_id, info)

    def save_episode(self, folder, name, video):
        temp = self.receive(folder / "episode")
        try:
            with LOCK:
                # A new name each time, because the old file may still be playing.
                target, n = folder / "episode" / name, 2
                while target.exists():
                    target = folder / "episode" / f"{Path(name).stem} ({n}){Path(name).suffix}"
                    n += 1
                os.rename(temp, target)
                write_json(folder / "audio.json", {"kind": "ep", "file": target.name, "video": video})
                for old in (folder / "episode").iterdir():
                    if old != target and old.suffix != ".part":
                        try:
                            old.unlink()  # the app's own copy of the replaced episode
                        except OSError:
                            pass
        finally:
            temp.unlink(missing_ok=True)

    def delete(self):
        parts, _ = self.parts()
        if len(parts) != 3 or parts[:2] != ["api", "sets"]:
            raise Problem(404, "Not found.")
        with LOCK:
            self.library.remove(check_id(parts[2]))
        self.reply(200, {})


def already_running(address):
    try:
        with urllib.request.urlopen(address + "api/sets", timeout=3) as r:
            return json.load(r).get("app") == "shadowing"
    except (OSError, ValueError):
        return False


def main():
    options = argparse.ArgumentParser(description="Shadowing practice")
    options.add_argument("--port", type=int, default=8919)
    options.add_argument("--sets", default=HERE / "sets", help="where uploads are saved")
    options.add_argument("--phone", default=phone_folder(), help="where the files for the phone are saved")
    options.add_argument("--no-browser", action="store_true")
    args = options.parse_args()
    address = f"http://127.0.0.1:{args.port}/"
    Handler.library = Library(args.sets, args.phone)
    try:
        server = Server(("127.0.0.1", args.port), Handler)
    except OSError:
        if already_running(address):
            print("The app is already running. Opening it in the browser.")
            if not args.no_browser:
                webbrowser.open(address)
            return 0
        print(f"Port {args.port} is used by another program. Close it and try again.")
        return 1
    print("Shadowing practice is running at", address)
    print("Uploads are saved in", Path(args.sets).resolve())
    print("Keep this window open while you use the app. Close it to stop.", flush=True)
    if not args.no_browser:
        webbrowser.open(address)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
