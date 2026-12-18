# 日本語 会話 — Japanese A1 conversation tutor

A small local app built from `japanese_a1_conversation_practice_pack.md`. It practises
back-and-forth conversation: one question at a time from the pack's 200-question bank, your
answer (voice or typing), a natural reply, at most two corrections in English, then a related
follow-up or an invitation for you to ask the tutor something back.

No account, no server, no internet needed (speech recognition in Chrome does use the network).
Everything is plain HTML/CSS/JS.

## Start it

### Windows desktop app: `JapaneseTutor.exe` (16 MB, no Python needed)

- Double-click **`JapaneseTutor.exe`** in the app folder (also built at `build/dist/JapaneseTutor.exe`).
  It starts the same local server and opens the app in a chromeless Edge (or Chrome) **app
  window** with its own profile — its own taskbar icon, no address bar, progress saved in that
  profile (`%LOCALAPPDATA%\JapaneseTutor\profile-edge`).
- While the app window is open it is *also* the phone server (the start screen shows the QR code
  and LAN addresses). **Closing the window stops the server** a few seconds later — keep the
  window open if a phone is using it. A second double-click just opens another window.
- HTTPS certificate for the phone mic is created on first run in `%LOCALAPPDATA%\JapaneseTutor\certs`.
- If neither Edge nor Chrome is installed, the default browser is used and a small keep-alive
  window offers a Quit button.
- If Windows Firewall asks on first run, allow it on **Private** networks, otherwise the phone
  cannot reach the PC.
- Rebuild after changing the web files: `tools\build_exe.cmd` (creates a Python 3.11 build venv
  under `build/` with PyInstaller, qrcode and cryptography, then copies the exe to the root).

### From source / console launcher

- Double-click **`Start Japanese Tutor.cmd`**. It runs `python serve.py`, which:
  - serves the app to this PC at `http://127.0.0.1:8770/index.html` and opens your browser;
  - serves it to **phones on the same Wi-Fi** at `http://<lan-ip>:8770/index.html` (typing, audio,
    everything except the mic) and at `https://<lan-ip>:8771/index.html` (adds the 🎤 microphone —
    the certificate is self-signed, so the phone shows a "not private" warning → Advanced → Continue);
  - prints the addresses in its console window (keep it open; closing it stops the server) and
    shows a **QR code on the PC start screen** ("Open on your phone" panel) so you can scan it.
- Or just double-click **`index.html`** — same app, but no phone panel and the mic may be blocked
  on `file://`.
- If Windows Firewall asks on first run, allow Python on **Private** networks, otherwise the
  phone cannot reach the PC.
- Deep link straight into a mode: `index.html#mode=travel` (`guided`, `listening`, `school`,
  `free`, `travel`, `review`).
- Progress is stored per browser origin, so the PC and the phone keep separate progress —
  move it with **Export / Import** in the Progress panel.
- **Install it like an app on the phone (no APK needed):** open the `https://…:8771` address in
  Chrome and choose *Install app* / *Add to Home screen* (on iPhone: Share → *Add to Home
  Screen*). It gets its own icon and opens without browser bars. (A native `.apk` would need a
  WebView wrapper with its own Japanese TTS/STT bridge — WebView has no Web Speech API — and the
  Android SDK, which is not installed on this PC.)

### Android app: `JapaneseTutor.apk` (no server, works anywhere)

- Copy `JapaneseTutor.apk` to the phone (or download it from GitHub Releases) and open it —
  Android will ask you to allow installing from this source (it is debug-signed, so Play
  Protect may warn; choose *install anyway*).
- It is a self-contained WebView app: the whole web app is bundled inside (`assets/`), it runs
  fully offline on the phone, progress is stored on the phone, and there is **no PC or Wi-Fi
  server involved**. The start-screen phone/QR panel is hidden automatically.
- Audio and the microphone use native Android services through two tiny bridges in
  `android/src/.../MainActivity.java`: `AndroidTTS` (TextToSpeech, ja-JP) and `AndroidSTT`
  (SpeechRecognizer, ja-JP). Android WebView has no Web Speech API, so without these there would
  be no sound and no mic. TTS needs the phone's Japanese voice data; speech recognition may need
  a network connection (or offline Japanese speech in the keyboard's voice settings).
- Rebuild: `python tools/build_apk.py` — needs the Android SDK (`platforms;android-34`,
  `build-tools;34.0.0`; `sdkmanager` from cmdline-tools) and JDK 17. No Gradle required: the
  script runs aapt2 → javac → d8 → zipalign → apksigner (debug key in `android/debug.keystore`).
- Known limit: not yet tested on a physical phone (none was connected during the build); the APK
  verifies with apksigner (v2/v3) and its manifest/dex/assets were checked statically.

## Settings, themes and voice

- **Settings** is its own panel: the ⚙ Settings button in the header opens it in the drawer
  (Progress, Reference and Goals are separate tabs of the same drawer — one panel at a time).
- **Theme**: Light (default, warm paper) / Dark / Match system. Saved with your settings.
- **Neural voice (much better TTS)**: the local server speaks with Microsoft's neural voice
  `ja-JP-NanamiNeural` via `edge-tts` (`/api/tts`), so the tutor sounds natural instead of the
  robotic Windows SAPI voice. It needs internet; without the server or offline it falls back to
  the browser voice (or Android's native TextToSpeech in the APK). Settings → Voice engine lets
  you force the system voice.
- **Home button** 🏠 slides the chat away and returns to the start screen (with an animation).

## Local AI conversation (Qwen3.5-4B on your PC)

- New mode **「AI かいわ」 AI conversation** (grey-purple card): speak or type freely and a local
  LLM answers in simple Japanese with kana + English and at most one correction per turn.
- The model is **Qwen3.5-4B, Q4_K_M** (2.6 GB GGUF from `unsloth/Qwen3.5-4B-GGUF`), run by
  `llama-server` (llama.cpp b13413, Vulkan build offloading to the GPU). It was chosen because
  Spark-X2.6-4B is only trained on English + Chinese, not Japanese.
- `tools/setup_ai.py` downloads llama.cpp and the model into `ai/` (`ai/` is git-ignored). When
  `ai/llama/llama-server.exe` and a `.gguf` in `ai/models/` exist, the exe (and `serve.py`)
  start `llama-server` on 127.0.0.1:8088 automatically and stop it on exit. `serve.py` exposes
  `/api/capabilities` (tts / ai availability) and `/api/ai` (proxies to the model with a JSON
  response contract: reply_jp, reply_kana, reply_en, correction_you/better/why).

## What is inside

| File | Purpose |
|---|---|
| `index.html` | App shell (also a web-app manifest link + theme colour for phones) |
| `styles.css` | Warm paper theme, responsive down to phone width, safe-area and `100dvh` handling |
| `app.js` | Session flow, modes, progress tracking, TTS/STT, drawers, "Open on your phone" panel |
| `engine.js` | The offline tutor brain: question classification, answer analysis, grammar checks, follow-ups, persona answers (no DOM) |
| `data.js` | Generated from the pack — 200 questions, 100 vocab items, 22 phrases, 12 strategies, 14 patterns, 7 verb forms, 5 grammar notes, milestones |
| `serve.py` | LAN server: static files + `/api/info` + `/qr.svg` + `/api/bye`, optional HTTPS with a self-signed cert in `certs/`, opens the PC browser, detects an already-running instance, close-watchdog for the exe |
| `tutor_app.py`, `app.ico` | Desktop entry point for the `.exe`: starts the server, opens a chromeless Edge/Chrome app window in its own profile, falls back to the default browser + keep-alive window |
| `android/` | Android wrapper: `AndroidManifest.xml`, `res/`, and `src/.../MainActivity.java` (WebView + native TTS/STT bridges) |
| `tools/build_apk.py` | Builds `JapaneseTutor.apk` without Gradle (aapt2, javac, d8, zipalign, apksigner) |
| `tools/setup_ai.py` | Downloads the optional local-AI kit (llama.cpp + Qwen3.5-4B Q4_K_M) into `ai/` |
| `JapaneseTutor.exe` | Built onefile Windows app (copy of `build/dist/JapaneseTutor.exe`, 16 MB) |
| `tools/build_exe.cmd` | Rebuilds `JapaneseTutor.exe` with PyInstaller (venv under `build/venv311`) |
| `manifest.json`, `icon-192.png`, `icon-512.png` | Home-screen install metadata and icon |
| `tools/build_data.py` | Re-generates `data.js` from the markdown pack |
| `tools/test_engine.js` | Node tests for the engine (`node tools/test_engine.js`) |

## Modes

- **Guided** — Japanese on screen; kana reading and English appear after you answer.
- **Listening first** — text hidden; hear the audio (or use `▶ もういちど`), then answer. Text and
  reading are revealed afterwards.
- **School introduction** — opens with a self-introduction task (checked against a checklist:
  greeting, name, age, New Zealand, school, hobbies, family, studying Japanese, closing), then
  school / family / hobbies questions.
- **Free conversation** — any topic, one question at a time.
- **Travel practice** — directions, stations, shops, restaurants, prices, recommendations.
- **Review mistakes** — only questions you got wrong, needed help with, or haven't answered
  cleanly yet. (The Progress drawer's *Needs another look* list has a one-tap **Practise these
  now** that starts a review session scoped to exactly those questions.)

## Coaching

- The start screen shows a **day streak** and a **Today** plan (review your shaky questions,
  a listening session, and your next milestone) — tap any of them to start.
- **Show questions in: Kanji + kana / Kana first** (settings card) flips every question to kana
  with the kanji underneath; each question card also has a `かなで` / `かんじで` button to flip
  on the spot.
- The **Goals** (milestones) drawer now tracks all five pack milestones live from what you've
  practised — name/age/school/… coverage, strong school topics, questions asked back,
  clarifying-question reps, and travel-question reps. Status is a proxy, not a fluency test.

## How the offline tutor behaves

- Questions come from the bank (IDs 001–200, text untouched from the pack) with a priority
  order: first meetings → school → family → hobbies → friends → clarifying → travel → …
  New questions are mixed with review (~70/30 by default, adjustable on the start screen).
- **Grammar checks** are rule-based and each one is traceable to the pack: です after ません,
  は/を with わかる, を + 好き, 待ってお願いします, 英語はお願いします, dictionary form + ます,
  dictionary form + たい, casual endings (だ / plain verb / plain adjective), 私は名前は…,
  and が with 話せます. Maximum two fixes per turn, each shown as *You said / More natural / Why*.
- **Answer interpretation**: yes/no polarity, wh-answer expectations (age needs 歳, origin needs
  から, price needs 円…), choice questions need one of the two options — plus gentle tips when
  something expected is missing. A yes/no answer to a wh-question is flagged with a model frame.
- **English or romaji answers** are not graded — the tutor says あ、英語ですね and shows a model
  answer frame so you can retry in Japanese. A bare number gets turned into a model sentence.
- **Follow-ups** prefer bank questions linked to the topic you just mentioned (chess → 趣味 / ゲーム,
  family → 何人, ニュージーランド → どこに住んでいますか…), then a small set of controlled probes
  (どうしてですか、いつからですか、だれとしますか…), then another question from the same topic.
- **Ask me a question** comes up every four answers: it suggests three questions, accepts anything
  you type that it can match to the bank, and answers as さくら (25, Tokyo, Japanese teacher, cat
  named モモ). If it can't answer reliably it says so instead of inventing something.
- **わかりません ladder**: 1) repeats slowly + kana reading, 2) shows a model answer frame,
  3) "let's say it together". Looking at reading/English before answering marks the attempt as
  assisted, so confidence can't jump to "Strong" from one helped answer.
- **Progress**: per-question exposure, clean answers, fixes by rule, times helped, confidence
  0–5. Confidence only rises on clean unassisted answers, and "Strong" needs repeated success.
  Stored in `localStorage`; export/import as JSON from the Progress drawer. Totals and session
  history included.

## Audio and microphone

- Audio uses the browser's speech synthesis with a `ja-JP` voice (on this machine: Microsoft
  Haruka; on a phone it uses the phone's Japanese TTS — install one if none is present). Speed
  slider on the start screen; `🐢 ゆっくり` replays at 0.6×. If no Japanese voice is installed the
  app says so: Windows → Settings → Time & language → Speech → Add voices → 日本語 (Japanese).
- The mic button uses `SpeechRecognition` (`ja-JP`). The recognised text is placed in the input
  box rather than sent automatically, so you can see and fix recognition mistakes before
  pressing おくる. Recognition errors and permission problems are reported in plain language.
- **On a phone**: open the `https://<lan-ip>:8771` address (accept the certificate warning) —
  browsers only allow the microphone on secure origins, so the `http://…:8770` address is
  typing-only. Android Chrome supports speech recognition; iOS Safari's support is patchy, so on
  an iPhone expect typing/audio to work and the mic to be unreliable.
- Pronunciation and pitch accent are **not** graded — there is no reliable assessment here.

## Changing the content pack

`data.js` is generated; don't hand-edit it. Edit the markdown pack, then:

```
python tools/build_data.py path/to/japanese_a1_conversation_practice_pack.md data.js
node tools/test_engine.js
```

The build script asserts the pack's own counts (200 questions in ten 20-question blocks, 100
vocab items, 22 phrases, 12 strategies, 14 patterns, 7 verb forms, 7 endings, 5 grammar notes).

## Known limits

- The offline engine checks grammar and answer shape, not deep meaning. An answer that is
  grammatical but off-topic can still pass as a short answer; the model-answer hints and review
  queue soften that, but a real LLM would judge relevance better.
- Ask-me-a-question answers exist for 106 of the 200 questions; the rest get an honest
  "I can't answer that one reliably".
- Speech recognition quality depends on the browser; voice input needs Chrome/Edge with network
  access for the recognition service.
- The phone layout and LAN serving were tested with a 390×844 mobile viewport on the PC and by
  fetching the pages from the LAN/HTTPS addresses; no physical phone was available, so a real
  device's microphone and Japanese TTS voice are untested. The HTTPS certificate in `certs/` is
  generated on first run and is self-signed (delete the folder to regenerate).

## License

MIT — see [LICENSE](LICENSE).
