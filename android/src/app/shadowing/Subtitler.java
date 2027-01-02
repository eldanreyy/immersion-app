package app.shadowing;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKeys;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.GeneralSecurityException;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Makes subtitles for downloaded videos: the Japanese with Groq's Whisper, the English with DeepL.
 * The result is ai.json beside the video: {lines: [{s, e, x, en}], words: [[seconds, text], …]}.
 * While a video is worked on, its folder has a folder "subs" with what is done so far, so that nothing is paid for twice:
 * "go" says what is missing ("ja" or "en") and makes the work go on after the app was closed.
 */
final class Subtitler implements LocalServer.Subs {
    private static final String GROQ = "https://api.groq.com/openai/v1/audio/transcriptions", DEEPL = "https://api-free.deepl.com/v2/translate";
    /** Groq takes files up to 25 MB, and on its free plan half an hour of sound per hour. Longer sound goes in parts, so a limit only costs the rest. */
    private static final long BIGGEST = 24L * 1024 * 1024;
    private static final double LONGEST = 25 * 60, PART = 10 * 60;
    private static final int BATCH = 40; // lines for DeepL at once

    /** Something that gets better by itself, such as a limit. */
    private static final class Later extends Exception {
        final long seconds;
        Later(String message, long seconds) { super(message); this.seconds = seconds; }
    }

    private static final class Job {
        final String id;
        volatile String stage = "Waiting for another video…", problem = "";
        volatile String what = "ja"; // or "en", once only that is left
        volatile double percent = -1; // -1 when unknown
        volatile long at; // when to go on
        int failed;
        Job(String id) { this.id = id; }
    }

    private final Context app;
    private final Downloader tools;
    private final File videos;
    private final Map<String, Job> jobs = new LinkedHashMap<>(); // also the lock for these two
    private Job running;
    private SharedPreferences prefs;

    Subtitler(Context app, Downloader tools) {
        this.app = app;
        this.tools = tools;
        videos = new File(app.getFilesDir(), "videos");
        for (File f : LocalServer.list(videos)) if (new File(f, "subs/go").isFile()) jobs.put(f.getName(), new Job(f.getName()));
        Thread t = new Thread(this::work, "subtitles");
        t.setDaemon(true);
        t.start();
    }

    /* ---- the keys ---- */

    private synchronized SharedPreferences open() throws GeneralSecurityException, IOException {
        if (prefs == null) prefs = EncryptedSharedPreferences.create("keys", MasterKeys.getOrCreate(MasterKeys.AES256_GCM_SPEC), app,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV, EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM);
        return prefs;
    }

    private String key(String name) {
        try { return open().getString(name, ""); }
        catch (GeneralSecurityException | IOException | RuntimeException e) { return ""; } // unreadable, so it has to be typed again
    }

    /** Only whether there is a key. The keys themselves never go back to the page. */
    @Override
    public JSONObject keys() throws JSONException {
        return new JSONObject().put("groq", !key("groq").isEmpty()).put("deepl", !key("deepl").isEmpty());
    }

    /** Saves the keys it is given. An empty one deletes that key. */
    @Override
    public void setKeys(JSONObject keys) throws LocalServer.Refused {
        for (String name : new String[] {"groq", "deepl"}) {
            if (!keys.has(name)) continue;
            String key = keys.optString(name).trim();
            if (!key.matches("[\\x21-\\x7e]{0,300}")) throw new LocalServer.Refused("That doesn't look like an API key.");
            try { save(name, key); }
            catch (GeneralSecurityException | IOException | RuntimeException e) {
                // Android lost the key that locks the file, so what is in it can't be read any more.
                try {
                    synchronized (this) { prefs = null; app.deleteSharedPreferences("keys"); }
                    save(name, key);
                } catch (GeneralSecurityException | IOException | RuntimeException again) {
                    throw new LocalServer.Refused("This phone couldn't store the key safely, so it wasn't saved.");
                }
            }
        }
        // A key that was refused is why some of them stopped.
        synchronized (jobs) { jobs.values().removeIf(j -> !j.problem.isEmpty()); }
    }

    private void save(String name, String key) throws GeneralSecurityException, IOException {
        if (!open().edit().putString(name, key).commit()) throw new IOException("not written");
    }

    /* ---- what is being made ---- */

    /** Starts making the Japanese ("ja", the English follows) or only the English ("en"). Returns right away. */
    @Override
    public void make(String id, String what) throws LocalServer.Refused {
        File folder = new File(videos, id);
        if (!id.matches("[\\w-]{11}") || !new File(folder, "video.mp4").isFile()) throw new LocalServer.Refused("Download the video first.");
        boolean english = what.equals("en");
        if (key(english ? "deepl" : "groq").isEmpty()) throw new LocalServer.Refused("Add a " + (english ? "DeepL" : "Groq") + " API key in Settings first.");
        synchronized (jobs) {
            if (running != null && running.id.equals(id)) throw new LocalServer.Refused("The subtitles are still being made.");
            try { write(new File(folder, "subs/go"), english ? "en" : "ja"); }
            catch (IOException e) { throw new LocalServer.Refused("There isn't enough free space on this phone."); }
            jobs.put(id, new Job(id));
            jobs.notifyAll();
        }
    }

    /** After a download: makes what YouTube didn't have, if there is a key for it. */
    void downloaded(String id, boolean ja, boolean en) {
        if (ja && en || key(ja ? "deepl" : "groq").isEmpty()) return;
        try { make(id, ja ? "en" : "ja"); } catch (LocalServer.Refused e) { /* Watch has the button */ }
    }

    /** Adds to a video's info what the page needs: when ai.json was made, and the work that is going on. */
    JSONObject describe(JSONObject video) throws JSONException {
        String id = video.getString("id");
        video.put("ai", new File(videos, id + "/ai.json").lastModified()); // 0 without one
        Job j;
        synchronized (jobs) { j = jobs.get(id); }
        if (j != null) video.put("subs", new JSONObject().put("stage", j.stage).put("percent", j.percent).put("problem", j.problem).put("what", j.what).put("waiting", j.at > System.currentTimeMillis()));
        return video;
    }

    /** The video is being deleted. Work on it ends with the next file it can't write. */
    void forget(String id) {
        synchronized (jobs) { jobs.remove(id); }
    }

    private void work() {
        while (true) {
            Job j = null;
            synchronized (jobs) {
                while (j == null) {
                    long now = System.currentTimeMillis(), next = Long.MAX_VALUE;
                    for (Job o : jobs.values()) {
                        if (!o.problem.isEmpty()) continue;
                        if (o.at <= now) { j = o; break; }
                        next = Math.min(next, o.at - now);
                    }
                    if (j == null) try { jobs.wait(next == Long.MAX_VALUE ? 0 : next); } catch (InterruptedException e) { return; }
                }
                running = j;
            }
            File folder = new File(videos, j.id);
            String problem = "";
            Later later = null;
            try { run(j, folder); }
            catch (Later e) { later = e; }
            catch (LocalServer.Refused e) { problem = e.getMessage(); }
            catch (IOException | JSONException | RuntimeException e) { problem = "The subtitles couldn't be made. (" + Downloader.reason(e) + ")"; }
            synchronized (jobs) {
                running = null;
                j.percent = -1;
                if (jobs.get(j.id) != j) continue; // deleted meanwhile
                if (later != null) {
                    j.at = System.currentTimeMillis() + later.seconds * 1000;
                    j.stage = later.getMessage() + " Trying again at " + new SimpleDateFormat("HH:mm", Locale.ROOT).format(new Date(j.at)) + ".";
                } else if (!problem.isEmpty()) {
                    j.problem = problem;
                    new File(folder, "subs/go").delete(); // what is done so far stays for the next try
                } else jobs.remove(j.id);
            }
        }
    }

    private void run(Job j, File folder) throws LocalServer.Refused, Later, IOException, JSONException {
        File subs = new File(folder, "subs"), go = new File(subs, "go");
        j.what = text(go);
        if (j.what.equals("ja")) {
            transcribe(j, folder, subs);
            LocalServer.deleteAll(subs); // or the next Regenerate would only join these again
            write(go, j.what = "en");
        }
        if (!key("deepl").isEmpty()) translate(j, folder, subs);
        LocalServer.deleteAll(subs);
    }

    /* ---- Japanese ---- */

    private void transcribe(Job j, File folder, File subs) throws LocalServer.Refused, Later, IOException, JSONException {
        File video = new File(folder, "video.mp4"), plan = new File(subs, "plan.json"), sound = new File(subs, "sound.ogg");
        if (!plan.isFile()) {
            j.stage = "Getting the sound out of the video…";
            tools.start();
            String said = opus("-i", video.getPath(), "-af", "silencedetect=noise=-30dB:d=0.3", sound.getPath());
            Matcher m = Pattern.compile("Duration: (\\d+):(\\d+):([\\d.]+)").matcher(said);
            if (!m.find()) throw new LocalServer.Refused("The sound of this video couldn't be read.");
            double length = Integer.parseInt(m.group(1)) * 3600 + Integer.parseInt(m.group(2)) * 60 + Double.parseDouble(m.group(3));
            List<Double> quiet = new ArrayList<>();
            m = Pattern.compile("silence_end: ([\\d.]+) \\| silence_duration: ([\\d.]+)").matcher(said);
            while (m.find()) quiet.add(Double.parseDouble(m.group(1)) - Double.parseDouble(m.group(2)) / 2);
            write(plan, new JSONArray(sound.length() <= BIGGEST && length <= LONGEST ? Arrays.asList(0.0, length) : cuts(length, quiet)).toString());
        }
        JSONArray cuts = new JSONArray(text(plan)), lines = new JSONArray(), words = new JSONArray();
        int parts = cuts.length() - 1;
        double last = 0;
        for (int i = 0; i < parts; i++) {
            double from = cuts.getDouble(i);
            File done = new File(subs, i + ".json");
            if (!done.isFile()) {
                j.stage = parts == 1 ? "Writing down the Japanese…" : "Writing down the Japanese, part " + (i + 1) + " of " + parts;
                j.percent = parts == 1 ? -1 : 100.0 * i / parts;
                File part = sound;
                if (parts > 1) {
                    part = new File(subs, "part.ogg");
                    opus("-ss", String.format(Locale.ROOT, "%.3f", from), "-i", video.getPath(), "-t", String.format(Locale.ROOT, "%.3f", cuts.getDouble(i + 1) - from), part.getPath());
                }
                write(done, groq(j, part).toString());
            }
            JSONObject x = new JSONObject(text(done));
            JSONArray said = x.optJSONArray("segments"), heard = x.optJSONArray("words");
            for (int k = 0; said != null && k < said.length(); k++) {
                JSONObject g = said.getJSONObject(k);
                String line = g.optString("text").trim();
                // Whisper's own rule for silence and music, where it makes up sentences.
                if (line.isEmpty() || g.optDouble("no_speech_prob", 0) > .6 && g.optDouble("avg_logprob", 0) < -1) continue;
                lines.put(new JSONObject().put("s", at(from + g.getDouble("start"))).put("e", at(from + g.getDouble("end"))).put("x", line));
            }
            // Only for the highlight. words.js spreads the time of a line by its letters where these don't fit.
            for (int k = 0; heard != null && k < heard.length(); k++) {
                JSONObject w = heard.getJSONObject(k);
                double t = at(from + w.optDouble("start", -1e6));
                if (t < last) continue;
                last = t;
                words.put(new JSONArray().put(t).put(w.optString("word")));
            }
        }
        if (lines.length() == 0) throw new LocalServer.Refused("No speech was found in this video.");
        write(new File(folder, "ai.json"), new JSONObject().put("lines", lines).put("words", words).toString());
    }

    private static double at(double seconds) { return Math.round(seconds * 100) / 100.0; }

    /** Small enough for hours of speech: mono, 16 kHz, about 11 MB per hour. */
    private String opus(String... args) throws LocalServer.Refused {
        List<String> all = new ArrayList<>(Arrays.asList("-hide_banner", "-nostdin", "-nostats", "-y"));
        all.addAll(Arrays.asList(args).subList(0, args.length - 1));
        all.addAll(Arrays.asList("-vn", "-ac", "1", "-ar", "16000", "-c:a", "libopus", "-b:a", "24k", args[args.length - 1]));
        try { return tools.ffmpeg(all.toArray(new String[0])); }
        catch (LocalServer.Refused e) { throw new LocalServer.Refused("The sound couldn't be taken out of the video. " + e.getMessage()); }
    }

    /**
     * Where to cut long sound: every ten minutes, moved by up to two minutes to the nearest silence. From 0 to the end.
     * shortcut: without a silence there, such as under music, it cuts through whatever is said; overlap the parts if that shows.
     */
    static List<Double> cuts(double length, List<Double> quiet) {
        List<Double> all = new ArrayList<>(Arrays.asList(0.0));
        for (double from = 0; length - from > PART * 1.5; ) {
            double want = from + PART, best = want, near = 120;
            for (double q : quiet) if (Math.abs(q - want) < near) { best = q; near = Math.abs(q - want); }
            all.add(from = best);
        }
        all.add(length);
        return all;
    }

    private JSONObject groq(Job j, File sound) throws LocalServer.Refused, Later, IOException, JSONException {
        String key = key("groq"), edge = "----" + UUID.randomUUID();
        if (key.isEmpty()) throw new LocalServer.Refused("Add a Groq API key in Settings first.");
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        String[] fields = {"model", "whisper-large-v3", "language", "ja", "response_format", "verbose_json",
            "timestamp_granularities[]", "segment", "timestamp_granularities[]", "word"};
        for (int i = 0; i < fields.length; i += 2) body.write(utf8("--" + edge + "\r\nContent-Disposition: form-data; name=\"" + fields[i] + "\"\r\n\r\n" + fields[i + 1] + "\r\n"));
        body.write(utf8("--" + edge + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"sound.ogg\"\r\nContent-Type: audio/ogg\r\n\r\n"));
        body.write(Files.readAllBytes(sound.toPath()));
        body.write(utf8("\r\n--" + edge + "--\r\n"));
        return ask(j, "Groq", GROQ, "Bearer " + key, "multipart/form-data; boundary=" + edge, body.toByteArray());
    }

    /* ---- English ---- */

    /** Translates the lines that have no English yet: the ones Whisper wrote, or YouTube's own when it refused its English. */
    private void translate(Job j, File folder, File subs) throws LocalServer.Refused, Later, IOException, JSONException {
        File ai = new File(folder, "ai.json"), youtube = new File(folder, "ja.json3"), store = ai.isFile() ? ai : new File(subs, "lines.json");
        if (!store.isFile()) write(store, new JSONObject().put("lines", lines(new JSONObject(text(youtube)))).toString());
        JSONObject all = new JSONObject(text(store));
        JSONArray lines = all.getJSONArray("lines");
        List<JSONObject> left = new ArrayList<>();
        for (int i = 0; i < lines.length(); i++) if (!lines.getJSONObject(i).has("en")) left.add(lines.getJSONObject(i));
        int total = left.size();
        try {
            for (int i = 0; i < total; i += BATCH) {
                j.stage = "Translating into English";
                j.percent = 100.0 * i / total;
                List<JSONObject> batch = left.subList(i, Math.min(total, i + BATCH));
                JSONArray texts = new JSONArray();
                StringBuilder around = new StringBuilder();
                for (JSONObject l : batch) {
                    texts.put(l.getString("x").replace('\n', ' '));
                    around.append(l.getString("x")).append('\n');
                }
                // Each line is translated by itself, so the lines around it go along as context, which DeepL doesn't count.
                JSONObject question = new JSONObject().put("text", texts).put("source_lang", "JA").put("target_lang", "EN-US")
                    .put("split_sentences", "0").put("context", around.toString());
                String key = key("deepl");
                JSONArray got = ask(j, "DeepL", DEEPL, "DeepL-Auth-Key " + key, "application/json", utf8(question.toString())).getJSONArray("translations");
                if (got.length() != batch.size()) throw new LocalServer.Refused("DeepL's answer doesn't match the lines.");
                for (int k = 0; k < got.length(); k++) batch.get(k).put("en", got.getJSONObject(k).getString("text"));
            }
        } finally {
            if (total > 0) write(store, all.toString()); // also what was done before a limit, so it isn't translated again
        }
        if (store.equals(ai)) return;
        JSONArray events = new JSONArray();
        for (int i = 0; i < lines.length(); i++) {
            JSONObject l = lines.getJSONObject(i);
            events.put(new JSONObject().put("tStartMs", l.getLong("s")).put("dDurationMs", l.getLong("e") - l.getLong("s")).put("segs", new JSONArray().put(new JSONObject().put("utf8", l.getString("en")))));
        }
        write(new File(folder, "en.json3"), new JSONObject().put("events", events).toString());
        File info = new File(folder, "info.json");
        write(info, new JSONObject(text(info)).put("en", true).put("enAi", true).toString());
    }

    /** YouTube's subtitles as lines, here with times in milliseconds. A line ends where the next one starts, as auto-generated ones overlap. */
    private static JSONArray lines(JSONObject youtube) throws JSONException {
        JSONArray out = new JSONArray(), events = youtube.getJSONArray("events");
        JSONObject last = null;
        for (int i = 0; i < events.length(); i++) {
            JSONObject v = events.getJSONObject(i);
            JSONArray segs = v.optJSONArray("segs");
            StringBuilder x = new StringBuilder();
            for (int k = 0; segs != null && k < segs.length(); k++) x.append(segs.getJSONObject(k).optString("utf8"));
            String line = x.toString().trim();
            long s = v.optLong("tStartMs");
            if (line.isEmpty()) continue;
            if (last != null && last.getLong("e") > s && s > last.getLong("s")) last.put("e", s);
            out.put(last = new JSONObject().put("s", s).put("e", s + v.optLong("dDurationMs", 4000)).put("x", line));
        }
        return out;
    }

    /* ---- helpers ---- */

    /** Sends something to Groq or DeepL and reads the JSON answer. */
    private static JSONObject ask(Job j, String who, String url, String key, String type, byte[] body) throws LocalServer.Refused, Later, JSONException {
        int code;
        String said, after;
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(20000);
            c.setReadTimeout(300000);
            c.setDoOutput(true);
            c.setRequestProperty("Authorization", key);
            c.setRequestProperty("Content-Type", type);
            try (OutputStream out = c.getOutputStream()) { out.write(body); }
            code = c.getResponseCode();
            after = c.getHeaderField("Retry-After");
            try (InputStream in = code < 400 ? c.getInputStream() : c.getErrorStream()) {
                ByteArrayOutputStream all = new ByteArrayOutputStream();
                byte[] block = new byte[8192];
                for (int n; in != null && (n = in.read(block)) >= 0; ) all.write(block, 0, n);
                said = new String(all.toByteArray(), StandardCharsets.UTF_8);
            }
        } catch (IOException e) {
            throw new Later(who + " couldn't be reached. Check the internet connection.", pause(j));
        }
        if (code == 200) {
            j.failed = 0;
            return new JSONObject(said);
        }
        if (code == 429) {
            long wait = after != null && after.matches("\\d{1,6}(\\.\\d+)?") ? (long) Double.parseDouble(after) + 1 : Math.max(60, pause(j));
            throw new Later(who + "'s limit for now is reached.", wait);
        }
        if (code == 456) throw new Later("DeepL's monthly limit is used up.", 12 * 3600);
        if (code >= 500) throw new Later(who + " has problems right now (error " + code + ").", pause(j));
        if (code == 401 || code == 403) throw new LocalServer.Refused(who + " didn't accept the API key. Check it in Settings" + (who.equals("DeepL") ? "; it must be one for DeepL API Free." : "."));
        String why = "";
        try {
            JSONObject x = new JSONObject(said), error = x.optJSONObject("error");
            why = " " + (error == null ? x.optString("message") : error.optString("message"));
        } catch (JSONException e) { /* no explanation */ }
        throw new LocalServer.Refused(who + " answered with error " + code + "." + why);
    }

    /** Half a minute, and twice as long each time, up to half an hour. */
    private static long pause(Job j) { return 30L << Math.min(j.failed++, 6); }

    private static byte[] utf8(String text) { return text.getBytes(StandardCharsets.UTF_8); }

    private static String text(File file) throws IOException { return new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8); }

    /** Never leaves half a file. Makes the folder "subs", but not that of a video which was deleted. */
    private static void write(File file, String text) throws IOException {
        file.getParentFile().mkdir();
        File part = new File(file.getPath() + ".part");
        Files.write(part.toPath(), utf8(text));
        Files.move(part.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING);
    }
}
