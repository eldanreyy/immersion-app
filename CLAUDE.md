# Immersion App (Shadowing practice)

A personal app for practicing spoken Japanese by shadowing. It is a full-screen vertical feed, like TikTok: one line of a video per swipe, playing by itself, with speed and repeat, voice recording for comparison, and review in five boxes. Meanings stay hidden until tapped. Watch has the same layout, but each swipe is a whole video, with the Japanese and English under it.

## Structure

- `index.html`: the page.
- `style.css`: styling. Always dark, in a phone-width column.
- `old-design/`: the page before the redesign of 2026-12-27, for reference only.
- `app.js`: all page logic, inside one `{ }` block so nothing is global. Sections are marked `/* ---- name ---- */`.
- `server.py`: local server that serves the page, saves uploads and refreshes the page when code changes. Standard library only.
- `start.bat`: runs `server.py`.
- `android/`: the Android app. It shows the same page, with a Java copy of the server inside it.
  - `src/app/shadowing/LocalServer.java`: the phone's version of `server.py`. `MainActivity.java`: the window, file picker and microphone. `AnkiLink.java`: the connection to the AnkiDroid app, phone only, reached through `/api/anki/…` and not through the `AndroidApp` bridge, which YouTube's player can reach too. `Vocab.java`: finds the word, reading and meaning in a note.
  - `src/app/shadowing/Downloader.java`: runs yt-dlp and ffmpeg from the youtubedl-android library, phone only. Versions and updates go through `/api/ytdlp`; downloads go through the `AndroidApp` bridge, as the user asked. YouTube's player can reach that bridge too, so every call that isn't harmless takes the pass from `/api/pass`. Downloads are in the app's private `videos/<YouTube id>/`: `video.mp4` (480p), `ja.vtt`, `en.vtt` (only ones made by a person) and `info.json`. Clips are cut with ffmpeg, 0.25 s wider on both sides, into the private `clips/` (`.mp4` or `.m4a`, each with a `.json`), and stay when the video is deleted.
  - `src/app/shadowing/Updater.java`: updates the app from GitHub Releases, phone only: looks at the start (at most every six hours) and from Video > Check for updates, asks, downloads with DownloadManager and opens Android's install screen. It only touches its own `updates` folder, never the app's data or AnkiDroid. `UpdateFile.java` gives the install screen the file, in place of androidx's FileProvider.
  - `build.py`: builds `shadowing.apk`. No Gradle: it downloads the libraries in `LIBS` once to `%LOCALAPPDATA%\Android\libs`, checks their SHA-256 and packs them itself. Only for 64-bit ARM phones unless `--abi` says otherwise.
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

Android: `python android/build.py`, then open `android/shadowing.apk` on the phone. Rebuild after changing the page. `--debug` allows inspecting it from `chrome://inspect`. The tools are in `%LOCALAPPDATA%\Android` (`jdk-17` and `Sdk`).

## Cut a release

The app finds updates through the releases on GitHub, so a release reaches every phone.

1. Commit everything. The number of commits gives the version (`1.16`), which is also the APK's version name and, with a `v`, the tag. The version code is the build time, so it always goes up.
2. `python android/build.py --release` builds `android/shadowing-<version>.apk`, signed. It stops if something isn't committed or the key is missing.
3. Run the two commands it prints: `git push`, then `gh release create v<version> …`. `gh` asks for the release notes, which the app shows. Don't mark it as a draft or prerelease, as the app ignores those.

Attach only that one `.apk`. Never delete and remake a release with a version that phones already have. The first version with the updater has to be installed by hand.

## Test

There are no automated tests. Check changes in a browser, including a refresh to confirm that uploads come back.

## Where things are saved

| What | With `server.py` | Without it |
| --- | --- | --- |
| Added sets | `sets/` | `localStorage` |
| Audio | `sets/` | IndexedDB (`shadowing`) |
| Boxes, position, settings, place in Watch | `localStorage` (`shadowing.v1`) | the same |
| Dictionaries | IndexedDB (`shadowing-dict`) | the same |
| Voice recordings | nowhere, lost on refresh | the same |

The Android app works like the `server.py` column, with everything in its private storage. Videos added on the PC reach the phone as a `.zip` in OneDrive that the user picks by hand; boxes and positions don't sync.

Browser storage belongs to the address, so `file://`, Live Server and port 8919 each have their own.

## Boxes

Review uses Leitner boxes, not Anki's algorithm; the user asked for this. `S.box[set][n]` is `[box, day of last answer]`, and `STEP` holds the days between reviews: 1, 2, 4, 8, 16. There are no answer buttons. In "For you", swiping up means "Got it": the line moves up one box, at most once a day, and leaves the feed, because the user doesn't want to scroll back to it. Swiping left means "Again": it goes to box 1 and comes round once more a few swipes later. "In order" is for browsing: only swiping left counts there, and "Go to the next line" works only there, so that lines are never answered by themselves. "For you" shows due lines from the lowest box up, then new lines.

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
- **Watch:** a panel with its own `<video id="film">`, or YouTube's player in an iframe that reports its time through `postMessage`. It is laid out like For you, as the user asked: one video per swipe (`reel` holds the cards, `rat` is the one on screen, `showReel()` opens it at the last one played, `S.seen`), and `play()` starts the video of a card. `#player` is one element that moves into the playing card and must go back to the panel before cards are removed (`closeWatch()` does this). The library (`S.lib`, YouTube videos with their length and subtitle status; `showLib()`) is behind the List button; videos known not to play appear only there. A swipe can't start on YouTube's picture, because its player gets the touches. The library belongs to no set and isn't synced to the phone. A set's own YouTube link (`S.yt`) is only added to it. YouTube shows the video's own subtitles, never the set's script, and doesn't play unless it has Japanese subtitles made by a person; the user asked for this. Both servers fetch them (`/api/youtube/<id>`, `/api/captions`) the way YouTube's Android app does, which can break when YouTube changes something: try a newer `clientVersion` first. `film` is what is open, and `closeWatch()` ends it. It shows every line whatever the filter, with the English always visible, because the user asked for that. YouTube doesn't play from `file://`. On the phone, a downloaded video plays from its file with its saved subtitles, under the same rule about Japanese ones. The app's own buttons work for video files and for YouTube, whose player also keeps its own. `fit()` switches to a large picture in full screen and on low screens, where a video file's buttons lie on the picture. `droid.fullscreen()` turns the phone sideways, as WebView has no full screen by itself.
- **To the phone:** `server.py` packs each added video into one uncompressed `.zip` in the OneDrive folder `Shadowing` (`PUT /api/phone/<id>`), and `unpack()` in `app.js` adds it on the phone through "+". The phone never makes these files, so `LocalServer.java` has no such address. The user chose this over cloud storage that needs a card (Cloudflare R2), and uses YouTube links instead of video files.
- **Vocabs:** phone only. A tab with the words of the user's AnkiDroid deck `VOCABS` (the top-level one; `FOR AKAMONKAI::VOCABS` also exists and is not meant) whose interval is 21 days or more ("mature"). Read only: nothing in AnkiDroid is changed. The words load when the app starts and after five minutes away.
- **Word colors:** phone only, as they need AnkiDroid. `/api/anki/vocab` returns the whole `VOCABS` deck, and `paint()` colors the Japanese text in the feed, Lines and Watch: green is mature, blue is in the deck, red isn't in it. The user wants the text itself in pastel colors with a shadow, each word in a rounded box with an outline and a 50% white fill. Particles and endings stay plain. The Yomitan dictionaries decide what is a word, as the user asked: `cutUp()` takes the longest entry at each place, conjugated or not, and `rank()` then looks it up in the deck. So an expression with its own entry (気になる) is red unless the deck has that expression. Dictionaries of names are left out. This runs after the text is drawn, so for a moment, without a dictionary, and for words it lacks, the older way applies: `forms()` conjugates the deck's words and `droid.wordStarts()` (or `Intl.Segmenter`) finds where words start. The last word list is kept in `localStorage` (`shadowing.vocab`), because AnkiDroid takes about ten seconds.
- **Dictionary:** Yomitan `.zip` files (format 3), added under Video and kept in IndexedDB (`shadowing-dict`) on each device; both servers know nothing about them. Tapping a word in the feed or in Watch opens `#dict`, pauses, and goes on when it closes; without a dictionary, a tap on the text plays or pauses as before. `uninflect()` undoes conjugation, including Kansai forms such as 見てへん and 食べとった; Yomitan's own rules are GPL, so they weren't copied. `rendered()` builds Yomitan's structured content from a list of allowed tags and styles: never use a dictionary's HTML, CSS or links directly. Pictures, kanji dictionaries and the dictionaries' own style sheets aren't supported. Adding Jitendex takes about a minute on the PC and 300 MB.
- **Importing:** the script and its audio are chosen together; `matchAudio()` pairs them. `parseTsv()` accepts Anki TSV exports with a line key or `[sound:…]` times, or rows copied from a shadowing sheet. `.srt` and plain text are not supported.
- **Uploads:** `server.py` checks set ids and file names, writes to a `.part` file first, and supports range requests, which seeking needs. Allowed file types are in `MEDIA_TYPES`.
- **Security:** keep the `127.0.0.1` binding and the `Host` and `Origin` checks.
- **Updates:** Video > Updates lists every git commit. `updates()` in `server.py` makes `updates.js` from `git log`; it isn't a file in the folder. Each commit is a version, named by itself from the number of commits (1.1, 1.2, …), also as the Android app's version name, so never rewrite pushed commits. So write commit messages for the user: a title that says what was added, then a short text in plain English. Commit before running `android/build.py`, or the phone's list misses the newest one.
- The repository on GitHub is public since 2026-12-31, because the app reads its releases without a token. Never commit anything private. Keep `android/signing.jks`, `android/keystore.properties`, APKs and `sets/` out of it: the audio comes from other people's videos and can be large.
