# Manabou

A personal Android app for learning Japanese, also usable in a browser on a PC.

The bar at the bottom has three buttons.

| Button | What it does |
| --- | --- |
| **Home** | Three tabs: VOCABS and LISTENING show the due cards of two AnkiDroid decks, one per screen. SHADOWING is coming soon. |
| **+** | Download a YouTube video, go on with one you have, or look up a word and save it as a Lapis card |
| **Profile** | Your study stats, and Settings behind the gear. |

Practicing videos line by line is in Settings, under Lines and Boxes.

## Install on Android

1. Download the `.apk` from the [newest release](https://github.com/eldanreyy/immersion-app/releases/latest) and open it on the phone (Android 10 or later, 64-bit ARM).
2. Later versions: the app tells you when there is one. To look yourself, open **Profile > gear > Check for updates**.

## Review AnkiDroid cards

1. Install [AnkiDroid](https://ankidroid.org/) and open it once.
2. Open Manabou and tap **Allow** when it asks to use AnkiDroid.
3. Under **Profile > gear > AnkiDroid**, choose a deck for each tab. Decks named VOCABS, LISTENING and SHADOWING are chosen for you.
4. For pictures and sound, tap **Choose the media folder** there and pick `AnkiDroid/collection.media`.

| On a card | |
| --- | --- |
| Double tap | Show the back and play its sound |
| Swipe up | Good |
| Swipe left | Again |
| Swipe right | The tab on the left |

Nothing is rated before you have seen the back. A long card scrolls first. Ratings are saved in AnkiDroid and sync from there.

**If Android doesn't let you pick the folder:** AnkiDroid from the Play Store often keeps its media where other apps can't read it. Copy the `collection.media` folder from Anki on your PC to the phone, for example into Documents, and choose that copy. Copy it again after adding new cards.

Made for the [Lapis](https://github.com/donkuri/lapis) note type. Other note types work too, except for MathJax, LaTeX, text to speech and typed answers.

## Use on a PC

With Python 3 installed, double-click `start.bat`. The AnkiDroid tabs work only on the phone.

## Privacy

There are no analytics and no accounts. Cards, recordings and progress stay on your device. The app goes online only for YouTube videos and subtitles, its font, yt-dlp, and its own updates from GitHub. If you add API keys for AI subtitles, the sound of a video goes to Groq and its lines go to DeepL.

## Development

See [CLAUDE.md](CLAUDE.md) for the structure, how to build the APK, and how to publish a release.
