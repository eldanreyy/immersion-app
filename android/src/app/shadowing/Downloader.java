package app.shadowing;

import android.content.Context;
import com.yausername.ffmpeg.FFmpeg;
import com.yausername.youtubedl_android.YoutubeDL;
import com.yausername.youtubedl_android.YoutubeDLException;
import com.yausername.youtubedl_android.YoutubeDLRequest;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Collections;
import java.util.Locale;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import kotlin.Unit;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Runs yt-dlp and ffmpeg, which the youtubedl-android library brings along as programs.
 * Each downloaded video is a folder in "videos", named after its YouTube id, with video.mp4, info.json and,
 * if YouTube has them, ja.json3 and en.json3 (ja.vtt and en.vtt in older downloads). While it downloads, the
 * folder's name ends in ".part". Subtitler adds what YouTube doesn't have.
 * Clips are in "clips", so they stay when their video is deleted. Beside each one is a .json with its title and times.
 * Everything here waits, so never call it on the screen's thread.
 */
final class Downloader implements LocalServer.Tools {
    private static final Pattern LINK = Pattern.compile("https?://(?:(?:www\\.|m\\.|music\\.)?youtube\\.com/(?:watch\\?(?:[^#]*&)?v=|shorts/|live/|embed/)|youtu\\.be/)([\\w-]{11})(?:[?&#/].*)?");
    private static final Pattern PERCENT = Pattern.compile("\\[download\\]\\s+(\\d+(?:\\.\\d+)?)%.*");
    static final Pattern CLIP = Pattern.compile("[\\w-]{11}_\\d+-\\d+\\.(?:mp4|m4a)");
    /** Kept before and after the times asked for, in seconds, so that no word is cut off. */
    private static final double PADDING = 0.25;
    private static final long SPARE = 500L * 1024 * 1024;

    /** The download that is running. */
    private static final class Job {
        final String id;
        volatile String title = "", stage = "Starting…";
        volatile double percent = -1; // -1 when unknown
        volatile boolean cancelled;
        int files;
        Job(String id) { this.id = id; }
    }

    private final Context app;
    private final File videos, clips;
    volatile Subtitler subtitler;
    private final Object jobs = new Object();
    private volatile Job job;
    private volatile String problem = ""; // why the last download failed
    private boolean cutting; // these two are guarded by jobs
    private String clipProblem = "";

    Downloader(Context app) {
        this.app = app;
        videos = new File(app.getFilesDir(), "videos");
        clips = new File(app.getFilesDir(), "clips");
        // Downloads and clips that were cut off when the app was closed.
        for (File f : LocalServer.list(clips)) if (f.getName().endsWith(".part")) f.delete();
        for (File f : LocalServer.list(videos)) if (f.getName().endsWith(".part")) discard(f);
        // The first start after an install unpacks about 110 MB, which takes a while.
        Thread t = new Thread(() -> {
            try { start(); } catch (LocalServer.Refused e) { /* start() runs again, and says why, when the page needs it */ }
        }, "downloader");
        t.setDaemon(true);
        t.start();
    }

    /** Does nothing once it has worked. A second caller waits for the first. */
    synchronized void start() throws LocalServer.Refused {
        try {
            YoutubeDL.getInstance().init(app);
            FFmpeg.getInstance().init(app);
        } catch (Exception e) { // Kotlin doesn't declare what FFmpeg throws
            throw new LocalServer.Refused("The downloader couldn't start. Check that the phone has 200 MB of free space, then try again. (" + reason(e) + ")");
        }
    }

    @Override
    public JSONObject versions() throws LocalServer.Refused, JSONException {
        start();
        return new JSONObject().put("ytdlp", ytdlpVersion()).put("ffmpeg", ffmpegVersion());
    }

    @Override
    public synchronized JSONObject update() throws LocalServer.Refused, JSONException {
        start();
        if (job != null) throw new LocalServer.Refused("A video is downloading. Update yt-dlp when it's done.");
        String before;
        try { before = ytdlpVersion(); } catch (LocalServer.Refused e) { before = ""; } // an update may repair it
        try {
            YoutubeDL.getInstance().updateYoutubeDL(app, YoutubeDL.UpdateChannel._STABLE);
        } catch (YoutubeDLException e) {
            throw new LocalServer.Refused("yt-dlp couldn't be updated. Check the internet connection, then try again. (" + reason(e) + ")");
        }
        String after;
        try { after = ytdlpVersion(); }
        catch (LocalServer.Refused e) {
            // A new yt-dlp may one day need a newer Python than the library has.
            restore();
            throw new LocalServer.Refused("The new yt-dlp doesn't run in this app, so the one that came with the app is back. (" + e.getMessage() + ")");
        }
        return new JSONObject().put("ytdlp", after).put("updated", !after.equals(before));
    }

    /** The address of the first YouTube video in a text, or "". */
    static String link(CharSequence text) {
        for (String word : String.valueOf(text).split("\\s+")) {
            Matcher m = LINK.matcher(word);
            if (m.matches()) return "https://www.youtube.com/watch?v=" + m.group(1);
        }
        return "";
    }

    /** Starts a download and returns right away: "" or why it can't start. */
    String download(String url) {
        Matcher m = LINK.matcher(url == null ? "" : url.trim());
        if (!m.matches()) return "That doesn't look like a YouTube video link.";
        Job j = new Job(m.group(1));
        synchronized (jobs) {
            if (job != null) return "Another video is still downloading.";
            if (new File(videos, j.id).exists()) return "That video is already downloaded.";
            if (app.getFilesDir().getUsableSpace() < SPARE) return "There isn't enough free space on this phone. Downloading needs 500 MB.";
            problem = "";
            job = j;
        }
        new Thread(() -> {
            String wrong = "";
            try { fetch(j); }
            catch (LocalServer.Refused e) { wrong = e.getMessage(); }
            catch (IOException | JSONException | RuntimeException e) { wrong = "The video couldn't be saved. (" + reason(e) + ")"; }
            if (j.cancelled) discard(new File(videos, j.id + ".part"));
            synchronized (jobs) {
                problem = j.cancelled ? "" : wrong;
                job = null;
            }
        }, "download").start();
        return "";
    }

    /**
     * Cuts a downloaded video from start to end, in seconds, with a little extra on both sides. Saves an MP4, or
     * only the sound as M4A. Returns right away: "" or why it can't start.
     */
    String clip(String id, double start, double end, boolean soundOnly) {
        if (id == null || !id.matches("[\\w-]{11}") || !new File(new File(videos, id), "video.mp4").isFile()) return "Download the video first.";
        if (!(start >= 0 && end > start && end < 1e6)) return "The end must be after the start.";
        synchronized (jobs) {
            if (cutting) return "Another clip is still being cut.";
            cutting = true;
            clipProblem = "";
        }
        new Thread(() -> {
            String wrong = "";
            try { cut(id, start, end, soundOnly); }
            catch (LocalServer.Refused e) { wrong = "The clip couldn't be cut. " + e.getMessage(); }
            catch (IOException | JSONException | RuntimeException e) { wrong = "The clip couldn't be saved. (" + reason(e) + ")"; }
            synchronized (jobs) {
                clipProblem = wrong;
                cutting = false;
            }
        }, "clip").start();
        return "";
    }

    private void cut(String id, double start, double end, boolean soundOnly) throws LocalServer.Refused, IOException, JSONException {
        start();
        File folder = new File(videos, id);
        JSONObject info = read(new File(folder, "info.json"));
        double length = info.optDouble("length", 0), from = Math.max(0, start - PADDING), to = end + PADDING;
        if (length > 0) {
            if (start >= length) throw new LocalServer.Refused("The video is over by then.");
            to = Math.min(to, length + 1); // YouTube rounds the length
        }
        String name = id + "_" + Math.round(start * 1000) + "-" + Math.round(end * 1000) + (soundOnly ? ".m4a" : ".mp4");
        if (!clips.isDirectory() && !clips.mkdirs()) throw new IOException("no folder");
        File part = new File(clips, name + ".part");
        // Encoded anew: copying could only start at a key frame, which may be seconds away.
        List<String> command = new ArrayList<>(Arrays.asList("-hide_banner", "-nostdin", "-v", "error", "-y",
            "-ss", String.format(Locale.ROOT, "%.3f", from), "-i", new File(folder, "video.mp4").getPath(), "-t", String.format(Locale.ROOT, "%.3f", to - from)));
        if (soundOnly) command.add("-vn");
        else command.addAll(Arrays.asList("-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p"));
        command.addAll(Arrays.asList("-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "-f", soundOnly ? "ipod" : "mp4", part.getPath()));
        try {
            ffmpeg(command.toArray(new String[0]));
            JSONObject x = new JSONObject().put("name", name).put("title", info.optString("title")).put("start", start).put("end", end);
            Files.write(new File(clips, name + ".json").toPath(), x.toString().getBytes(StandardCharsets.UTF_8));
            if (!part.renameTo(new File(clips, name))) throw new IOException("couldn't rename");
        } finally {
            part.delete();
        }
    }

    void removeClip(String name) {
        if (name == null || !CLIP.matcher(name).matches()) return;
        new File(clips, name).delete();
        new File(clips, name + ".json").delete();
    }

    private static JSONObject read(File file) throws IOException, JSONException {
        return new JSONObject(new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8));
    }

    private static File[] newestFirst(File folder) {
        File[] all = LocalServer.list(folder);
        Map<File, Long> times = new HashMap<>(); // read once, as they may change while sorting
        for (File f : all) times.put(f, f.lastModified());
        Arrays.sort(all, (a, b) -> Long.compare(times.get(b), times.get(a)));
        return all;
    }

    private void fetch(Job j) throws LocalServer.Refused, IOException, JSONException {
        start(); // also waits for an update of yt-dlp
        // Kept after a failure, so that trying again continues where it stopped.
        File part = new File(videos, j.id + ".part"), info = new File(part, "about.txt"), video = new File(part, "video.mp4");
        if (!part.isDirectory() && !part.mkdirs()) throw new IOException("no folder");
        YoutubeDLRequest r = new YoutubeDLRequest("https://www.youtube.com/watch?v=" + j.id)
            // The original language, at most 480p (the short side), in the formats every phone plays.
            .addOption("-S", "lang,res:480,vcodec:h264,acodec:aac")
            .addOption("--merge-output-format", "mp4").addOption("--remux-video", "mp4")
            // "ja-orig" is what YouTube heard; an automatic "ja" can also be a translation. "en-ja" and an automatic "en" are YouTube's
            // translations. Only these few, because YouTube soon refuses more.
            .addOption("--write-subs").addOption("--write-auto-subs").addOption("--sub-langs", "ja(-JP)?,ja-orig,en(-US|-GB)?,en-ja").addOption("--sub-format", "json3")
            // Missing subtitles must not stop the video. Whether it worked is judged by the file.
            .addOption("--ignore-errors").addOption("--no-playlist").addOption("--no-mtime").addOption("--socket-timeout", 20)
            .addOption("-o", new File(part, "video.%(ext)s").getPath())
            .addCommands(Arrays.asList("--print-to-file", "video:%(.{title,duration,subtitles})j", info.getPath()));
        String said = "";
        try {
            if (!j.cancelled) said = YoutubeDL.getInstance().execute(r, j.id, (percent, eta, line) -> { follow(j, line, info); return Unit.INSTANCE; }).getErr();
        } catch (YoutubeDLException e) {
            said = String.valueOf(e.getMessage());
        } catch (InterruptedException | YoutubeDL.CanceledException e) {
            j.cancelled = true;
        }
        if (j.cancelled) return;
        if (!video.isFile()) throw new LocalServer.Refused("The video couldn't be downloaded. " + error(said));
        JSONObject about = about(info);
        JSONObject x = new JSONObject().put("id", j.id).put("title", about.optString("title", j.id)).put("length", about.optDouble("duration", 0));
        JSONObject people = about.optJSONObject("subtitles"); // the ones made by a person
        if (people == null) people = new JSONObject();
        boolean ja = keep(part, people, "ja", "ja", "ja-JP"), auto = !ja && keep(part, null, "ja", "ja-orig");
        boolean en = keep(part, people, "en", "en", "en-US", "en-GB") || (ja || auto) && keep(part, null, "en", "en-ja", "en");
        for (File f : LocalServer.list(part)) if (f.getName().startsWith("video.") && f.getName().endsWith(".json3")) f.delete();
        x.put("ja", ja || auto).put("auto", auto).put("en", en).put("json3", true);
        x.put("subsFailed", said.contains("Unable to download video subtitles"));
        Files.write(new File(part, "info.json").toPath(), x.toString().getBytes(StandardCharsets.UTF_8));
        info.delete();
        if (!part.renameTo(new File(videos, j.id))) throw new IOException("couldn't rename");
        subtitler.downloaded(j.id, ja || auto, en);
    }

    /** Reads one line that yt-dlp printed. */
    private static void follow(Job j, String line, File info) {
        if (j.cancelled) { YoutubeDL.getInstance().destroyProcessById(j.id); return; }
        Matcher m = PERCENT.matcher(line);
        if (m.matches()) {
            if (j.files > 0) j.percent = Double.parseDouble(m.group(1));
        } else if (line.startsWith("[youtube]")) {
            j.stage = "Asking YouTube…";
        } else if (line.startsWith("[download] Destination: ")) {
            if (j.title.isEmpty()) j.title = about(info).optString("title");
            if (line.endsWith(".json3")) { j.stage = "Getting the subtitles…"; return; }
            j.stage = ++j.files == 1 ? "Downloading the picture" : "Downloading the sound";
            j.percent = 0;
        } else if (line.startsWith("[Merger]") || line.startsWith("[VideoRemuxer]")) {
            j.stage = "Putting picture and sound together…";
            j.percent = -1;
        }
    }

    /** What yt-dlp wrote about the video: its title and length. A second try adds a second line. */
    private static JSONObject about(File file) {
        try { return new JSONObject(lastLine(new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8))); }
        catch (IOException | JSONException e) { return new JSONObject(); }
    }

    /** Renames the first of these that was downloaded, such as video.ja-JP.json3, to ja.json3. With "allowed", only languages in there. */
    private static boolean keep(File folder, JSONObject allowed, String lang, String... names) {
        for (String name : names)
            if ((allowed == null || allowed.has(name)) && new File(folder, "video." + name + ".json3").renameTo(new File(folder, lang + ".json3"))) return true;
        return false;
    }

    /** yt-dlp's own explanation, without its prefix. */
    private static String error(String said) {
        String found = lastLine(said);
        for (String row : said.split("\n")) if (row.startsWith("ERROR:")) found = row;
        found = found.replaceFirst("^ERROR:\\s*(\\[[^\\]]+\\]\\s*)?([\\w-]{11}:\\s*)?", "").trim();
        return found.length() > 300 ? found.substring(0, 300) + "…" : found;
    }

    void cancel() {
        Job j = job;
        if (j == null) return;
        j.cancelled = true;
        YoutubeDL.getInstance().destroyProcessById(j.id);
    }

    void remove(String id) {
        if (id == null || !id.matches("[\\w-]{11}")) return;
        subtitler.forget(id);
        discard(new File(videos, id));
    }

    /** The running download, the last problems, and the downloaded videos and clips, newest first. */
    JSONObject downloads() throws JSONException {
        // Before the folders are read, so that a download that is over by then is among the videos.
        JSONObject x = new JSONObject();
        synchronized (jobs) {
            Job j = job;
            x.put("problem", problem).put("cutting", cutting).put("clipProblem", clipProblem);
            if (j != null) x.put("now", new JSONObject().put("id", j.id).put("title", j.title).put("stage", j.cancelled ? "Cancelling…" : j.stage).put("percent", j.percent));
        }
        JSONArray all = new JSONArray();
        JSONArray cuts = new JSONArray();
        for (File f : newestFirst(videos)) {
            if (f.getName().endsWith(".part")) continue;
            try { all.put(subtitler.describe(read(new File(f, "info.json")).put("size", new File(f, "video.mp4").length()))); }
            catch (IOException | JSONException e) { /* being removed */ }
        }
        for (File f : newestFirst(clips)) {
            if (!CLIP.matcher(f.getName()).matches()) continue;
            try { cuts.put(read(new File(clips, f.getName() + ".json")).put("size", f.length())); }
            catch (IOException | JSONException e) { /* being removed */ }
        }
        return x.put("clips", cuts).put("videos", all);
    }

    private static void discard(File f) {
        try { LocalServer.deleteAll(f); } catch (IOException e) { /* the next start of the app tries again */ }
    }

    private void restore() throws LocalServer.Refused {
        File folder = new File(new File(app.getNoBackupFilesDir(), YoutubeDL.baseName), YoutubeDL.ytdlpDirName);
        new File(folder, YoutubeDL.ytdlpBin).delete();
        try { YoutubeDL.getInstance().init_ytdlp(app, folder); }
        catch (YoutubeDLException e) { throw new LocalServer.Refused("yt-dlp couldn't be put back. (" + reason(e) + ")"); }
    }

    /** Asks the program itself, which also proves that it runs. */
    private static String ytdlpVersion() throws LocalServer.Refused {
        try {
            YoutubeDLRequest ask = new YoutubeDLRequest(Collections.<String>emptyList()).addOption("--version");
            return YoutubeDL.getInstance().execute(ask).getOut().trim();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new LocalServer.Refused("yt-dlp was stopped.");
        } catch (YoutubeDLException | YoutubeDL.CanceledException e) {
            throw new LocalServer.Refused("yt-dlp doesn't run: " + reason(e));
        }
    }

    private String ffmpegVersion() throws LocalServer.Refused {
        String out = ffmpeg("-version");
        Matcher m = Pattern.compile("ffmpeg version (\\S+)").matcher(out);
        if (!m.find()) throw new LocalServer.Refused("ffmpeg doesn't run: " + lastLine(out));
        return m.group(1);
    }

    /** Runs the library's ffmpeg and returns all it printed. */
    String ffmpeg(String... args) throws LocalServer.Refused {
        String[] command = new String[args.length + 1];
        command[0] = new File(app.getApplicationInfo().nativeLibraryDir, "libffmpeg.so").getPath();
        System.arraycopy(args, 0, command, 1, args.length);
        String packages = new File(new File(app.getNoBackupFilesDir(), YoutubeDL.baseName), "packages").getPath();
        ProcessBuilder b = new ProcessBuilder(command).redirectErrorStream(true);
        // The same folders YoutubeDL uses. Some of ffmpeg's libraries are in Python's.
        b.environment().put("LD_LIBRARY_PATH", packages + "/python/usr/lib:" + packages + "/ffmpeg/usr/lib");
        b.environment().put("TMPDIR", app.getCacheDir().getPath());
        Process p = null;
        try {
            p = b.start();
            p.getOutputStream().close();
            ByteArrayOutputStream all = new ByteArrayOutputStream();
            byte[] block = new byte[8192];
            try (InputStream in = p.getInputStream()) { for (int n; (n = in.read(block)) >= 0; ) all.write(block, 0, n); }
            String out = new String(all.toByteArray(), StandardCharsets.UTF_8);
            if (p.waitFor() != 0) throw new LocalServer.Refused("ffmpeg failed: " + lastLine(out));
            return out;
        } catch (IOException e) {
            throw new LocalServer.Refused("ffmpeg doesn't run: " + reason(e));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new LocalServer.Refused("ffmpeg was stopped.");
        } finally {
            if (p != null) p.destroy();
        }
    }

    /** The innermost cause, which is the one that tells what went wrong. */
    static String reason(Throwable e) {
        while (e.getCause() != null) e = e.getCause();
        return e.getClass().getSimpleName() + ": " + lastLine(String.valueOf(e.getMessage()));
    }

    private static String lastLine(String text) {
        String[] rows = text.trim().split("\n");
        return rows[rows.length - 1].trim();
    }
}
