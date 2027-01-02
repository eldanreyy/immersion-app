package app.shadowing;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The phone's version of server.py: same addresses, same "sets" folder layout.
 * Other apps on the phone can reach 127.0.0.1 too, so every request must carry the key cookie.
 */
final class LocalServer {
    interface Pages { InputStream open(String name) throws IOException; }

    /** AnkiDroid, as far as the page needs it. May take long: the first time, the user is asked for permission. */
    interface Anki {
        JSONArray decks() throws Refused, JSONException;
        /** All words of the VOCABS deck, each marked as mature or not. */
        JSONArray vocab() throws Refused, JSONException;
        /** The deck's name and counts, and the next cards (up to five) in AnkiDroid's order: both sides and the note type's CSS. */
        JSONObject next(String deck) throws Refused, JSONException;
        /** Rates a card from next(). Says "stale" if the card was answered elsewhere since then, and "unlogged" if the stats missed it. */
        JSONObject answer(JSONObject rating) throws Refused, JSONException;
        /** How many cards of the VOCABS deck are mature: {count}. Also kept as the count of today. */
        JSONObject known() throws Refused, JSONException;
        /** Saves a word, {deck, fields}, as a new Lapis note in that deck. Says "had" if the deck has the word already. */
        JSONObject add(JSONObject word) throws Refused, JSONException;
        /** Asks AnkiDroid to sync with AnkiWeb. Nobody tells how the sync itself ends. */
        void sync() throws Refused;
        /** The name of the folder with AnkiDroid's pictures and sounds, or "". With pick, the user chooses it first. */
        JSONObject media(boolean pick) throws Refused, JSONException;
        /** A picture or sound from that folder. */
        FileInputStream file(String name) throws IOException;
    }

    /** The log behind the stats in Profile. */
    interface Study {
        JSONObject stats() throws Refused, JSONException;
        /** Saves how long a video has played in Watch: {start, video, title, ms, words}. The same start means the same session. */
        void watched(JSONObject session) throws Refused, JSONException;
    }

    /** yt-dlp and ffmpeg. Both calls take seconds, and more right after an install. */
    interface Tools {
        JSONObject versions() throws Refused, JSONException;
        /** Gets the newest yt-dlp. */
        JSONObject update() throws Refused, JSONException;
    }

    /** Subtitles made with Groq and DeepL, and the keys for these two. */
    interface Subs {
        /** Which keys are there, {groq, deepl}, never the keys themselves. */
        JSONObject keys() throws JSONException;
        void setKeys(JSONObject keys) throws Refused;
        /** Starts making the subtitles of a downloaded video: "ja", with the English after it, or only "en". */
        void make(String id, String what) throws Refused;
    }

    /** Why AnkiDroid or the downloader can't be used, in words for the user. */
    static final class Refused extends Exception { Refused(String message) { super(message); } }

    volatile Anki anki;
    volatile Tools tools;
    volatile Study study;
    volatile Subs subs;
    /** What the page must show to use the downloads in the AndroidApp bridge. Other sites in the page can't read it here. */
    volatile String pass = "";

    private static final Map<String, String> PAGES = new HashMap<>(), MEDIA = new HashMap<>(), CARD = new HashMap<>();
    static {
        PAGES.put("index.html", "text/html; charset=utf-8");
        PAGES.put("style.css", "text/css; charset=utf-8");
        PAGES.put("app.js", "text/javascript; charset=utf-8");
        PAGES.put("words.js", "text/javascript; charset=utf-8");
        PAGES.put("kuromoji/kuromoji.js", "text/javascript; charset=utf-8");
        for (String part : "base cc check tid tid_map tid_pos unk unk_char unk_compat unk_invoke unk_map unk_pos".split(" "))
            PAGES.put("kuromoji/" + part + ".dat.gz", "application/octet-stream");
        PAGES.put("updates.js", "text/javascript; charset=utf-8"); // made by build.py
        String[] types = {
            "mp3", "audio/mpeg", "m4a", "audio/mp4", "aac", "audio/aac", "wav", "audio/wav",
            "ogg", "audio/ogg", "oga", "audio/ogg", "opus", "audio/ogg", "flac", "audio/flac",
            "mp4", "video/mp4", "m4v", "video/mp4", "mov", "video/quicktime",
            "webm", "video/webm", "mkv", "video/x-matroska",
            "jpg", "image/jpeg", "jpeg", "image/jpeg", "png", "image/png", "webp", "image/webp"};
        for (int i = 0; i < types.length; i += 2) MEDIA.put(types[i], types[i + 1]);
        // What Anki cards may use besides those.
        CARD.putAll(MEDIA);
        String[] more = {
            "gif", "image/gif", "svg", "image/svg+xml", "avif", "image/avif", "bmp", "image/bmp", "ico", "image/x-icon",
            "3gp", "audio/3gpp", "spx", "audio/ogg", "css", "text/css", "js", "text/javascript", "json", "application/json",
            "ttf", "font/ttf", "otf", "font/otf", "woff", "font/woff", "woff2", "font/woff2"};
        for (int i = 0; i < more.length; i += 2) CARD.put(more[i], more[i + 1]);
    }
    private static final int BLOCK = 256 * 1024, MAX_JSON = 20 * 1024 * 1024;
    private static final long SPARE = 50L * 1024 * 1024;

    private final File root;
    private final Pages pages;
    private final String key;
    /**
     * Where cards find AnkiDroid's pictures. A card runs in a frame of its own that gets no cookies, so the address
     * itself is the key, and it opens nothing else.
     */
    private final String cardFiles = "/anki/" + UUID.randomUUID() + "/";
    private final ServerSocket socket;
    private final Object lock = new Object();

    LocalServer(int port, File root, Pages pages, String key) throws IOException {
        this.root = root;
        this.pages = pages;
        this.key = key;
        socket = new ServerSocket();
        socket.setReuseAddress(true);
        socket.bind(new InetSocketAddress(InetAddress.getByAddress(new byte[] {127, 0, 0, 1}), port));
        Thread t = new Thread(this::listen, "server");
        t.setDaemon(true);
        t.start();
    }

    private void listen() {
        while (true) {
            try {
                Socket s = socket.accept();
                Thread t = new Thread(() -> serve(s), "request");
                t.setDaemon(true);
                t.start();
            } catch (IOException e) {
                if (socket.isClosed()) return;
            }
        }
    }

    private static final class Problem extends Exception {
        final int status;
        Problem(int status, String message) { super(message); this.status = status; }
    }

    private static final class Request {
        String method, path, query = "";
        final Map<String, String> headers = new HashMap<>();
        InputStream in;
        OutputStream out;
        long unread;
        boolean answered;

        int take(byte[] block) throws IOException {
            if (unread == 0) return -1;
            int n = in.read(block, 0, (int) Math.min(block.length, unread));
            if (n < 0) throw new EOFException();
            unread -= n;
            return n;
        }
    }

    private void serve(Socket s) {
        try (Socket closing = s) {
            s.setSoTimeout(60000);
            Request q = new Request();
            q.in = new BufferedInputStream(s.getInputStream(), 64 * 1024);
            q.out = s.getOutputStream();
            if (!readHead(q)) return;
            try {
                check(q);
                switch (q.method) {
                    case "GET": get(q); break;
                    case "PUT": put(q); break;
                    case "DELETE": delete(q); break;
                    default: throw new Problem(405, "Not allowed.");
                }
            } catch (Problem e) {
                fail(q, e.status, e.getMessage());
            } catch (JSONException e) {
                fail(q, 400, "That set isn't in the right format.");
            } catch (IOException e) {
                fail(q, 500, "The file couldn't be saved.");
            }
            s.shutdownOutput();
        } catch (IOException e) {
            // The page stopped listening.
        }
    }

    private static boolean readHead(Request q) throws IOException {
        ByteArrayOutputStream head = new ByteArrayOutputStream();
        int end = 0;
        while (end < 4) {
            int c = q.in.read();
            if (c < 0 || head.size() > 64 * 1024) return false;
            head.write(c);
            end = c == (end % 2 == 0 ? '\r' : '\n') ? end + 1 : c == '\r' ? 1 : 0;
        }
        String[] rows = new String(head.toByteArray(), StandardCharsets.ISO_8859_1).split("\r\n");
        String[] first = rows[0].split(" ");
        if (first.length != 3) return false;
        q.method = first[0];
        int mark = first[1].indexOf('?');
        q.path = mark < 0 ? first[1] : first[1].substring(0, mark);
        if (mark >= 0) q.query = first[1].substring(mark + 1);
        for (int i = 1; i < rows.length; i++) {
            int colon = rows[i].indexOf(':');
            if (colon > 0) q.headers.put(rows[i].substring(0, colon).toLowerCase(Locale.ROOT), rows[i].substring(colon + 1).trim());
        }
        String length = q.headers.get("content-length");
        if (length != null && length.matches("\\d{1,18}")) q.unread = Long.parseLong(length);
        return true;
    }

    private void check(Request q) throws Problem {
        String host = "127.0.0.1:" + socket.getLocalPort(), origin = q.headers.get("origin");
        boolean ok = host.equals(q.headers.get("host")) && (origin == null || origin.equals("http://" + host));
        if (host.equals(q.headers.get("host")) && q.method.equals("GET") && q.path.startsWith(cardFiles)) return;
        String cookies = q.headers.get("cookie");
        if (!ok || cookies == null || !Arrays.asList(cookies.split(";\\s*")).contains("key=" + key)) throw new Problem(403, "Not allowed.");
    }

    private static void fail(Request q, int status, String message) throws IOException {
        if (q.answered) return;
        // Take in the rest of a refused upload, or the page never sees the reason.
        byte[] block = new byte[BLOCK];
        while (q.take(block) >= 0) { }
        JSONObject x = new JSONObject();
        try { x.put("error", message); } catch (JSONException e) { throw new IOException(e); }
        reply(q, status, x);
    }

    private static void reply(Request q, int status, JSONObject body) throws IOException {
        reply(q, status, body.toString().getBytes(StandardCharsets.UTF_8), "application/json; charset=utf-8");
    }

    private static void reply(Request q, int status, byte[] body, String type) throws IOException {
        head(q, status, type, body.length, "Cache-Control: no-store\r\n");
        q.out.write(body);
        q.out.flush();
    }

    private static void head(Request q, int status, String type, long length, String more) throws IOException {
        q.answered = true;
        q.out.write(("HTTP/1.1 " + status + " " + (status < 400 ? "OK" : "Error") + "\r\nContent-Type: " + type
            + "\r\nContent-Length: " + length + "\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n" + more + "\r\n")
            .getBytes(StandardCharsets.ISO_8859_1));
    }

    private static String[] parts(Request q) throws Problem {
        String[] parts = q.path.substring(1).split("/", -1);
        try {
            for (int i = 0; i < parts.length; i++) parts[i] = URLDecoder.decode(parts[i].replace("+", "%2B"), "UTF-8");
        } catch (IOException | IllegalArgumentException e) {
            throw new Problem(400, "Bad address.");
        }
        return parts;
    }

    private static String quote(String name) throws IOException {
        return URLEncoder.encode(name, "UTF-8").replace("+", "%20");
    }

    private static String checkId(String id) throws Problem {
        if (!id.matches("[A-Za-z0-9_-]{1,64}")) throw new Problem(400, "Bad set id.");
        return id;
    }

    private static String extension(String name) {
        return name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
    }

    private static String safeName(String name) throws Problem {
        if (name.isEmpty() || name.startsWith(".") || !name.equals(name.trim())
                || name.getBytes(StandardCharsets.UTF_8).length > 255
                || Pattern.compile("[\\x00-\\x1f<>:\"/\\\\|?*]").matcher(name).find())
            throw new Problem(400, "That file name can't be used. Rename the file and try again.");
        return mediaName(name);
    }

    private static String mediaName(String name) throws Problem {
        if (!name.contains(".") || !MEDIA.containsKey(extension(name))) throw new Problem(400, "That isn't an audio, video or picture type the app can save.");
        return name;
    }

    private void get(Request q) throws IOException, Problem, JSONException {
        String page = q.path.equals("/") ? "index.html" : q.path.substring(1);
        if (PAGES.containsKey(page)) {
            try (InputStream in = pages.open(page)) { reply(q, 200, readAll(in), PAGES.get(page)); }
            return;
        }
        if (q.path.equals("/api/sets")) {
            JSONObject all;
            synchronized (lock) { all = everything(); }
            reply(q, 200, all);
            return;
        }
        String[] p = parts(q);
        if (p.length == 3 && p[0].equals("api") && p[1].equals("youtube")) {
            reply(q, 200, youtubeTracks(checkId(p[2])));
            return;
        }
        if (q.path.equals("/api/anki/decks") || q.path.equals("/api/anki/vocab")) {
            Anki a = anki();
            try { reply(q, 200, q.path.endsWith("decks") ? new JSONObject().put("decks", a.decks()) : new JSONObject().put("words", a.vocab())); }
            catch (Refused e) { throw new Problem(502, e.getMessage()); }
            return;
        }
        if (q.path.equals("/api/stats") || q.path.equals("/api/anki/known")) {
            try { reply(q, 200, q.path.endsWith("stats") ? study.stats() : anki().known()); }
            catch (Refused e) { throw new Problem(502, e.getMessage()); }
            return;
        }
        if (q.path.equals("/api/anki/next") || q.path.equals("/api/anki/media")) {
            try {
                if (q.path.endsWith("media")) { reply(q, 200, anki().media(false)); return; }
                if (!q.query.matches("deck=\\d{1,18}")) throw new Problem(400, "Bad deck.");
                reply(q, 200, anki().next(q.query.substring(5)).put("files", cardFiles));
            } catch (Refused e) { throw new Problem(502, e.getMessage()); }
            return;
        }
        if (q.path.startsWith(cardFiles) && p.length == 3) {
            if (p[2].isEmpty() || p[2].startsWith(".") || p[2].contains("/") || p[2].contains("\\") || !CARD.containsKey(extension(p[2]))) throw new Problem(404, "Not found.");
            try (FileInputStream f = anki().file(p[2])) { sendMedia(q, p[2], f, "Access-Control-Allow-Origin: *\r\n"); }
            catch (java.io.FileNotFoundException e) { throw new Problem(404, "Not found."); }
            return;
        }
        if (q.path.equals("/api/pass")) {
            reply(q, 200, new JSONObject().put("pass", pass));
            return;
        }
        if (q.path.equals("/api/keys")) {
            reply(q, 200, subs.keys());
            return;
        }
        if (q.path.equals("/api/ytdlp")) {
            try { reply(q, 200, tools().versions()); }
            catch (Refused e) { throw new Problem(502, e.getMessage()); }
            return;
        }
        if (q.path.equals("/api/captions")) {
            String url = q.query.startsWith("url=") ? URLDecoder.decode(q.query.substring(4), "UTF-8") : "";
            if (!url.startsWith("https://www.youtube.com/api/timedtext?")) throw new Problem(400, "Bad address.");
            reply(q, 200, askYoutube(url, null), "application/json; charset=utf-8");
            return;
        }
        // Downloaded videos and clips, made by Downloader.
        if (p.length == 3 && p[0].equals("videos") && p[1].matches("[\\w-]{11}")) {
            File file = new File(new File(new File(root.getParentFile(), "videos"), p[1]), p[2]);
            if (p[2].equals("video.mp4")) { sendMedia(q, file); return; }
            if (p[2].matches("(ja|en)\\.(vtt|json3)|ai\\.json") && file.isFile()) {
                reply(q, 200, readText(file).getBytes(StandardCharsets.UTF_8), p[2].endsWith("vtt") ? "text/vtt; charset=utf-8" : "application/json; charset=utf-8");
                return;
            }
        }
        if (p.length == 2 && p[0].equals("clips") && p[1].matches("[\\w-]{11}_\\d+-\\d+\\.(mp4|m4a)")) {
            sendMedia(q, new File(new File(root.getParentFile(), "clips"), p[1]));
            return;
        }
        if (p.length != 4 || !p[0].equals("media") || !(p[2].equals("episode") || p[2].equals("clips"))) throw new Problem(404, "Not found.");
        sendMedia(q, new File(new File(new File(root, checkId(p[1])), p[2]), safeName(p[3])));
    }

    private Anki anki() throws Problem {
        Anki a = anki;
        if (a == null) throw new Problem(502, "Open the app again, then try once more.");
        return a;
    }

    private Tools tools() throws Problem {
        Tools t = tools;
        if (t == null) throw new Problem(502, "Open the app again, then try once more.");
        return t;
    }

    private static byte[] askYoutube(String url, String data) throws Problem {
        int code;
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(15000);
            c.setReadTimeout(15000);
            c.setRequestProperty("User-Agent", "com.google.android.youtube/20.10.38 (Linux; U; Android 14)");
            if (data != null) {
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json");
                try (OutputStream out = c.getOutputStream()) { out.write(data.getBytes(StandardCharsets.UTF_8)); }
            }
            code = c.getResponseCode();
            if (code == 200) try (InputStream in = c.getInputStream()) { return readAll(in); }
        } catch (IOException e) {
            throw new Problem(502, "YouTube couldn't be reached. Check the internet connection.");
        }
        throw new Problem(502, code == 429 ? "YouTube is refusing requests for now. Try again later." : "YouTube answered with error " + code + ".");
    }

    /** Title and length of a video, and its subtitles: language, whether YouTube generated them, and where to get them. */
    private static JSONObject youtubeTracks(String video) throws Problem, JSONException {
        // What YouTube's own Android app sends. Newer versions may be needed one day.
        JSONObject app = new JSONObject().put("clientName", "ANDROID").put("clientVersion", "20.10.38").put("hl", "en");
        JSONObject question = new JSONObject().put("context", new JSONObject().put("client", app)).put("videoId", video);
        JSONObject x = new JSONObject(new String(askYoutube("https://www.youtube.com/youtubei/v1/player", question.toString()), StandardCharsets.UTF_8));
        JSONObject state = x.optJSONObject("playabilityStatus");
        if (state == null || !state.optString("status").equals("OK"))
            throw new Problem(502, "YouTube says: " + (state == null ? "this video can't be played" : state.optString("reason", "this video can't be played")) + ".");
        JSONArray tracks = new JSONArray(), found = null;
        JSONObject captions = x.optJSONObject("captions");
        if (captions != null) captions = captions.optJSONObject("playerCaptionsTracklistRenderer");
        if (captions != null) found = captions.optJSONArray("captionTracks");
        for (int i = 0; found != null && i < found.length(); i++) {
            JSONObject t = found.getJSONObject(i);
            tracks.put(new JSONObject().put("lang", t.getString("languageCode")).put("auto", t.optString("kind").equals("asr")).put("url", t.getString("baseUrl")));
        }
        JSONObject about = x.optJSONObject("videoDetails");
        if (about == null) about = new JSONObject();
        return new JSONObject().put("title", about.optString("title")).put("length", about.optInt("lengthSeconds")).put("tracks", tracks);
    }

    /** The first and last byte asked for, then 1 if the request named a range. */
    private static long[] range(Request q, long size) throws Problem {
        String range = q.headers.get("range");
        Matcher m = Pattern.compile("bytes=(\\d{0,18})-(\\d{0,18})").matcher(range == null ? "" : range);
        if (!m.matches() || m.group(1).length() + m.group(2).length() == 0) return new long[] {0, size - 1, 0};
        long first, last = size - 1;
        if (m.group(1).isEmpty()) first = Math.max(0, size - Long.parseLong(m.group(2)));
        else {
            first = Long.parseLong(m.group(1));
            if (!m.group(2).isEmpty()) last = Math.min(Long.parseLong(m.group(2)), last);
        }
        if (first > last) throw new Problem(416, "Nothing there.");
        return new long[] {first, last, 1};
    }

    private static void mediaHead(Request q, String name, long[] part, long size, String more) throws IOException {
        boolean some = part[2] == 1;
        head(q, some ? 206 : 200, CARD.get(extension(name)), part[1] - part[0] + 1, "Accept-Ranges: bytes\r\nCache-Control: no-cache\r\n" + more
            + (some ? "Content-Range: bytes " + part[0] + "-" + part[1] + "/" + size + "\r\n" : ""));
    }

    private void sendMedia(Request q, File file) throws IOException, Problem {
        if (!file.isFile()) throw new Problem(404, "Not found.");
        try (FileInputStream f = new FileInputStream(file)) { sendMedia(q, file.getName(), f, ""); }
    }

    private static void sendMedia(Request q, String name, FileInputStream f, String more) throws IOException, Problem {
        long size = f.getChannel().size();
        long[] part = range(q, size);
        mediaHead(q, name, part, size, more);
        f.getChannel().position(part[0]);
        byte[] block = new byte[BLOCK];
        for (long left = part[1] - part[0] + 1; left > 0; ) {
            int n = f.read(block, 0, (int) Math.min(block.length, left));
            if (n < 0) break;
            q.out.write(block, 0, n);
            left -= n;
        }
        q.out.flush();
    }

    private JSONObject audio(String id) throws IOException, JSONException {
        File folder = new File(root, id);
        JSONObject info;
        try { info = new JSONObject(readText(new File(folder, "audio.json"))); }
        catch (IOException | JSONException e) { return null; }
        String base = "media/" + id + "/";
        if (info.optString("kind").equals("ep")) {
            String name = info.optString("file");
            if (!new File(new File(folder, "episode"), name).isFile()) return null;
            return new JSONObject().put("kind", "ep").put("name", name).put("video", info.optBoolean("video"))
                .put("url", base + "episode/" + quote(name));
        }
        JSONObject clips = new JSONObject();
        for (File f : list(new File(folder, "clips")))
            if (MEDIA.containsKey(extension(f.getName()))) clips.put(f.getName(), base + "clips/" + quote(f.getName()));
        return clips.length() == 0 ? null : new JSONObject().put("kind", "clips").put("clips", clips);
    }

    private JSONObject everything() throws IOException, JSONException {
        JSONArray sets = new JSONArray(), unreadable = new JSONArray();
        JSONObject audio = new JSONObject();
        for (File folder : list(root)) {
            String id = folder.getName();
            if (!folder.isDirectory() || !id.matches("[A-Za-z0-9_-]{1,64}")) continue;
            JSONObject found = audio(id);
            if (found != null) audio.put(id, found);
            File set = new File(folder, "set.json");
            if (!set.exists()) continue;
            try { sets.put(checkSet(readText(set), id)); }
            catch (IOException | JSONException | Problem e) { unreadable.put(id); }
        }
        return new JSONObject().put("app", "shadowing").put("sets", sets).put("audio", audio).put("unreadable", unreadable);
    }

    private static JSONObject checkSet(String text, String id) throws JSONException, Problem {
        JSONObject set = new JSONObject(text);
        JSONArray lines = set.getJSONArray("lines");
        boolean ok = id.equals(set.get("id")) && set.get("name") instanceof String && lines.length() > 0;
        for (int i = 0; ok && i < lines.length(); i++) {
            JSONObject l = lines.getJSONObject(i);
            ok = l.get("ja") instanceof String && l.get("n") instanceof Number && l.get("s") instanceof Number && l.get("e") instanceof Number;
        }
        if (!ok) throw new Problem(400, "That set isn't in the right format.");
        return set;
    }

    private void put(Request q) throws IOException, Problem, JSONException {
        if (q.path.equals("/api/ytdlp")) {
            try { reply(q, 200, tools().update()); }
            catch (Refused e) { throw new Problem(502, e.getMessage()); }
            return;
        }
        if (q.path.equals("/api/anki/answer") || q.path.equals("/api/anki/media")) {
            try { reply(q, 200, q.path.endsWith("media") ? anki().media(true) : anki().answer(new JSONObject(body(q)))); }
            catch (Refused e) { throw new Problem(502, e.getMessage()); }
            return;
        }
        if (q.path.equals("/api/keys") || q.path.startsWith("/api/subs/")) {
            try {
                if (q.path.endsWith("keys")) subs.setKeys(new JSONObject(body(q)));
                else subs.make(q.path.substring(10), body(q));
            } catch (Refused e) { throw new Problem(502, e.getMessage()); }
            reply(q, 200, subs.keys());
            return;
        }
        if (q.path.equals("/api/stats/watch")) {
            try { study.watched(new JSONObject(body(q))); }
            catch (Refused e) { throw new Problem(502, e.getMessage()); }
            reply(q, 200, new JSONObject());
            return;
        }
        if (q.path.equals("/api/anki/add")) {
            try { reply(q, 200, anki().add(new JSONObject(body(q)))); }
            catch (Refused e) { throw new Problem(502, e.getMessage()); }
            return;
        }
        if (q.path.equals("/api/anki/sync")) {
            try { anki().sync(); }
            catch (Refused e) { throw new Problem(502, e.getMessage()); }
            reply(q, 200, new JSONObject());
            return;
        }
        String[] p = parts(q);
        if (p.length < 3 || !p[0].equals("api") || !p[1].equals("sets")) throw new Problem(404, "Not found.");
        String id = checkId(p[2]);
        File folder = new File(root, id);
        if (q.unread == 0) throw new Problem(400, "The file is empty.");
        if (p.length == 3) {
            JSONObject set = checkSet(body(q), id);
            synchronized (lock) { writeJson(new File(folder, "set.json"), set); }
        } else if (p.length == 5 && p[3].equals("clips")) {
            String name = safeName(p[4]);
            File clips = new File(folder, "clips"), temp = receive(q, clips);
            synchronized (lock) {
                move(temp, new File(clips, name));
                writeJson(new File(folder, "audio.json"), new JSONObject().put("kind", "clips"));
            }
        } else if (p.length == 5 && p[3].equals("episode")) {
            // Stored under a short name: long Japanese titles don't fit in an Android file name.
            String name = System.currentTimeMillis() + "." + extension(mediaName(p[4]));
            File episodes = new File(folder, "episode"), temp = receive(q, episodes);
            synchronized (lock) {
                move(temp, new File(episodes, name));
                writeJson(new File(folder, "audio.json"), new JSONObject().put("kind", "ep").put("file", name).put("video", q.query.equals("video=1")));
                for (File old : list(episodes)) if (!old.getName().equals(name) && !old.getName().endsWith(".part")) old.delete();
            }
        } else throw new Problem(404, "Not found.");
        JSONObject audio;
        synchronized (lock) { audio = audio(id); }
        reply(q, 200, new JSONObject().put("audio", audio == null ? JSONObject.NULL : audio));
    }

    private static String body(Request q) throws IOException, Problem {
        if (q.unread > MAX_JSON) throw new Problem(413, "That set is too big.");
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        byte[] block = new byte[BLOCK];
        for (int n; (n = q.take(block)) >= 0; ) body.write(block, 0, n);
        return body.toString("UTF-8");
    }

    /** Saves the upload under a temporary name, so a half upload never counts. */
    private static File receive(Request q, File folder) throws IOException, Problem {
        folder.mkdirs();
        if (folder.getUsableSpace() < q.unread + SPARE) throw new Problem(507, "There isn't enough free space on this phone.");
        File temp = File.createTempFile("upload-", ".part", folder);
        boolean done = false;
        try (OutputStream out = new FileOutputStream(temp)) {
            byte[] block = new byte[BLOCK];
            for (int n; (n = q.take(block)) >= 0; ) out.write(block, 0, n);
            done = true;
        } finally {
            if (!done) temp.delete();
        }
        return temp;
    }

    private void delete(Request q) throws IOException, Problem {
        String[] p = parts(q);
        if (p.length != 3 || !p[0].equals("api") || !p[1].equals("sets")) throw new Problem(404, "Not found.");
        // Unlike on the PC there is no .trash: nobody could open it, and episodes fill up a phone.
        synchronized (lock) { deleteAll(new File(root, checkId(p[2]))); }
        reply(q, 200, new JSONObject());
    }

    /** Clears uploads that were cut off when the app was closed. */
    void tidy() {
        synchronized (lock) {
            for (File set : list(root)) for (File kind : list(set)) for (File f : list(kind)) if (f.getName().endsWith(".part")) f.delete();
        }
    }

    static void deleteAll(File f) throws IOException {
        for (File x : list(f)) deleteAll(x);
        if (f.exists() && !f.delete()) throw new IOException("in use");
    }

    static File[] list(File folder) {
        File[] found = folder.listFiles();
        if (found == null) return new File[0];
        Arrays.sort(found);
        return found;
    }

    private static void move(File from, File to) throws IOException {
        try {
            Files.move(from.toPath(), to.toPath(), StandardCopyOption.REPLACE_EXISTING);
        } catch (IOException e) {
            from.delete();
            throw e;
        }
    }

    private static void writeJson(File file, JSONObject data) throws IOException {
        file.getParentFile().mkdirs();
        File temp = new File(file.getPath() + ".part");
        try (OutputStream out = new FileOutputStream(temp)) { out.write(data.toString().getBytes(StandardCharsets.UTF_8)); }
        move(temp, file);
    }

    private static String readText(File file) throws IOException {
        try (InputStream in = new FileInputStream(file)) { return new String(readAll(in), StandardCharsets.UTF_8); }
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream all = new ByteArrayOutputStream();
        byte[] block = new byte[64 * 1024];
        for (int n; (n = in.read(block)) >= 0; ) all.write(block, 0, n);
        return all.toByteArray();
    }
}
