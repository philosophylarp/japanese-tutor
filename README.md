# 日本語 会話

A Japanese practice app for building listening comprehension and everyday conversation skills. It has a set of 200 questions, with English translations, readings and audio to help you work through them.

## What you can practise

- **Listening first** — Hear a question and type what you think it means. After answering, tap individual words to hear their pronunciation and see their meanings.
- **Guess the meaning** — Read Japanese and work out the English translation.
- **Reply in Japanese** — Practise answering questions by typing or speaking.
- **Daily practice** — Work through a short listening session, repeat sentences aloud and recall words.
- **Learn** — Look up useful phrases, vocabulary, kanji and grammar patterns. Readings are shown alongside kanji, and you can turn on romaji.
- **Review** — Track progress and revisit questions you found difficult. Listening practice follows topics in order and brings back material when a review is due.

The Android app also has an optional daily reminder. Set the time in Settings.

## Download

Get the latest files from [Releases](https://github.com/philosophylarp/japanese-tutor/releases).

| Platform | File | How to open |
| --- | --- | --- |
| Android | `JapaneseTutor.apk` | Open the downloaded file on your phone. Android may ask you to allow app installation from the app you downloaded it with. |
| Windows | `JapaneseTutor.exe` | Open the downloaded file. The app launches in an Edge or Chrome app window. |

Your progress is saved on the device you use. The core exercises work without an account or a server. Japanese audio depends on the voices installed on your device. Speech recognition may require an internet connection.

## Running from source

Open `index.html` in a browser, or run `python serve.py` to start the local server. The server also lets devices on the same Wi-Fi open the web version.

- `app.js` contains the screens, practice flow and progress tracking.
- `engine.js` handles answer analysis and follow-up questions.
- `data.js` contains the practice material generated from the pack in `content/`.
- `android/` contains the Android app and its notification, speech and audio features.

## Building

- Windows — Run `tools\build_exe.cmd`. The build uses Python 3.11 and PyInstaller.
- Android — Run `python tools/build_apk.py`. You need a JDK and the Android SDK with platform 34 and build tools 34.0.0.
- Content — Edit the Markdown pack in `content/`, then run `python tools/build_data.py` with the pack and output paths. The listening word explanations can be regenerated with `tools/build_listening_words.py`, which uses fugashi and unidic-lite.

An optional local model can be set up for AI conversation on Windows with `tools/setup_ai.py`. The model files are downloaded separately and are not included in the app downloads.
