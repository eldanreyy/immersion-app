# Manabou

A personal app for learning Japanese from Anki cards, videos and shadowing. It was called Shadowing before; the package name `app.shadowing`, the APK's file name, the OneDrive folder and the storage keys still say so. Never rename those: updates, the AnkiDroid permission and saved data depend on them. The bottom bar has exactly three buttons, as the user asked: Home, Plus and Profile. Home has three tabs at the top: VOCABS and LISTENING review due AnkiDroid cards, one per screen, and SHADOWING is a placeholder ("Shadowing coming soon"). Plus opens a sheet: New video, My videos and Add a word. Watch, which plays videos, is reached only through it. Profile shows the study stats on one scrolling screen, with the gear that opens Settings at the top right. The cards and the stats work only in the Android app.

The older practice feed is still there, under Settings > Practice line by line: tapping a line in Lines, or Start in Boxes, opens it. It is a full-screen vertical feed, like TikTok: one line of a video per swipe, playing by itself, with speed and repeat, voice recording for comparison, and review in five boxes. Meanings stay hidden until tapped. Watch also has one video per swipe, with the video at the top and its subtitles below it like lyrics.

## Structure

- `index.html`: the page.
- `style.css`: styling. Always dark, in a phone-width column.
- `old-design/`: the page before the redesign of 2026-12-27, for reference only.
- `app.js`: all page logic, inside one `{ }` block so nothing is global. Sections are marked `/* ---- name ---- */`.
- `words.js`: cuts subtitles into words and times them, as a worker. `words-test.js` checks it: run `node words-test.js` after changing it.
- `kuromoji/`: kuromoji.js 0.1.2 with its dictionary (17 MB), unchanged from npm. Its license asks that `NOTICE.md` stays with it, also in the APK.
- `server.py`: local server that serves the page, saves uploads and refreshes the page when code changes. Standard library only.
- `start.bat`: runs `server.py`.
- `android/`: the Android app. It shows the same page, with a Java copy of the server inside it.
  - `src/app/shadowing/LocalServer.java`: the phone's version of `server.py`. `MainActivity.java`: the window, file picker and microphone. `AnkiLink.java`: the connection to the AnkiDroid app, phone only: decks, words, due cards, ratings and the media folder. It needs the permission `com.ichi2.anki.permission.READ_WRITE_DATABASE`, asked for when first used, and is reached through `/api/anki/…` and not through the `AndroidApp` bridge, which YouTube's player can reach too. `Vocab.java`: finds the word, reading and meaning in a note.
  - `src/app/shadowing/Downloader.java`: runs yt-dlp and ffmpeg from the youtubedl-android library, phone only. Versions and updates go through `/api/ytdlp`; downloads go through the `AndroidApp` bridge, as the user asked. YouTube's player can reach that bridge too, so every call that isn't harmless takes the pass from `/api/pass`. Downloads are in the app's private `videos/<YouTube id>/`: `video.mp4` (480p), `ja.json3`, `en.json3`, `info.json` and, if generated, `ai.json`. Downloads from before 2027-01-02 have `ja.vtt` and `en.vtt` instead, without `json3` in `info.json`. Clips are cut with ffmpeg, 0.25 s wider on both sides, into the private `clips/` (`.mp4` or `.m4a`, each with a `.json`), and stay when the video is deleted.
  - `src/app/shadowing/Subtitler.java`: makes subtitles for downloaded videos with Groq and DeepL, phone only, and keeps the two API keys. See AI subtitles below. `test/SubtitlerTest.java` checks where long sound is cut; `build.py` runs it with each build.
  - `src/app/shadowing/Updater.java`: updates the app from GitHub Releases, phone only: looks at the start (at most every six hours) and from Settings > Check for updates, asks, downloads with DownloadManager and opens Android's install screen. It only touches its own `updates` folder, never the app's data or AnkiDroid. `UpdateFile.java` gives the install screen the file, in place of androidx's FileProvider.
  - `src/app/shadowing/StudyLog.java`: the log behind the stats, phone only: a Room database, as the user asked.
  - `build.py`: builds `shadowing.apk`. No Gradle: it downloads the libraries in `LIBS` once to `%LOCALAPPDATA%\Android\libs`, checks their SHA-256 and packs them itself. Room's code comes from its annotation processor, which `javac` runs with the jars in `ROOM_TOOLS`; those aren't packed. Room stays at 2.5.2, because newer ones need a newer Kotlin than yt-dlp's library brings. Only for 64-bit ARM phones unless `--abi` says otherwise.
  - `signing.jks` and `keystore.properties` (its password): made by the first build, neither is in git. **Don't delete or replace them, and keep a backup of both off this PC:** without them, updates can't install over the app, and uninstalling erases the user's data on the phone.
- `sets/`: the user's uploads, created on first use. **User data: don't edit or delete it.**
  - `<id>/set.json`: name and lines.
  - `<id>/audio.json`: whether the set uses `episode/` or `clips/`.
  - `.trash/`: sets removed in the app.

A line is `{n, ja, r, note, std, en, s, e, a, img}`: number, Japanese, rating (`Good`, `Fragment` or `Skip`), note, standard Japanese, English, start and end in seconds, clip file name, and picture file name.

## Run

Double-click `start.bat`, or run `python server.py`. It opens http://127.0.0.1:8919/. Saving `style.css` updates the page in place; saving `app.js` or `index.html` reloads it. Restart the server after changing `server.py`.

When testing, keep away from the user's uploads:

```
python server.py --sets <temp folder> --phone <temp folder> --port 8950 --no-browser
```

Android: `python android/build.py`, then open `android/shadowing.apk` on the phone. Rebuild after changing the page. `--debug` allows inspecting it from `chrome://inspect`. Without `--debug`, R8 leaves out unused library code, by the rules in `android/shrink.pro`; a library that finds its classes by name needs a `-keep` there, so check yt-dlp's version in Settings in such a build. Judge speed in a build without `--debug`. The tools are in `%LOCALAPPDATA%\Android` (`jdk-17` and `Sdk`).

## Cut a release

The app finds updates through the releases on GitHub, so a release reaches every phone.

1. Commit everything. The number of commits gives the version (`1.16`), which is also the APK's version name and, with a `v`, the tag. The version code is the build time, so it always goes up.
2. `python android/build.py --release` builds `android/shadowing-<version>.apk`, signed. It stops if something isn't committed or the key is missing.
3. Run the two commands it prints: `git push`, then `gh release create v<version> …`. `gh` asks for the release notes, which the app shows. Don't mark it as a draft or prerelease, as the app ignores those.

Attach only that one `.apk`. Never delete and remake a release with a version that phones already have. The first version with the updater has to be installed by hand.

## Workflow: standing rules from the user

1. **After every change to the app,** build the debug APK, install it on the running emulator and launch it (commands below). If no emulator is running, start it; if that fails, say so and never report the change as tested on it.
2. **After each feature or fix works,** make a local git commit with a clear message (see Updates under "Before adding a feature"). **Never push unless the user says "push".** That covers `gh release create` too, as it publishes.
3. **When the user says "push"** at the end of a session, push to GitHub and make the release APK: all of "Cut a release".

There is no Gradle, so no `gradlew installDebug`; `build.py` does its job. Run this in Git Bash, as PowerShell doesn't find `git` on this PC and the version then becomes a date:

```bash
SDK="$LOCALAPPDATA/Android/Sdk"; APK="$TEMP/manabou-emulator.apk"
"$SDK/emulator/emulator.exe" -avd Medium_Phone_API_37.0    # only if none is running; in the background
"$SDK/platform-tools/adb.exe" -e wait-for-device
python android/build.py --debug --abi x86_64 --out "$APK" &&
"$SDK/platform-tools/adb.exe" -e install -r "$APK" &&
"$SDK/platform-tools/adb.exe" -e shell am start -S -n app.shadowing/.MainActivity
```

- `-e` means the emulator only. Never install this APK on the phone or attach it to a release: it is a debug build for x86_64.
- The emulator's AnkiDroid holds a test collection. Never log it in to the user's AnkiWeb account: test ratings would sync into the real collection.

## Test

Only `words.js` (`node words-test.js`) and the cutting of long sound (in each build) have automated tests. Check changes in a browser, including a refresh to confirm that uploads come back, and in the emulator. Cards need AnkiDroid, so check those in the emulator with its test collection. A browser's simulated 2x screen draws the card's frame at half its size; that isn't a bug of the page.

## Where things are saved

| What | With `server.py` | Without it |
| --- | --- | --- |
| Added sets | `sets/` | `localStorage` |
| Audio | `sets/` | IndexedDB (`shadowing`) |
| Boxes, position, settings, place in Watch | `localStorage` (`shadowing.v1`) | the same |
| Dictionaries | IndexedDB (`shadowing-dict`) | the same |
| Words of each video in Watch | IndexedDB (`shadowing`, keys `words:…`) | the same |
| Voice recordings | nowhere, lost on refresh | the same |
| Stats | only on the phone: the Room database `study.db` | nowhere |
| Generated subtitles | only on the phone: `ai.json` beside the video | nowhere |
| API keys | only on the phone: encrypted in `shared_prefs/keys.xml` | nowhere |

The Android app works like the `server.py` column, with everything in its private storage. Videos added on the PC reach the phone as a `.zip` in OneDrive that the user picks by hand; boxes and positions don't sync.

Browser storage belongs to the address, so `file://`, Live Server and port 8919 each have their own.

## Boxes

This is about the lines of videos. Cards in VOCABS and LISTENING follow AnkiDroid's own schedule.

Review uses Leitner boxes, not Anki's algorithm; the user asked for this. `S.box[set][n]` is `[box, day of last answer]`, and `STEP` holds the days between reviews: 1, 2, 4, 8, 16. There are no answer buttons. In a review (`S.tab` is `you`, opened from Boxes), swiping up means "Got it": the line moves up one box, at most once a day, and leaves the feed, because the user doesn't want to scroll back to it. Swiping left means "Again": it goes to box 1 and comes round once more a few swipes later. In order (`S.tab` is `ep`, opened from Lines) is for browsing: only swiping left counts there, and "Go to the next line" works only there, so that lines are never answered by themselves. A review shows due lines from the lowest box up, then new lines.

## Conventions

- Plain JavaScript with no framework, packages or build step, written compactly, with `$` for `getElementById`. Match the existing style.
- `S` is the saved state; call `persist()` after changing it. `sets` holds all sets (there is no built-in one, so it can be empty and `S.set` is then `''`), `audio` is what is loaded now, and `srv` is true when `server.py` is running.
- Use `textContent` for set and line text.

## Before adding a feature

- **The app must also work without the server:** opened directly as a file, or as a Claude artifact, where `window.claude` provides the database code at the end of `app.js`. Put server features behind `srv`.
- **The phone shows the same page:** check changes at phone width. `droid` in `app.js` is set there. Change `server.py` and `LocalServer.java` together.
- **New page file:** add it to `PAGES` in `server.py`, `LocalServer.java` and `android/build.py`; only listed files are served. For live refresh, also add it to `/api/changed`.
- **Playback:** `playing` is a counter that cancels old playback. Call `stop()` before starting something else, and `clearAudio()` when switching sets.
- **Feed:** `feed` holds the cards, `at` is the one on screen, and `activate()` runs when it changes. Only nearby cards load pictures. The feed must never move by itself while the user listens, unless they turned on "Go to the next line".
- **Watch:** a panel with its own `<video id="film">`, or YouTube's player in an iframe that reports its time through `postMessage`. As in the feed of lines, the user asked for one video per swipe (`reel` holds the cards, `rat` is the one on screen, `showReel()` opens it at the last one played, `S.seen`), and `play()` starts the video of a card. `#player` is one element that moves into the playing card and must go back to the panel before cards are removed (`closeWatch()` does this). The library (`S.lib`, YouTube videos with their length and subtitle status; `showLib()`) is behind the List button; videos that YouTube says can't play appear only there. A swipe can't start on YouTube's picture, because its player gets the touches, nor on the lines, which scroll themselves; it can on the title and the bar. The library belongs to no set and isn't synced to the phone. A set's own YouTube link (`S.yt`) is only added to it. YouTube shows the video's own subtitles, never the set's script: those made by a person first, then auto-generated ones. Every video downloads and plays with or without subtitles, as the user asked on 2027-01-02, in place of the older rule that it needed Japanese ones made by a person. Both servers fetch them (`/api/youtube/<id>`, `/api/captions`) the way YouTube's Android app does, which can break when YouTube changes something: try a newer `clientVersion` first. `film` is what is open, and `closeWatch()` ends it. It shows every line whatever the filter, with the English under it, because the user asked for that; the chip English hides it. YouTube doesn't play from `file://`. On the phone, a downloaded video plays from its file with its saved subtitles. The app's own buttons work for video files and for YouTube, whose player also keeps its own. `fit()` switches to a large picture in full screen and on low screens, where a video file's buttons lie on the picture. `droid.fullscreen()` turns the phone sideways, as WebView has no full screen by itself.
- **Lines in Watch:** the section "the lines in Watch" of `app.js`, as the user asked: like lyrics, the current line in a card, the others faded, and the word being said in white on `#D9382B`. `stepLines()` runs ten times a second and scrolls the list; after scrolling by hand it waits four seconds.
  - kuromoji decides what a word is here, as the user asked, not the Yomitan dictionaries as in the feed and Lines. `cut()` in `words.js` joins endings to their verb (食べていました is one word). Without the worker (opened as a file), the browser's splitter is used, without furigana.
  - The times of words come from YouTube's auto-generated subtitles (`heardAt()`, json3), matched letter by letter with the lines shown. Lines from Whisper use its own word times in the same way, which cuts Japanese anywhere, so they are only hints. Where too little matches, a line's time is spread over its letters. Downloaded videos ask YouTube for them too, the first time they play with internet.
  - Underlined words aren't in VOCABS or have an interval under 21 days. `markNew()` decides this with the deck from `/api/anki/vocab`, and the longest run of words with a card of its own wins. There are no colored boxes here.
  - Words, times and underlines are kept for each video (`words:yt:<id>` or `words:<set id>`). The cut is used until the subtitles change, and the underlines until the deck does (`deckIs`). After changing what `cut()` or `time()` gives, change the key `words:`, or videos already opened keep the old result.
  - A tap on a word of the current line opens the dictionary; a tap anywhere else goes to that line. A long press repeats a line, and another one stops it. Android reports a long press twice, so `press.done` lets only the first one count.
  - The bar: speed (`SPEEDS`), subtitles, previous line, play, next line and Shadow, which only says "coming soon" until shadowing is built. Furigana, English, Clip, Full, List and ⋯ (Regenerate subtitles) are the chips under the title. In full screen only the current line is shown.
- **AI subtitles:** phone only and only for downloaded videos, as the user asked: `Subtitler.java`, and in `app.js` the section "subtitles made with Groq and DeepL". It works through `/api/keys` and `/api/subs/<id>`, not the `AndroidApp` bridge. `d.subs` in the list of downloads says how far it is.
  - After a download, YouTube's subtitles are used if there are any, also auto-generated ones. If there are none, Whisper (`whisper-large-v3`) writes the Japanese and DeepL the English. If YouTube has Japanese, the English is made by a person or YouTube's own translation (`en-ja`, or an automatic `en`). YouTube often refuses that with error 429; then DeepL translates YouTube's lines into `en.json3`. Without a key nothing starts, and Watch says which key is missing.
  - `ai.json` is `{lines: [{s, e, x, en}], words: [[seconds, text], …]}`. It never replaces YouTube's files, so ⋯ can switch between both (`S.ytSubs`). The label AI means Whisper's lines, AI English only DeepL's.
  - The sound is Opus, mono, 16 kHz, 24 kbit/s, about 11 MB per hour. On 2027-01-02 Groq's docs said 25 MB per file on the free plan (100 MB on the paid one), and a table listed 30 minutes of sound per hour and 2 hours per day for this model. So over 24 MB or 25 minutes it goes in parts of about ten minutes, cut at the nearest silence, and a limit only costs the part that failed.
  - What is done so far is in the video's folder `subs/`, until all is done. `subs/go` makes the work go on after the app was closed. Limits (429, DeepL's 456) and a lost connection wait and try again by themselves while the app is open; a refused key or another error stops, and Watch shows the reason with a button.
  - DeepL gets 40 lines at once as separate texts, so that each line has its own translation; `context` carries the lines around them.
  - **API keys:** typed in Settings, kept in `EncryptedSharedPreferences`. The page can only ask whether there is one. Never put a key in the code, a log or a commit: the repository is public.
  - To test without real keys, build a variant with other addresses for `GROQ` and `DEEPL` (`http://127.0.0.1:<port>` with `adb reverse`) and a small server that answers like them. Don't commit that.
- **To the phone:** `server.py` packs each added video into one uncompressed `.zip` in the OneDrive folder `Shadowing` (`PUT /api/phone/<id>`), and `unpack()` in `app.js` adds it on the phone through Settings > Add a script. The phone never makes these files, so `LocalServer.java` has no such address. The user chose this over cloud storage that needs a card (Cloudflare R2), and uses YouTube links instead of video files.
- **Screens:** `panel` is the open one. `HOME` (`cards`) is the home screen, where the phone's Back button ends, and `''` is the feed of lines. `deeper()` keeps one history entry for everything that isn't `HOME`, and `UP` says which screens Back leaves for another one than `HOME` (Settings goes to Profile). Settings is the panel `set`. Lines, Boxes, Add a script (`add`) and Mature words (`vocab`) have no button in the bottom bar; they open from Settings.
- **Tabs of Home:** a tap or a sideways swipe (`turnTab()`) switches them. Swiping left on a card already means Again, and the user wants the card's gestures kept, so on a card only swiping right switches (to the tab on the left). The bar with the tabs, and a screen without a card, take both directions. `inCard()` reports the swipe to the right, unless something in the card can still scroll that way. Each tab keeps its cards, as the user asked: `leaveTab()` puts the queue in `away` and makes its frames invisible, and `enterTab()` brings it back as it was, also with its back open. Then `openCards(true)` asks AnkiDroid in the background.
- **Plus:** the dialog `#plus`, in the section "the Plus button" of `app.js`, with one `data-view` for each view; `showView()` switches them.
  - **New video** fills in the YouTube link from the clipboard. WebView can't read that, so `droid.copiedLink(pass)` does, and it passes on nothing but a YouTube link. `drawNew()` runs with each `readDl()` and opens the video in Watch when it's done, but only while the sheet still shows it. Without the Android app there is no download: the video goes into the library and plays from YouTube.
  - **My videos** lists the downloads (on the PC, what Watch can play). A long press (`held()`) asks, then deletes the file; the place where the user stopped and the entry in the library stay. Thumbnails come from YouTube, so they can be missing offline. `mqdefault` (320 px) is about the size they are shown at. `drawMine()` keeps the pictures it already has, and `content-visibility` draws only the rows on screen.
  - **Add a word** uses `findWords()`, the same search as the popup in Watch, and `PUT /api/anki/add`. `lapis()` fills Expression, ExpressionReading, ExpressionFurigana (Anki's `取[と]り 扱[あつか]い`), MainDefinition (the first dictionary) and Glossary (all of them), in Yomitan's own HTML form, and Sentence only if the user typed one. `AnkiLink.add()` finds the note type Lapis, refuses a word with the same Expression and ExpressionReading in that deck, and moves the new card to `S.decks.vocabs`, because AnkiDroid puts it in the note type's own deck first. If that fails, it deletes the note again.
- **Cards (VOCABS, LISTENING):** phone only. One component for both, in the section "cards from AnkiDroid" of `app.js`; only the deck differs. `/api/anki/next?deck=<id>` gives the deck's counts and the next five cards, `PUT /api/anki/answer` rates one. Double tap shows the back and plays its sounds, swiping up is Good and left is Again. A swipe before the back is shown only shows it, and a card longer than the screen scrolls before swiping up counts. The user asked for all of this.
  - **No gap between cards**, as the user asked: the feed must feel continuous, like TikTok. `cards` is the queue and `face` its first card. The first three (`DRAWN`) are complete, both sides, in frames of their own with pictures and sounds loaded, so a swipe only moves them. Never wait for anything between two cards, and show "Loading…" only when the queue is empty. They are iframes in the one WebView, not WebViews of their own. Don't move a frame in the page, as that reloads it; the order on screen is `z-index`.
  - **Nothing heavy while a card moves.** `still()` waits until no drag or slide (`GLIDE`, 250 ms, also in `style.css`) is running; building cards (`buildSoon()`, one at a time), removing the old one and taking in `refill()`'s answer all wait for it. On Lapis cards with the processor slowed four times, this cut the blocks over 16 ms in five slides from about 30 to 4–8.
  - Don't reuse a frame for another card: a new `srcdoc` can add an entry to the history, which breaks Back. `#p-cards` stays laid out while another screen is open (`visibility`, not `display:none`), or all frames would be drawn again on the way back.
  - Dragging follows the finger once the back is shown: up, the next card comes right behind (`pullCard()`); left, it lies underneath. Less than 70 px springs back. Touches are measured with `screenX/Y`, because the card itself moves, and `touchmove` needs `preventDefault()`, or the browser takes the drag over.
  - Ratings go out in the background, one after the other (`sending`). If one fails, a message says so and the card comes back, as AnkiDroid still has it. `sync()` waits for them.
  - **AnkiDroid decides the order.** `refill()` runs in the background when two cards or fewer wait behind the one on screen. `fill()` keeps the card on screen and the next one, and takes the rest in AnkiDroid's order, so repeats (learning steps) come back in their place and buried cards go. A card rated after the question was asked is left out of that answer (`rated`), or it would show twice.
  - A card's own players are held back until it is on screen (`onScreen()`), and the background behind a card takes the card's color.
  - Its provider catches errors when rating and still reports success, so `AnkiLink.answer()` compares the card's state before and after. The same state shows whether the card was already answered in AnkiDroid.
  - `BUTTON_COUNT` is mapped in `AnkiLink.ease()`: Good is 3 with four buttons, otherwise 2.
  - `QUESTION` and `ANSWER` come without the note type's CSS, so it is read from the Model URI. AnkiDroid's own classes (`mobile android linux js`, `card card1 nightMode night_mode`) must be on the page, because Lapis looks for them.
  - A card runs its own scripts, so it is drawn in an iframe with `sandbox="allow-scripts"` that can't reach the page or the server and only sends messages. Never add `allow-same-origin`. `inCard()` is turned into text and runs in there. Such a frame gets no cookies, so its pictures come from `/anki/<random key>/<file>`, the only address that works without the key cookie.
  - `[sound:…]` also appears inside Lapis's scripts, so what replaces it may not contain `'`, a backtick, `$` or `\`.
  - Not supported: MathJax, LaTeX, text to speech, typing the answer, and AnkiDroid's JavaScript API.
- **Stats (Profile):** phone only, in the section "stats" of `app.js`. AnkiDroid's API has no review history, so `StudyLog.java` logs it from 2027-01-01 on. Only the known words use the user's whole Anki history.
  - Tables: `review` (one row for each rating: time, day, tab, deck, card id, ease, ms), `session` (one for each video opened in Watch: start, video, title, ms played, words added) and `known` (mature cards, one row a day, the last count wins). **User data, and nothing can rebuild it:** to change a table, raise the version and write a migration, never `fallbackToDestructiveMigration()`. Room refuses the main thread, so use it only on the server's threads.
  - `AnkiLink.answer()` logs a rating after AnkiDroid took it. If only the log fails, the page must not show the rating as failed, so it answers `unlogged`.
  - `GET /api/stats` gives everything from the log, and the page draws that first. The cards still due (`/api/anki/decks`) and the known words (`/api/anki/known`) come from AnkiDroid and follow.
  - `/api/anki/known` counts cards with `"deck:VOCABS" prop:ivl>=21` through AnkiDroid's `/cards` address and saves the day's count. It runs after the word list at the start, and when Profile opens. "+X this week" compares with the last count before Monday; until there is one, with the oldest count ("since 1 January").
  - Days end at midnight, not at 4 o'clock like Anki's. Weeks start on Monday. The streak needs one rating a day, and today doesn't break it yet. Minutes today are for cards only, at most a minute for each, as in Anki; the table keeps the real time.
  - Watch counts only the time a video really plays, at any speed. `logWatch()` sends the session every 30 seconds, when it ends and when the app is left; the same `start` is the same session. Under 10 seconds nothing is saved, as that is only swiping past. A clip counts for its video. Words added from videos are the ones saved with Plus while a video is open in Watch; the popup's Add to VOCABS counts there too.
  - In the heatmap, more reviews are a darker blue, as the user asked, although the page is dark; days without reviews are gray. The accent is `--sky` (`#8EC5F0`).
- **Sync with AnkiWeb:** phone only, in the section "sync with AnkiWeb" of `app.js`. AnkiDroid does the sync: `PUT /api/anki/sync` makes `AnkiLink.sync()` start its activity `com.ichi2.anki.IntentHandler` with the action `com.ichi2.anki.DO_SYNC`. AnkiDroid comes to the front for a moment and closes itself. Don't add `FLAG_ACTIVITY_NEW_TASK`: without it, AnkiDroid opens on top of this app, and closing leads back here.
  - One icon, `#syncBtn`, at the top right of VOCABS, LISTENING and SHADOWING, without text or badge, as the user asked: pastel blue (`#8EC5F0`) with unsynced ratings, white without. The icon is 36 px in a round dark touch area of 52 px, as the user asked.
  - `S.unsynced` counts the ratings and added words since the last request and `S.syncAt` is the time of that request. `sync()` runs by itself on "No cards due" and when leaving one of the three tabs, if there are unsynced ratings. `sync(true)` is a tap, which syncs even when the icon is white.
  - White means that AnkiDroid took the request, not that the sync worked: AnkiDroid never reports back, for example when it is offline or logged out.
  - `SYNC_GAP` is 5 minutes, as the user asked and AnkiDroid's wiki says. AnkiDroid 2.25.3 itself refuses only within 2 minutes (`INTENT_SYNC_MIN_INTERVAL`). Too soon, nothing is sent, the icon stays blue, and the next trigger tries again. There is no timer.
- **Pictures and sounds of cards:** AnkiDroid's API only gives their names, not the files. So the user chooses the folder once, under Settings > AnkiDroid, in Android's folder picker; the app gets read access to that folder only. This works when AnkiDroid keeps its collection in `AnkiDroid/` on the phone's storage. AnkiDroid from the Play Store, newly installed on Android 11 or later, keeps it in `Android/data`, which Android closes to other apps: then the user copies `collection.media` from Anki on the PC to the phone and chooses the copy.
- **Decks:** `S.decks` holds the deck of each tab as `{id, name}`, chosen under Settings > AnkiDroid. At first it is the top-level deck with the tab's own name. SHADOWING's deck isn't used yet. Words added with Plus or from the dictionary popup go to `S.decks.vocabs`, as the user asked.
- **Privacy:** no analytics or tracking of any kind. Cards stay on the phone. With the user's own keys, the sound of a video goes to Groq and its lines go to DeepL.
- **Screen and start:** `fastScreen()` in `MainActivity.java` asks for the highest refresh rate. There is no baseline profile on purpose: in the emulator, compiling the whole app ahead of time didn't make it start faster, as nearly all the work is in WebView.
- **Vocabs list:** phone only. A screen, opened with Settings > Mature words, with the words of the user's AnkiDroid deck `VOCABS` (the top-level one; `FOR AKAMONKAI::VOCABS` also exists and is not meant) whose interval is 21 days or more ("mature"). This list changes nothing in AnkiDroid. The words load when the app starts and after five minutes away.
- **Word colors:** phone only, as they need AnkiDroid. `/api/anki/vocab` returns the whole `VOCABS` deck, and `paint()` colors the Japanese text in the feed and Lines (Watch underlines instead): green is mature, blue is in the deck, red isn't in it. The user wants the text itself in pastel colors with a shadow, each word in a rounded box with an outline and a 50% white fill. Particles and endings stay plain. The Yomitan dictionaries decide what is a word, as the user asked: `cutUp()` takes the longest entry at each place, conjugated or not, and `rank()` then looks it up in the deck. So an expression with its own entry (気になる) is red unless the deck has that expression. Dictionaries of names are left out. This runs after the text is drawn, so for a moment, without a dictionary, and for words it lacks, the older way applies: `forms()` conjugates the deck's words and `droid.wordStarts()` (or `Intl.Segmenter`) finds where words start. The last word list is kept in `localStorage` (`shadowing.vocab`), because AnkiDroid takes about ten seconds.
- **Dictionary:** Yomitan `.zip` files (format 3), added under Settings and kept in IndexedDB (`shadowing-dict`) on each device; both servers know nothing about them. Tapping a word in the feed or in Watch opens `#dict`, pauses, and goes on when it closes; without a dictionary, a tap on the text plays or pauses as before, or goes to the line in Watch. On the phone each entry has Add to VOCABS (`savable()`, `saveWord()`), with the line as the Sentence. `uninflect()` undoes conjugation, including Kansai forms such as 見てへん and 食べとった; Yomitan's own rules are GPL, so they weren't copied. `rendered()` builds Yomitan's structured content from a list of allowed tags and styles: never use a dictionary's HTML, CSS or links directly. Pictures, kanji dictionaries and the dictionaries' own style sheets aren't supported. Adding Jitendex takes about a minute on the PC and 300 MB.
- **Importing:** the script and its audio are chosen together; `matchAudio()` pairs them. `parseTsv()` accepts Anki TSV exports with a line key or `[sound:…]` times, or rows copied from a shadowing sheet. `.srt` and plain text are not supported.
- **Uploads:** `server.py` checks set ids and file names, writes to a `.part` file first, and supports range requests, which seeking needs. Allowed file types are in `MEDIA_TYPES`.
- **Security:** keep the `127.0.0.1` binding and the `Host` and `Origin` checks.
- **Updates:** Settings > Updates lists every git commit. `updates()` in `server.py` makes `updates.js` from `git log`; it isn't a file in the folder. Each commit is a version, named by itself from the number of commits (1.1, 1.2, …), also as the Android app's version name, so never rewrite pushed commits. So write commit messages for the user: a title that says what was added, then a short text in plain English. Commit before running `android/build.py`, or the phone's list misses the newest one.
- The repository on GitHub is public since 2026-12-31, because the app reads its releases without a token. Never commit anything private. Keep `android/signing.jks`, `android/keystore.properties`, APKs and `sets/` out of it: the audio comes from other people's videos and can be large.
