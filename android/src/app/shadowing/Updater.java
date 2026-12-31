package app.shadowing;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.widget.ProgressBar;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Updates the app from the releases on GitHub. Only touches its own "updates" folder: the app's data and AnkiDroid
 * stay as they are. Android itself refuses an APK that isn't signed with the same key.
 */
final class Updater {
    static final int ALLOW = 4;
    /** GitHub leaves drafts and prereleases out of this address. */
    private static final String LATEST = "https://api.github.com/repos/eldanreyy/immersion-app/releases/latest";
    private static final String FILES = "https://github.com/eldanreyy/immersion-app/releases/download/";
    private static final long PAUSE = 6 * 60 * 60 * 1000L;
    private static final int MAX = 1024 * 1024;

    private static final class Release {
        String version, notes, url;
        long size;
    }

    private final Activity screen;
    private final DownloadManager downloads;
    private final Handler clock = new Handler(Looper.getMainLooper());
    private AlertDialog dialog;
    private boolean busy, visible, ready; // ready: downloaded while the app was in the background

    Updater(Activity screen) {
        this.screen = screen;
        downloads = (DownloadManager) screen.getSystemService(Context.DOWNLOAD_SERVICE);
    }

    static File file(Context app) { return new File(app.getExternalFilesDir("updates"), "shadowing.apk"); }

    /** Deletes what earlier updates downloaded, also one that is still running. */
    void tidy() {
        try (Cursor c = downloads.query(new DownloadManager.Query())) { // only this app's own
            while (c != null && c.moveToNext()) downloads.remove(c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_ID)));
        }
        File folder = screen.getExternalFilesDir("updates"); // null while the storage isn't available
        if (folder != null) for (File f : LocalServer.list(folder)) f.delete();
    }

    /** When the app starts: at most every six hours, and silent unless there is an update. */
    void checkQuietly() {
        SharedPreferences saved = screen.getSharedPreferences("updates", Context.MODE_PRIVATE);
        long now = System.currentTimeMillis(), last = saved.getLong("checked", 0);
        if (now >= last && now - last < PAUSE) return;
        saved.edit().putLong("checked", now).apply();
        check(false);
    }

    void check(boolean asked) {
        if (busy) return;
        busy = true;
        if (asked) say("Checking for updates…");
        new Thread(() -> {
            Release found = null;
            String message;
            try {
                String mine = screen.getPackageManager().getPackageInfo(screen.getPackageName(), 0).versionName;
                found = latest();
                message = "You have the newest version (" + mine + ").";
                if (found != null && !newer(found.version, mine)) found = null;
            } catch (IOException | JSONException | PackageManager.NameNotFoundException | RuntimeException e) {
                found = null;
                message = "Couldn't check for updates. Check the internet connection, then try again.";
            }
            Release release = found;
            String text = message;
            clock.post(() -> {
                busy = false;
                if (gone()) return;
                if (release != null) offer(release);
                else if (asked) say(text);
            });
        }, "updater").start();
    }

    /** The newest release, or null if there is none yet or it has no APK. */
    private static Release latest() throws IOException, JSONException {
        HttpURLConnection c = (HttpURLConnection) new URL(LATEST).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(10000);
        c.setRequestProperty("Accept", "application/vnd.github+json");
        c.setRequestProperty("User-Agent", "Shadowing");
        try {
            if (c.getResponseCode() == 404) return null;
            if (c.getResponseCode() != 200) throw new IOException("GitHub answered " + c.getResponseCode());
            ByteArrayOutputStream all = new ByteArrayOutputStream();
            try (InputStream in = c.getInputStream()) {
                byte[] part = new byte[8192];
                for (int n; (n = in.read(part)) > 0; ) {
                    all.write(part, 0, n);
                    if (all.size() > MAX) throw new IOException("Too long");
                }
            }
            JSONObject o = new JSONObject(new String(all.toByteArray(), StandardCharsets.UTF_8));
            if (o.optBoolean("draft") || o.optBoolean("prerelease")) return null;
            JSONArray assets = o.getJSONArray("assets");
            for (int i = 0; i < assets.length(); i++) {
                JSONObject a = assets.getJSONObject(i);
                if (!a.getString("name").endsWith(".apk") || !a.getString("browser_download_url").startsWith(FILES)) continue;
                Release r = new Release();
                r.version = o.getString("tag_name").replaceFirst("^v", "");
                r.notes = o.isNull("body") ? "" : o.optString("body").trim();
                r.url = a.getString("browser_download_url");
                r.size = a.getLong("size");
                return r;
            }
            return null;
        } finally {
            c.disconnect();
        }
    }

    /** Compares number by number, so 1.10 is newer than 1.9, and 1.2 is the same as 1.2.0. */
    static boolean newer(String version, String than) {
        String[] a = version.split("\\."), b = than.split("\\.");
        for (int i = 0; i < Math.max(a.length, b.length); i++) {
            int x = i < a.length ? Integer.parseInt(a[i]) : 0, y = i < b.length ? Integer.parseInt(b[i]) : 0;
            if (x != y) return x > y;
        }
        return false;
    }

    private void offer(Release r) {
        show(new AlertDialog.Builder(screen).setTitle("Version " + r.version + " is available").setMessage(r.notes)
            .setPositiveButton("Update", (d, w) -> download(r)).setNegativeButton("Later", null));
    }

    private void download(Release r) {
        tidy();
        long id;
        try {
            id = downloads.enqueue(new DownloadManager.Request(Uri.parse(r.url)).setTitle("Shadowing " + r.version)
                .setDestinationInExternalFilesDir(screen, "updates", file(screen).getName()));
        } catch (RuntimeException e) { // Android's downloader is turned off, or the storage isn't there
            say("The update couldn't be downloaded.");
            return;
        }
        busy = true;
        ProgressBar bar = new ProgressBar(screen, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(100);
        int edge = (int) (24 * screen.getResources().getDisplayMetrics().density);
        bar.setPadding(edge, edge, edge, 0);
        show(new AlertDialog.Builder(screen).setTitle("Downloading version " + r.version).setMessage("Starting…").setView(bar).setCancelable(false)
            .setNegativeButton("Cancel", (d, w) -> { clock.removeCallbacksAndMessages(null); busy = false; downloads.remove(id); }));
        clock.post(new Runnable() {
            @Override
            public void run() {
                int status = DownloadManager.STATUS_FAILED;
                long done = 0;
                try (Cursor c = downloads.query(new DownloadManager.Query().setFilterById(id))) {
                    if (c != null && c.moveToFirst()) {
                        status = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                        done = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                    }
                }
                if (status != DownloadManager.STATUS_SUCCESSFUL && status != DownloadManager.STATUS_FAILED) {
                    int percent = r.size > 0 ? (int) Math.min(100, done * 100 / r.size) : 0;
                    bar.setProgress(percent);
                    dialog.setMessage(status == DownloadManager.STATUS_PAUSED ? "Waiting for the internet…" : percent + "% of " + r.size / 1048576 + " MB");
                    clock.postDelayed(this, 500);
                    return;
                }
                busy = false;
                dialog.dismiss();
                if (status == DownloadManager.STATUS_SUCCESSFUL && file(screen).length() == r.size) {
                    if (visible) install();
                    else ready = true;
                } else {
                    downloads.remove(id);
                    say("The update couldn't be downloaded. Try again later.");
                }
            }
        });
    }

    /** Opens Android's install screen, after the setting that allows it if needed. */
    private void install() {
        ready = false;
        try {
            if (!screen.getPackageManager().canRequestPackageInstalls()) {
                say("Allow Shadowing to install its update, then go back.");
                screen.startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + screen.getPackageName())), ALLOW);
                return;
            }
            screen.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(UpdateFile.uri(screen), UpdateFile.TYPE)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
        } catch (ActivityNotFoundException e) {
            say("This phone couldn't open the install screen.");
        }
    }

    /** Back from the setting. Android may have closed the app meanwhile, so this only relies on the file. */
    void allowed() {
        if (!screen.getPackageManager().canRequestPackageInstalls()) say("The update wasn't installed, because Shadowing isn't allowed to install apps.");
        else if (file(screen).exists()) install();
    }

    void visible(boolean on) {
        visible = on;
        if (on && ready) install();
    }

    void close() {
        clock.removeCallbacksAndMessages(null);
        if (dialog != null) dialog.dismiss();
    }

    private boolean gone() { return screen.isFinishing() || screen.isDestroyed(); }

    private void show(AlertDialog.Builder b) { dialog = b.show(); }

    private void say(String text) { Toast.makeText(screen, text, Toast.LENGTH_LONG).show(); }
}
