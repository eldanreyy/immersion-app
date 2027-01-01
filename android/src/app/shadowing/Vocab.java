package app.shadowing;

import java.util.regex.Pattern;
import org.json.JSONException;
import org.json.JSONObject;

/** Picks the word, its reading and its meaning out of an Anki note. Plain Java, so it can be tried on a PC. */
final class Vocab {
    /** What the user calls mature: a card whose interval is at least this many days. */
    static final int MATURE = 21;
    static final String DECK = "VOCABS";
    private static final Pattern WORD = Pattern.compile("expression|word|vocab|target|単語|表現", Pattern.CASE_INSENSITIVE),
        READING = Pattern.compile("reading|kana|furigana|読み", Pattern.CASE_INSENSITIVE),
        MEANING = Pattern.compile("meaning|definition|english|translation|意味", Pattern.CASE_INSENSITIVE),
        // Where mining notes (Lapis) keep a meaning when the main definition is empty.
        GLOSSARY = Pattern.compile("glossary", Pattern.CASE_INSENSITIVE), SELECTION = Pattern.compile("selection.?text", Pattern.CASE_INSENSITIVE),
        OTHER = Pattern.compile("sentence|audio|sound|picture|image|frequency|例文", Pattern.CASE_INSENSITIVE);

    private Vocab() { }

    /** AnkiDroid's search uses the same language as Anki's browser. In a name, these signs have a meaning of their own. */
    static String search(String deck, boolean mature) {
        return "\"deck:" + deck.replaceAll("([\\\\\"*_])", "\\\\$1") + "\"" + (mature ? " prop:ivl>=" + MATURE : "");
    }

    /** Notes with exactly this text in a field. */
    static String field(String name, String text) { return "\"" + name + ":" + text.replaceAll("([\\\\\"*_])", "\\\\$1") + "\""; }

    /** Whether this is the VOCABS deck, also when it is inside another deck. */
    static boolean isDeck(String name) {
        return name.substring(name.lastIndexOf("::") + 2 - (name.contains("::") ? 0 : 1)).trim().equalsIgnoreCase(DECK);
    }

    /** The deck to use, or null. VOCABS itself wins over a deck of that name inside another one ("Exam::VOCABS"), which comes first in the list. */
    static String pick(Iterable<String> decks) {
        String inside = null;
        for (String name : decks) {
            if (name.trim().equalsIgnoreCase(DECK)) return name;
            if (inside == null && isDeck(name)) inside = name;
        }
        return inside;
    }

    /** The place of the field with such a name, or -1. An exact "Expression" wins. */
    private static int find(String[] names, Pattern p, int except) {
        int found = -1;
        for (int i = 0; i < names.length; i++) {
            if (i == except || !p.matcher(names[i]).find() || OTHER.matcher(names[i]).find()) continue;
            if (p.matcher(names[i].trim()).matches()) return i;
            if (found < 0) found = i;
        }
        return found;
    }

    static JSONObject read(String id, String[] names, String fields) throws JSONException {
        String[] f = fields.split("\u001f", -1);
        int reading = find(names, READING, -1), word = find(names, WORD, reading);
        if (word < 0 || word >= f.length || text(f[word]).isEmpty()) word = 0;
        String meaning = "";
        for (Pattern p : new Pattern[] {MEANING, GLOSSARY, SELECTION}) {
            int at = find(names, p, word);
            if (meaning.isEmpty() && at >= 0 && at < f.length) meaning = text(f[at]);
        }
        return new JSONObject().put("id", id).put("word", text(f[word]))
            .put("reading", reading >= 0 && reading < f.length && reading != word ? kana(text(f[reading])) : "")
            .put("meaning", meaning);
    }

    /** Anki writes furigana as " 目指[めざ]す". Only the kana are kept: めざす. */
    static String kana(String t) { return t.replaceAll(" ?[^ \\[\\]]+\\[([^\\]]*)\\]", "$1"); }

    /** A field without its formatting and sounds. Dictionary entries can be very long, so only the start is kept. */
    static String text(String html) {
        String t = html.replaceAll("(?i)<span[^>]*display:\\s*none[^>]*>[^<]*</span>", "").replaceAll("(?is)<(style|script)[^>]*>.*?</\\1>", "").replaceAll("(?i)<rt[^>]*>.*?</rt>|<rp[^>]*>.*?</rp>", "")
            .replaceAll("\\[sound:[^\\]]*\\]", "").replaceAll("(?i)<br\\s*/?>|</(div|p|li|tr)>", "\n").replaceAll("<[^>]*>", "")
            .replace("&nbsp;", " ").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'").replace("&#x27;", "'").replace("&amp;", "&")
            .replaceAll("[ \\t\\r]+", " ").replaceAll("\\s*\\n\\s*", "\n").trim();
        return t.length() > 400 ? t.substring(0, 400) + "…" : t;
    }
}
