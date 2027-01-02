package app.shadowing;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.icu.text.BreakIterator;
import android.net.Uri;
import android.os.Bundle;
import android.view.Display;
import android.view.View;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.File;
import java.io.IOException;
import java.util.Locale;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONException;

/** Shows the same page as the PC version, served by LocalServer inside the app. */
public class MainActivity extends Activity {
    // Practiced marks belong to this address. Changing the port would lose them.
    private static final int PORT = 8919;
    private static final String HOME = "http://127.0.0.1:" + PORT + "/";
    private static final int PICK = 1, MIC = 2;
    private static final String KEY = UUID.randomUUID().toString(), PASS = UUID.randomUUID().toString();
    private static LocalServer server;
    private static Downloader downloader;

    private WebView web;
    private ValueCallback<Uri[]> picking;
    private PermissionRequest asking;
    private AnkiLink anki;
    private Updater updater;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        try {
            if (server == null) {
                server = new LocalServer(PORT, new File(getFilesDir(), "sets"), getApplicationContext().getAssets()::open, KEY);
                server.tidy();
                server.pass = PASS;
                server.study = StudyLog.get(this);
                server.tools = downloader = new Downloader(getApplicationContext());
                server.subs = downloader.subtitler = new Subtitler(getApplicationContext(), downloader);
            }
        } catch (IOException e) {
            new AlertDialog.Builder(this).setMessage("Another app is using the connection Manabou needs (port " + PORT + "). Close that app or restart the phone, then try again.")
                .setPositiveButton("Close", (d, w) -> finish()).setCancelable(false).show();
            return;
        }
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);
        server.anki = anki = new AnkiLink(this);
        updater = new Updater(this);
        if (state == null) updater.tidy(); // not when Android restarts the app during an update
        updater.checkQuietly();
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        setContentView(web);
        fastScreen();
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        web.addJavascriptInterface(new Bridge(), "AndroidApp");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        CookieManager.getInstance().setCookie(HOME, "key=" + KEY + "; Path=/; HttpOnly; SameSite=Strict", ok -> {
            if (web != null) web.loadUrl(HOME);
        });
    }

    /** Asks for the screen's highest refresh rate (90 or 120 Hz). Some phones otherwise keep apps at 60. */
    private void fastScreen() {
        Display screen = getWindowManager().getDefaultDisplay();
        Display.Mode best = screen.getMode();
        for (Display.Mode m : screen.getSupportedModes())
            if (m.getPhysicalWidth() == best.getPhysicalWidth() && m.getPhysicalHeight() == best.getPhysicalHeight() && m.getRefreshRate() > best.getRefreshRate()) best = m;
        WindowManager.LayoutParams window = getWindow().getAttributes();
        window.preferredDisplayModeId = best.getModeId();
        getWindow().setAttributes(window);
    }

    /**
     * What app.js can call. YouTube's player in Watch can reach it too, so anything that isn't harmless must
     * ask for the pass, which only the page itself can get, from /api/pass. The page waits while these run.
     */
    private final class Bridge {
        @JavascriptInterface
        public void awake(boolean on) {
            runOnUiThread(() -> {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }

        /** Hides Android's bars and turns the screen sideways. */
        @JavascriptInterface
        public void fullscreen(boolean on) {
            runOnUiThread(() -> {
                setRequestedOrientation(on ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                getWindow().getDecorView().setSystemUiVisibility(on ? View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY : 0);
            });
        }

        /** Where the words of a Japanese text start, as a JSON list. WebView's own Intl.Segmenter may lack the Japanese dictionary. */
        @JavascriptInterface
        public String wordStarts(String text) {
            BreakIterator words = BreakIterator.getWordInstance(Locale.JAPANESE);
            words.setText(text);
            JSONArray starts = new JSONArray();
            for (int at = words.first(); at != BreakIterator.DONE; at = words.next()) starts.put(at);
            return starts.toString();
        }

        /** Cuts a clip from a downloaded video, times in seconds. Returns "" or why it can't start. */
        @JavascriptInterface
        public String clip(String pass, String id, double start, double end, boolean soundOnly) {
            return PASS.equals(pass) ? downloader.clip(id, start, end, soundOnly) : "Not allowed.";
        }

        @JavascriptInterface
        public void removeClip(String pass, String name) { if (PASS.equals(pass)) downloader.removeClip(name); }

        /** The YouTube link on the clipboard, or "". Nothing else from the clipboard is passed on. */
        @JavascriptInterface
        public String copiedLink(String pass) {
            if (!PASS.equals(pass)) return "";
            ClipData clip = getSystemService(ClipboardManager.class).getPrimaryClip();
            return clip == null || clip.getItemCount() == 0 ? "" : Downloader.link(clip.getItemAt(0).coerceToText(MainActivity.this));
        }

        /** Starts downloading a YouTube video. Returns "" or why it can't start. */
        @JavascriptInterface
        public String download(String pass, String url) { return PASS.equals(pass) ? downloader.download(url) : "Not allowed."; }

        /** The progress and the downloaded videos, as JSON. */
        @JavascriptInterface
        public String downloads(String pass) {
            try { return PASS.equals(pass) ? downloader.downloads().toString() : "{}"; }
            catch (JSONException e) { return "{}"; }
        }

        @JavascriptInterface
        public void cancelDownload(String pass) { if (PASS.equals(pass)) downloader.cancel(); }

        @JavascriptInterface
        public void removeDownload(String pass, String id) { if (PASS.equals(pass)) downloader.remove(id); }

        @JavascriptInterface
        public void checkUpdate(String pass) { if (PASS.equals(pass)) runOnUiThread(() -> updater.check(true)); }
    }

    private final class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            if (r.getUrl().toString().startsWith(HOME)) return false;
            if (!r.isForMainFrame() && "about".equals(r.getUrl().getScheme())) return false; // a card from AnkiDroid
            if (!r.isForMainFrame() && "https".equals(r.getUrl().getScheme())) return false; // YouTube's player in Watch
            if ("https".equals(r.getUrl().getScheme())) try {
                startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl()));
            } catch (ActivityNotFoundException e) { /* no browser */ }
            return true;
        }

        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            recreate(); // Android ended the page to free memory
            return true;
        }
    }

    private final class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> done, FileChooserParams p) {
            if (picking != null) picking.onReceiveValue(null);
            picking = done;
            // Pickers don't know types such as .tsv, so then every file is offered.
            String[] types = p.getAcceptTypes();
            for (String t : types) if (!t.contains("/")) types = new String[] {"*/*"};
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                .putExtra(Intent.EXTRA_MIME_TYPES, types)
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            try {
                startActivityForResult(i, PICK);
            } catch (ActivityNotFoundException e) {
                picking = null;
                return false;
            }
            return true;
        }

        @Override
        public void onPermissionRequest(PermissionRequest r) {
            boolean mic = r.getResources().length == 1 && r.getResources()[0].equals(PermissionRequest.RESOURCE_AUDIO_CAPTURE);
            if (!mic || !r.getOrigin().toString().startsWith("http://127.0.0.1:" + PORT)) { r.deny(); return; }
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) { r.grant(r.getResources()); return; }
            if (asking != null) asking.deny();
            asking = r;
            requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, MIC);
        }
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        if (code == Updater.ALLOW && updater != null) updater.allowed();
        if (code == AnkiLink.FOLDER && anki != null) anki.chosen(result == RESULT_OK && data != null ? data.getData() : null);
        if (code != PICK || picking == null) return;
        Uri[] files = null;
        if (result == RESULT_OK && data != null) {
            ClipData many = data.getClipData();
            if (many != null) {
                files = new Uri[many.getItemCount()];
                for (int i = 0; i < files.length; i++) files[i] = many.getItemAt(i).getUri();
            } else if (data.getData() != null) files = new Uri[] {data.getData()};
        }
        picking.onReceiveValue(files);
        picking = null;
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        if (code == AnkiLink.ASK) anki.answered();
        if (code != MIC || asking == null) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) asking.grant(asking.getResources());
        else asking.deny();
        asking = null;
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (web != null) web.onResume();
        if (updater != null) updater.visible(true);
    }

    @Override
    protected void onStop() {
        if (updater != null) updater.visible(false);
        if (web != null) web.onPause(); // app.js stops the audio when the page is hidden
        super.onStop();
    }

    /** Closes the open screen. On the feed, leaves the app open in the background, so recordings aren't lost. */
    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else moveTaskToBack(true);
    }

    @Override
    protected void onDestroy() {
        if (updater != null) updater.close();
        if (anki != null) {
            anki.close();
            if (server.anki == anki) server.anki = null;
        }
        if (web != null) { web.destroy(); web = null; }
        super.onDestroy();
    }
}
