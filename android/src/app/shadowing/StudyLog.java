package app.shadowing;

import android.content.Context;
import androidx.room.Dao;
import androidx.room.Database;
import androidx.room.Entity;
import androidx.room.Index;
import androidx.room.Insert;
import androidx.room.OnConflictStrategy;
import androidx.room.PrimaryKey;
import androidx.room.Query;
import androidx.room.Room;
import androidx.room.RoomDatabase;
import androidx.room.Transaction;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.temporal.TemporalAdjusters;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * What the user studied, for the stats in Profile, because AnkiDroid's API has no review history. It is the Room
 * database "study.db", only on this phone. Days are counted from 1970 in the phone's time zone, as today() in app.js does.
 * To change a table, raise the version and add a migration to get(): never let Room start over with an empty file.
 */
@Database(entities = {StudyLog.Review.class, StudyLog.Session.class, StudyLog.Known.class}, version = 1, exportSchema = false)
abstract class StudyLog extends RoomDatabase implements LocalServer.Study {
    /** Like Anki, a card counts for a minute at most, or a card left open would count for hours. */
    private static final int LONGEST = 60000;

    /** One rating. card is 0 if AnkiDroid didn't tell its id. ease is AnkiDroid's: 1 is Again. ms is the time taken. */
    @Entity(tableName = "review", indices = @Index("day"))
    static class Review {
        @PrimaryKey(autoGenerate = true) public long id;
        public long time, deck, card, ms;
        public int day, ease;
        public String tab;
    }

    /** One video open in Watch. start is when it was opened, and ms is how long it played. */
    @Entity(tableName = "session")
    static class Session {
        @PrimaryKey public long start;
        public int day, words;
        public long ms;
        public String video, title;
    }

    /** The number of mature cards in VOCABS on a day: the last count of that day. */
    @Entity(tableName = "known")
    static class Known {
        @PrimaryKey public int day;
        public int count;
    }

    static class Day { public int day, n; public long ms; }
    static class Rate { public String tab; public int n, again; }
    static class Watched { public int videos, words; public long ms; }

    @Dao
    interface Table {
        @Insert void add(Review r);
        @Insert(onConflict = OnConflictStrategy.REPLACE) void add(Known k);
        @Insert(onConflict = OnConflictStrategy.IGNORE) void open(Session s);
        /** The page may send the same session more than once, and an older message can arrive last. */
        @Query("UPDATE session SET ms = MAX(ms, :ms), words = MAX(words, :words) WHERE start = :start") void grow(long start, long ms, int words);
        @Transaction default void save(Session s) { open(s); grow(s.start, s.ms, s.words); }

        @Query("SELECT day, COUNT(*) AS n, SUM(MIN(ms, :longest)) AS ms FROM review GROUP BY day ORDER BY day") List<Day> days(int longest);
        @Query("SELECT tab, COUNT(*) AS n, SUM(ease = 1) AS again FROM review WHERE day >= :from GROUP BY tab") List<Rate> rates(int from);
        @Query("SELECT COUNT(DISTINCT video) AS videos, COALESCE(SUM(words), 0) AS words, COALESCE(SUM(ms), 0) AS ms FROM session") Watched watched();
        @Query("SELECT * FROM known ORDER BY day") List<Known> known();
    }

    abstract Table table();

    private static StudyLog open;

    static synchronized StudyLog get(Context app) {
        if (open == null) open = Room.databaseBuilder(app.getApplicationContext(), StudyLog.class, "study.db").build();
        return open;
    }

    private static int today() { return (int) LocalDate.now().toEpochDay(); }

    void rated(String tab, long deck, long card, int ease, long ms) {
        Review r = new Review();
        r.time = System.currentTimeMillis();
        r.day = today();
        r.tab = tab;
        r.deck = deck;
        r.card = card;
        r.ease = ease;
        r.ms = Math.max(0, ms);
        table().add(r);
    }

    void knows(int count) {
        Known k = new Known();
        k.day = today();
        k.count = count;
        table().add(k);
    }

    @Override
    public void watched(JSONObject x) throws LocalServer.Refused, JSONException {
        Session s = new Session();
        s.start = x.getLong("start");
        s.day = today();
        s.video = x.getString("video");
        s.title = x.optString("title");
        s.ms = x.getLong("ms");
        s.words = x.getInt("words");
        try { table().save(s); }
        catch (RuntimeException e) { throw new LocalServer.Refused("The stats couldn't save the time in Watch. (" + e.getMessage() + ")"); }
    }

    @Override
    public JSONObject stats() throws LocalServer.Refused, JSONException {
        int week = (int) LocalDate.now().with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY)).toEpochDay();
        JSONArray days = new JSONArray(), known = new JSONArray();
        JSONObject rates = new JSONObject();
        Watched w;
        try {
            for (Day d : table().days(LONGEST)) days.put(new JSONObject().put("day", d.day).put("n", d.n).put("ms", d.ms));
            for (Rate r : table().rates(week)) rates.put(r.tab, new JSONObject().put("n", r.n).put("again", r.again));
            for (Known k : table().known()) known.put(new JSONObject().put("day", k.day).put("count", k.count));
            w = table().watched();
        } catch (RuntimeException e) {
            throw new LocalServer.Refused("The stats couldn't be read. (" + e.getMessage() + ")");
        }
        return new JSONObject().put("today", today()).put("week", week).put("days", days).put("rates", rates).put("known", known)
            .put("watch", new JSONObject().put("videos", w.videos).put("ms", w.ms).put("words", w.words));
    }
}
