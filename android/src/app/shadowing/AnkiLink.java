package app.shadowing;

import android.app.Activity;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Talks to the AnkiDroid app through its content provider. The names come from AnkiDroid's FlashCardsContract.
 * Runs on the server's threads, never on the screen's thread, so it may wait.
 */
final class AnkiLink implements LocalServer.Anki {
    static final int ASK = 3;
    private static final String APP = "com.ichi2.anki", PERMISSION = APP + ".permission.READ_WRITE_DATABASE", PROVIDER = APP + ".flashcards";
    private static final Uri DECKS = Uri.parse("content://" + PROVIDER + "/decks"), NOTES = Uri.parse("content://" + PROVIDER + "/notes"), MODELS = Uri.parse("content://" + PROVIDER + "/models");

    private final Activity screen;
    private volatile CountDownLatch asking;

    AnkiLink(Activity screen) { this.screen = screen; }

    /** The user answered the permission question, or the screen is closing. */
    void answered() {
        CountDownLatch waiting = asking;
        if (waiting != null) waiting.countDown();
    }

    private boolean allowed() { return screen.checkSelfPermission(PERMISSION) == PackageManager.PERMISSION_GRANTED; }

    private synchronized void connect() throws LocalServer.Refused {
        PackageManager apps = screen.getPackageManager();
        try { apps.getPackageInfo(APP, 0); }
        catch (PackageManager.NameNotFoundException e) { throw new LocalServer.Refused("AnkiDroid isn't installed on this phone. Install it, open it once, then try again."); }
        if (apps.resolveContentProvider(PROVIDER, 0) == null)
            throw new LocalServer.Refused("AnkiDroid doesn't let other apps in. In AnkiDroid, open Settings, then Advanced, and turn on Enable AnkiDroid API.");
        if (allowed()) return;
        asking = new CountDownLatch(1);
        screen.runOnUiThread(() -> screen.requestPermissions(new String[] {PERMISSION}, ASK));
        try { asking.await(2, TimeUnit.MINUTES); }
        catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        if (!allowed()) throw new LocalServer.Refused("Shadowing isn't allowed to use AnkiDroid yet. Try again and tap Allow. If no question appears, allow it in the phone's Settings, under Apps, Shadowing, Permissions.");
    }

    @Override
    public JSONArray decks() throws LocalServer.Refused, JSONException {
        connect();
        JSONArray all = new JSONArray();
        try (Cursor c = screen.getContentResolver().query(DECKS, null, null, null, null)) {
            if (c == null) throw new LocalServer.Refused("AnkiDroid didn't answer. Open AnkiDroid once, then try again.");
            int id = c.getColumnIndexOrThrow("deck_id"), name = c.getColumnIndexOrThrow("deck_name"), count = c.getColumnIndexOrThrow("deck_count");
            while (c.moveToNext()) {
                JSONArray n = new JSONArray(c.getString(count)); // learning, to review, new
                // The id is sent as text, because JavaScript rounds very long numbers.
                all.put(new JSONObject().put("id", c.getString(id)).put("name", c.getString(name))
                    .put("due", n.optInt(0) + n.optInt(1)).put("fresh", n.optInt(2)));
            }
        } catch (RuntimeException e) {
            throw trouble(e);
        }
        return all;
    }

    private static LocalServer.Refused trouble(RuntimeException e) {
        return new LocalServer.Refused("AnkiDroid couldn't open its collection. Open AnkiDroid once, then try again. (" + e.getClass().getSimpleName() + ": " + e.getMessage() + ")");
    }

    @Override
    public JSONArray vocab() throws LocalServer.Refused, JSONException {
        List<String> names = new ArrayList<>();
        JSONArray decks = decks();
        for (int i = 0; i < decks.length(); i++) names.add(decks.getJSONObject(i).getString("name"));
        String deck = Vocab.pick(names);
        if (deck == null) throw new LocalServer.Refused("AnkiDroid has no deck named " + Vocab.DECK + ". Sync AnkiDroid, or check the deck's name.");
        JSONArray all = new JSONArray();
        try {
            Map<String, String[]> fields = new HashMap<>();
            try (Cursor c = screen.getContentResolver().query(MODELS, new String[] {"_id", "field_names"}, null, null, null)) {
                while (c != null && c.moveToNext()) fields.put(c.getString(0), c.getString(1).split("\u001f", -1));
            }
            // AnkiDroid gives no cursor at all when nothing matches.
            Set<String> mature = new HashSet<>();
            try (Cursor c = screen.getContentResolver().query(NOTES, new String[] {"_id"}, Vocab.search(deck, true), null, null)) {
                while (c != null && c.moveToNext()) mature.add(c.getString(0));
            }
            try (Cursor c = screen.getContentResolver().query(NOTES, new String[] {"_id", "mid", "flds"}, Vocab.search(deck, false), null, null)) {
                while (c != null && c.moveToNext()) {
                    String[] labels = fields.get(c.getString(1));
                    all.put(Vocab.read(c.getString(0), labels == null ? new String[0] : labels, c.getString(2)).put("mature", mature.contains(c.getString(0))));
                }
            }
        } catch (RuntimeException e) {
            throw trouble(e);
        }
        return all;
    }
}
