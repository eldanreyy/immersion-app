package app.shadowing;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.util.Log;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Talks to the AnkiDroid app through its content provider. The names come from AnkiDroid's FlashCardsContract.
 * Runs on the server's threads, never on the screen's thread, so it may wait.
 */
final class AnkiLink implements LocalServer.Anki {
    static final int ASK = 3, FOLDER = 5;
    private static final String APP = "com.ichi2.anki", PERMISSION = APP + ".permission.READ_WRITE_DATABASE", PROVIDER = APP + ".flashcards";
    private static final Uri DECKS = Uri.parse("content://" + PROVIDER + "/decks"), NOTES = Uri.parse("content://" + PROVIDER + "/notes"), MODELS = Uri.parse("content://" + PROVIDER + "/models"),
        CARDS = Uri.parse("content://" + PROVIDER + "/cards"), SCHEDULE = Uri.parse("content://" + PROVIDER + "/schedule");
    /** What changes when a card is answered. */
    private static final String[] STATE = {"reps", "queue", "due", "left", "interval", "deck_id"};
    /** How many cards next() gives at once. */
    private static final int AHEAD = 5;
    private static final String STORAGE = "com.android.externalstorage.documents";

    private final Activity screen;
    private volatile CountDownLatch asking, choosing;

    AnkiLink(Activity screen) { this.screen = screen; }

    /** The user answered the permission question, or the screen is closing. */
    void answered() {
        CountDownLatch waiting = asking;
        if (waiting != null) waiting.countDown();
    }

    /** The screen is closing, so nobody will answer any more. */
    void close() {
        answered();
        if (choosing != null) choosing.countDown();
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
        // No time limit: Android always reports when the question closes, and close() ends the wait too.
        try { asking.await(); }
        catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        if (!allowed()) throw new LocalServer.Refused("Manabou isn't allowed to use AnkiDroid yet. Try again and tap Allow. If no question appears, allow it in the phone's Settings, under Apps, Manabou, Permissions.");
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

    /** The full name of the VOCABS deck. */
    private String vocabDeck() throws LocalServer.Refused, JSONException {
        List<String> names = new ArrayList<>();
        JSONArray decks = decks();
        for (int i = 0; i < decks.length(); i++) names.add(decks.getJSONObject(i).getString("name"));
        String deck = Vocab.pick(names);
        if (deck == null) throw new LocalServer.Refused("AnkiDroid has no deck named " + Vocab.DECK + ". Sync AnkiDroid, or check the deck's name.");
        return deck;
    }

    @Override
    public JSONObject known() throws LocalServer.Refused, JSONException {
        String deck = vocabDeck();
        int count;
        // AnkiDroid answers quickly as long as only the ids are asked for.
        try (Cursor c = screen.getContentResolver().query(CARDS, new String[] {"_id"}, Vocab.search(deck, true), null, null)) {
            if (c == null) throw new LocalServer.Refused("AnkiDroid didn't answer. Open AnkiDroid once, then try again.");
            count = c.getCount();
        } catch (RuntimeException e) {
            throw trouble(e);
        }
        try { StudyLog.get(screen).knows(count); }
        catch (RuntimeException e) { Log.e("Manabou", "The count of known words wasn't saved", e); } // the count itself is still right
        return new JSONObject().put("count", count);
    }

    @Override
    public JSONArray vocab() throws LocalServer.Refused, JSONException {
        String deck = vocabDeck();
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

    @Override
    public synchronized JSONObject next(String deck) throws LocalServer.Refused, JSONException {
        connect();
        JSONObject x = new JSONObject().put("folder", !folder().isEmpty());
        try {
            try (Cursor c = screen.getContentResolver().query(Uri.withAppendedPath(DECKS, deck), new String[] {"deck_name", "deck_count"}, null, null, null)) {
                if (c == null || !c.moveToFirst()) throw new LocalServer.Refused("That deck isn't in AnkiDroid any more. Choose another one in Settings, under AnkiDroid.");
                JSONArray n = new JSONArray(c.getString(1));
                x.put("deck", c.getString(0)).put("learning", n.optInt(0)).put("review", n.optInt(1)).put("fresh", n.optInt(2));
            }
            JSONArray cards = new JSONArray();
            x.put("cards", cards);
            Map<String, String> styles = new HashMap<>();
            // AnkiDroid selects the deck for this question only, then goes back to the user's own.
            try (Cursor c = screen.getContentResolver().query(SCHEDULE, new String[] {"note_id", "ord", "button_count", "next_review_times"}, "limit=?, deckID=?", new String[] {String.valueOf(AHEAD), deck}, null)) {
                while (c != null && c.moveToNext()) {
                    String note = c.getString(0), ord = c.getString(1);
                    JSONObject one = new JSONObject().put("note", note).put("ord", ord).put("buttons", c.getInt(2)).put("times", new JSONArray(c.getString(3)));
                    try (Cursor sides = screen.getContentResolver().query(card(note, ord), new String[] {"question", "answer"}, null, null, null)) {
                        if (sides == null || !sides.moveToFirst()) continue;
                        one.put("front", sides.getString(0)).put("back", sides.getString(1)).put("state", state(note, ord));
                    }
                    // The card's HTML comes without the note type's CSS.
                    String type = one(Uri.withAppendedPath(NOTES, note), "mid");
                    if (!styles.containsKey(type)) styles.put(type, one(Uri.withAppendedPath(MODELS, type), "css"));
                    cards.put(one.put("css", styles.get(type)));
                }
            }
        } catch (RuntimeException e) {
            throw trouble(e);
        }
        return x;
    }

    private static Uri card(String note, String ord) { return NOTES.buildUpon().appendPath(note).appendPath("cards").appendPath(ord).build(); }

    private String one(Uri from, String column) {
        try (Cursor c = screen.getContentResolver().query(from, new String[] {column}, null, null, null)) {
            return c != null && c.moveToFirst() && c.getString(0) != null ? c.getString(0) : "";
        }
    }

    /** 0 if this AnkiDroid is too old to tell. */
    private long cardId(String note, String ord) {
        try { return Long.parseLong(one(card(note, ord), "_id")); }
        catch (RuntimeException e) { return 0; }
    }

    /** "" if this AnkiDroid is too old to tell. */
    private String state(String note, String ord) {
        try (Cursor c = screen.getContentResolver().query(card(note, ord), STATE, null, null, null)) {
            StringBuilder all = new StringBuilder();
            if (c != null && c.moveToFirst()) for (int i = 0; i < STATE.length; i++) all.append(c.getString(i)).append(' ');
            return all.toString();
        } catch (UnsupportedOperationException e) {
            return "";
        }
    }

    /** With four buttons, Good is the third. With two or three, it is the second. Again is always the first. */
    static int ease(boolean good, int buttons) { return !good ? 1 : buttons >= 4 ? 3 : 2; }

    @Override
    public synchronized JSONObject answer(JSONObject rating) throws LocalServer.Refused, JSONException {
        connect();
        String note = String.valueOf(Long.parseLong(rating.getString("note"))), ord = String.valueOf(rating.getInt("ord")), tab = rating.getString("tab");
        long deck = Long.parseLong(rating.getString("deck")), ms = rating.getLong("ms");
        int ease = ease(rating.getBoolean("good"), rating.getInt("buttons"));
        try {
            String before = state(note, ord);
            if (!before.equals(rating.getString("state"))) return new JSONObject().put("stale", true);
            ContentValues v = new ContentValues();
            v.put("note_id", Long.parseLong(note));
            v.put("ord", Integer.parseInt(ord));
            v.put("answer_ease", ease);
            v.put("time_taken", ms);
            int done = screen.getContentResolver().update(SCHEDULE, v, null, null);
            // AnkiDroid hides its own errors here and says it worked, so look at the card.
            if (done < 1 || (!before.isEmpty() && before.equals(state(note, ord)))) throw new LocalServer.Refused("AnkiDroid didn't save that answer. Try again.");
        } catch (RuntimeException e) {
            throw trouble(e);
        }
        // AnkiDroid has the rating now, so trouble with the log may not look like a failed rating.
        try { StudyLog.get(screen).rated(tab, deck, cardId(note, ord), ease, ms); }
        catch (RuntimeException e) {
            Log.e("Manabou", "A rating wasn't logged", e);
            return new JSONObject().put("unlogged", true);
        }
        return new JSONObject();
    }

    @Override
    public JSONObject add(JSONObject word) throws LocalServer.Refused, JSONException {
        connect();
        long deck = Long.parseLong(word.getString("deck"));
        JSONObject fields = word.getJSONObject("fields");
        String deckName = one(Uri.withAppendedPath(DECKS, String.valueOf(deck)), "deck_name");
        if (deckName.isEmpty()) throw new LocalServer.Refused("The VOCABS deck isn't in AnkiDroid any more. Choose another one in Settings, under AnkiDroid.");
        Uri note = null;
        boolean done = false;
        try {
            // The note type named Lapis, or else one with a longer name, such as "Lapis 1.5".
            String type = null;
            String[] labels = null;
            try (Cursor c = screen.getContentResolver().query(MODELS, new String[] {"_id", "name", "field_names"}, null, null, null)) {
                while (c != null && c.moveToNext()) {
                    String name = c.getString(1).trim();
                    String[] has = c.getString(2).split("\u001f", -1);
                    boolean exact = name.equalsIgnoreCase("Lapis");
                    if (!name.toLowerCase(Locale.ROOT).contains("lapis") || (type != null && !exact) || !Arrays.asList(has).containsAll(Arrays.asList("Expression", "MainDefinition"))) continue;
                    type = c.getString(0);
                    labels = has;
                    if (exact) break;
                }
            }
            if (type == null) throw new LocalServer.Refused("AnkiDroid has no note type named Lapis. Add it in Anki on your PC, sync, then try again.");
            String same = Vocab.search(deckName, false) + " " + Vocab.field("Expression", fields.getString("Expression")) + " " + Vocab.field("ExpressionReading", fields.getString("ExpressionReading"));
            try (Cursor c = screen.getContentResolver().query(NOTES, new String[] {"_id"}, same, null, null)) {
                if (c != null && c.moveToFirst()) return new JSONObject().put("had", true);
            }
            StringBuilder all = new StringBuilder();
            for (int i = 0; i < labels.length; i++) all.append(i == 0 ? "" : "\u001f").append(fields.optString(labels[i]).replace("\u001f", ""));
            ContentValues v = new ContentValues();
            v.put("mid", Long.parseLong(type));
            v.put("flds", all.toString());
            note = screen.getContentResolver().insert(NOTES, v);
            // A new card starts in the note type's own deck, so it still has to move.
            int moved = 0;
            if (note != null) try (Cursor c = screen.getContentResolver().query(Uri.withAppendedPath(note, "cards"), new String[] {"ord"}, null, null, null)) {
                while (c != null && c.moveToNext()) {
                    ContentValues to = new ContentValues();
                    to.put("deck_id", deck);
                    moved += screen.getContentResolver().update(card(note.getLastPathSegment(), c.getString(0)), to, null, null);
                }
            }
            if (moved == 0) throw new LocalServer.Refused("AnkiDroid didn't save that word. Try again.");
            done = true;
        } catch (RuntimeException e) {
            throw trouble(e);
        } finally {
            // Not half a word in the wrong deck.
            if (note != null && !done) try { screen.getContentResolver().delete(note, null, null); } catch (RuntimeException e) { /* AnkiDroid is gone */ }
        }
        return new JSONObject();
    }

    /** AnkiDroid comes to the front for a moment, starts the sync and closes again. */
    @Override
    public void sync() throws LocalServer.Refused {
        FutureTask<Void> send = new FutureTask<>(() -> {
            screen.startActivity(new Intent(APP + ".DO_SYNC").setClassName(APP, APP + ".IntentHandler"));
            return null;
        });
        screen.runOnUiThread(send);
        try { send.get(10, TimeUnit.SECONDS); }
        catch (ExecutionException e) {
            throw new LocalServer.Refused(e.getCause() instanceof ActivityNotFoundException ? "AnkiDroid isn't installed, so nothing was synced." : "AnkiDroid couldn't be asked to sync. Try again.");
        } catch (TimeoutException | InterruptedException e) {
            send.cancel(false);
            throw new LocalServer.Refused("AnkiDroid couldn't be asked to sync. Try again.");
        }
    }

    // AnkiDroid's API only names the pictures and sounds of a card, so the user shows the app their folder once.

    private SharedPreferences saved() { return screen.getSharedPreferences("anki", Context.MODE_PRIVATE); }

    /** The folder's place in Android's storage, such as "primary:AnkiDroid/collection.media", or "". */
    private String folder() {
        String tree = saved().getString("tree", "");
        for (UriPermission p : screen.getContentResolver().getPersistedUriPermissions())
            if (p.isReadPermission() && p.getUri().toString().equals(tree)) return saved().getString("folder", "");
        return "";
    }

    @Override
    public synchronized JSONObject media(boolean pick) throws LocalServer.Refused, JSONException {
        if (pick) {
            choosing = new CountDownLatch(1);
            CountDownLatch waiting = choosing;
            screen.runOnUiThread(() -> {
                try {
                    screen.startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
                        .putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri(STORAGE, "primary:AnkiDroid/collection.media")), FOLDER);
                } catch (ActivityNotFoundException e) { waiting.countDown(); }
            });
            try { waiting.await(10, TimeUnit.MINUTES); }
            catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        }
        return new JSONObject().put("folder", folder().replaceFirst("^primary:", ""));
    }

    /** The user chose a folder, or null. */
    void chosen(Uri tree) {
        if (tree != null && STORAGE.equals(tree.getAuthority())) {
            screen.getContentResolver().takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            String id = DocumentsContract.getTreeDocumentId(tree), found = id;
            // Choosing the AnkiDroid folder itself is fine too.
            for (String inside : new String[] {"collection.media", "AnkiDroid/collection.media"})
                if (found.equals(id) && exists(tree, join(id, inside))) found = join(id, inside);
            saved().edit().putString("tree", tree.toString()).putString("folder", found).apply();
        }
        if (choosing != null) choosing.countDown();
    }

    private static String join(String folder, String name) { return folder + (folder.endsWith(":") ? "" : "/") + name; }

    private boolean exists(Uri tree, String id) {
        try (Cursor c = screen.getContentResolver().query(DocumentsContract.buildDocumentUriUsingTree(tree, id), new String[] {"document_id"}, null, null, null)) {
            return c != null && c.moveToFirst();
        } catch (RuntimeException e) {
            return false;
        }
    }

    @Override
    public FileInputStream file(String name) throws FileNotFoundException {
        String folder = folder();
        if (folder.isEmpty()) throw new FileNotFoundException();
        try {
            ParcelFileDescriptor f = screen.getContentResolver().openFileDescriptor(
                DocumentsContract.buildDocumentUriUsingTree(Uri.parse(saved().getString("tree", "")), join(folder, name)), "r");
            if (f == null) throw new FileNotFoundException();
            return new ParcelFileDescriptor.AutoCloseInputStream(f);
        } catch (RuntimeException e) {
            throw new FileNotFoundException();
        }
    }
}
