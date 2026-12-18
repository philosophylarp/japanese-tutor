# 日本語 会話 — Japanese A1 Conversation Tutor · Full project handoff (for ChatGPT)

This file explains **everything** about the project so another AI (or a new developer) can
understand it, change it, rebuild it, and debug the phone app. Last updated 2026-12-18.

Owner: GitHub user **philosophylarp** (repo is **private** by default):
https://github.com/philosophylarp/japanese-tutor

---

## 1. What it is

A Japanese beginner (CEFR A1) conversation-practice app built from a 200-question content pack
(`content/japanese_a1_conversation_practice_pack.md`). The learner is an English speaker in New
Zealand who can read hiragana, knows some kanji, wants practical conversation for a Japan trip
(April 2027) and prefers kana over romaji. No romaji is used anywhere in the UI.

Three delivery shapes, from one codebase:

| Shape | How it runs | Status |
|---|---|---|
| **Web app** (`index.html` + `app.js` + `engine.js` + `data.js` + `styles.css`) | Any browser; also served by `serve.py` over LAN (PC: http://127.0.0.1:8770, phone: https://<lan-ip>:8771 so the mic works) | Works |
| **Windows exe** `JapaneseTutor.exe` (PyInstaller onefile, windowed) | Starts `serve.py` in-process and opens the app in a chromeless **Edge/Chrome app window** with its own browser profile. Also starts the optional local LLM (`llama-server`) | Works on the owner's PC |
| **Android APK** `JapaneseTutor.apk` (WebView shell, debug-signed, 124 KB) | The same web app bundled in `assets/` inside a WebView with native TTS/STT bridges. Fully offline (no PC needed) | Installs and renders, but **the owner reports "phone app is not working" — see §9** |

**Local AI (optional, PC only so far):** `llama-server` (llama.cpp) + **Qwen3.5-4B Q4_K_M** GGUF run
on the PC; the app talks to it through `serve.py` (`/api/ai`). Gives an "AI かいわ / AI conversation"
mode: free speaking practice where the model replies in simple Japanese with kana + English and
at most one correction per turn.

---

## 2. Files (project root `C:\Users\philo\Documents\JapaneseStudy\JapaneseTutor`)

| Path | What it is |
|---|---|
| `index.html` | App shell: header (⚙ Settings · Progress · Reference · New), start screen (`#screen-start`), chat screen (`#screen-chat`), drawer (`#drawer`), scrim, toast. Loads `data.js` → `engine.js` → `app.js`. |
| `styles.css` | "Warm paper" light theme + **dark theme** (`html[data-theme="dark"]` overrides CSS vars `--bg --paper --ink --ink-2 --muted --line --line-2 --accent --accent-2 --accent-soft --ok --warn`), all layout, animations (`leaving`, `entering`), settings panel, `.gl` hover-gloss underline, mobile media queries (≤760px). |
| `app.js` | All UI + session logic (~1,700 lines, one IIFE). See §4. |
| `engine.js` | Pure, DOM-free **offline tutor brain** (~700 lines), exposes `window.JTE` — see §5. |
| `data.js` | **Generated** from the pack by `tools/build_data.py` (`window.JT_DATA`): 200 questions (ids 001–200, `category`, `jap`, `reading`, `english`, `level` A1/A1_stretch, `skills`), 100 vocab, 22 phrases, 12 strategies, 14 patterns, 7 verb-form rows, 5 grammar notes, 5 milestones, intro template (`intro.full` / `intro.reading`). Do not hand-edit. |
| `serve.py` | Local server (stdlib): HTTP 0.0.0.0:8770 + HTTPS 0.0.0.0:8771 (self-signed cert in `certs/`, generated with `cryptography`), `/api/info`, `/api/capabilities`, `/api/tts` (edge-tts neural voice), `/api/ai` (proxy to llama.cpp), `/qr.svg` (SVG QR of LAN URL), `/api/bye` (pagehide beacon from the app window), single-instance detection, starts/stops `llama-server` automatically. |
| `tutor_app.py` | Entry point of the **exe**: starts servers, opens an Edge/Chrome `--app` window with its own profile `%LOCALAPPDATA%\JapaneseTutor\profile-edge` (fallback: default browser + a tkinter "Quit" window), spawns/terminates `llama-server`, and exits ~5 s after the window sends `/api/bye` (watchdog in `serve.py`; a reload cancels it by hitting `/index.html`). |
| `android/` | Android project: `AndroidManifest.xml` (package `com.philosophylarp.japanesetutor`, minSdk 24, target 34, permissions RECORD_AUDIO + INTERNET, label 日本語 会話, `@style/AppTheme`), `res/values/{strings,styles}.xml`, `res/mipmap-*/ic_launcher.png`, `src/com/philosophylarp/japanesetutor/MainActivity.java`. |
| `tools/build_apk.py` | Gradle-free APK build: copies web files into `build/apk/assets`, `aapt2 compile/link`, `javac -encoding UTF-8 -source 11 -target 11 -classpath android.jar`, `d8`, adds `classes.dex` to the APK with zipfile, `zipalign`, `apksigner` (debug keystore `android/debug.keystore`). Needs Android SDK `platforms;android-34` + `build-tools;34.0.0` (installed at `%LOCALAPPDATA%\Android\Sdk`), JDK 17 (`JAVA_HOME`), Python. |
| `tools/build_exe.cmd` | PyInstaller build (venv at `build/venv311`, Python 3.11): `pyinstaller --onefile --windowed --name JapaneseTutor --icon app.ico --add-data` for index.html/styles.css/app.js/engine.js/data.js/manifest.json/icon-*.png `--hidden-import tkinter --hidden-import qrcode.image.svg`; MUST use absolute paths (relative paths resolve against `--specpath build`). Output copied to root `JapaneseTutor.exe` (18.3 MB). venv311 also has `qrcode`, `cryptography`, `edge-tts` (pure-Python + aiohttp deps). |
| `tools/build_data.py` | Parse the markdown pack → `data.js` (asserts counts: 200 questions etc.). Usage `python tools/build_data.py <pack.md> data.js`. |
| `tools/test_engine.js` | Node test harness for `engine.js` — 73 assertions, run `node tools/test_engine.js`. |
| `tools/setup_ai.py` | Downloads `llama-b13413-bin-win-vulkan-x64.zip` → `ai/llama/` and `Qwen3.5-4B-Q4_K_M.gguf` → `ai/models/` (2.6 GB). |
| `content/japanese_a1_conversation_practice_pack.md` | The original source pack (1–13 sections). |
| `README.md`, `LICENSE` (MIT), `.gitignore` (ignores `build/ certs/ ai/ *.exe *.apk android/debug.keystore *.idsig`), `.github/workflows/tests.yml` (node tests + `node --check`). |
| `ai/` (git-ignored) | `ai/llama/llama-server.exe` (+ DLLs, llama.cpp b13413 Vulkan x64) and `ai/models/Qwen3.5-4B-Q4_K_M.gguf` (2.74 GB). Also reachable at `%LOCALAPPDATA%\JapaneseTutor\ai` via a **junction** so the exe copy on the Desktop finds it. |
| Desktop | `C:\Users\philo\Desktop\JapaneseTutor.exe` (copy of the exe; running from there right now). |
| App data | `%LOCALAPPDATA%\JapaneseTutor\` → `certs/` (self-signed HTTPS cert), `profile-edge/` (Edge app-window profile: **localStorage progress lives here**), `ai` (junction). |

Git: branch `main`, latest commit `c2f2076`. `gh` CLI installed at `C:\Program Files\GitHub CLI\gh.exe`,
logged in as `philosophylarp` (keyring, `gh auth setup-git` done). Release **v1.0.0** carries assets
`JapaneseTutor.exe` and `JapaneseTutor.apk`.

---

## 3. How the web app is structured (app.js)

Single IIFE. Globals: `D = window.JT_DATA`, `E = window.JTE`, `$`/`$$` helpers, `esc()`.
Persistent save in `localStorage['jpTutor.v1']`: `{v:1, settings:{mode, rate, autoSpeak, reviewRatio,
script:'kanji'|'kana', micId, theme:'light'|'dark'|'auto', tts:'auto'|'system'}, progress:{ id ->
{n,ok,fixed,bad,conf(0-5),errors{},helped,last,lastAsked} }, recent[], probeRecent[], totals:{turns,
askbacks,sessions}, daily:{'YYYY-MM-DD':{turns}}, sessions[], intro:{found,at}}`. Export/import JSON in
Progress tab; `resetProgress()` clears.

**Modes** (`MODES` + `MODE_ORDER = ['guided','listening','ai','school','free','travel','review']`):
- guided — Japanese shown; reading/English after answer.
- listening — `reveal:'hidden'` (question text hidden behind 🎧 until revealed/answered).
- **ai** — hidden unless `SRV.ai` (from `/api/capabilities`); free conversation via `/api/ai`.
- school — starts with the **INTRO** pseudo-question (self-intro, checked against a 9-item checklist
  in `engine.analyze().intro.found/missing`), then school/family/hobbies/friends questions.
- free, travel (25-question filter), review (pool = weak questions: `p.n>0 && conf<3` etc.;
  optional `scope` = ids to restrict to, used by "Practise these now").

**Session flow**: `startSession(modeId, scope)` → greeting `tutorReply` (skipped for ai mode) →
`askQuestion(q)` (pushes a `qcard` message; `cur = {q, msgId, helped, assisted, attempts, answered}`;
`autoSpeak` → `speakText(q.jap)`) → `submit(text, via)` → `handleAnswer` / `handleIntroAnswer` /
`handleAiAnswer` → `E.analyze(q, text)` → acknowledgement (good/fix/low), up to 2 `feedback` cards
(You said / More natural / Why), tips/notes, `recordResult` (updates confidence), then either
ask-back invitation (every 4 answers), `E.pickFollowup` (a related question or a tiny "probe"
question `id: PROBE-*`), or `nextQuestion()` → `pickNext()` (review/new mix `reviewRatio`,
`revScore`/`newScore`, avoids recent ids). `endSession()` pushes a `summary` message with stats and
"Practise what I missed". Answering "I don't know" → `answerDunno()` (learner bubble わかりません,
reveals the card, shows the model answer from `E.modelAnswer(q)` — for INTRO the template with an
English explanation of よろしくお願いします — records quality 1, asks ONE next question). `skipQuestion()`
→ "Skipped — not counted". `pressHelp()` implements the わかりません ladder (1: slow repeat,
2: model answer, 3: say together).

**Speech (TTS)** — `speakText(text, rate)` in priority order:
1. `window.AndroidTTS.speak(clean, rate)` if present (APK bridge → Android TextToSpeech ja-JP).
2. Server neural voice if `SRV.tts && settings.tts !== 'system'`: `new Audio('/api/tts?rate=0.85&text=…')`
   (edge-tts `ja-JP-NanamiNeural`); `onerror` → fall back to 3.
3. `synthSpeak()` — browser `speechSynthesis` (voice picked by `jaVoice()` pref list; Windows: Microsoft Haruka).
`stopAudio()` stops server audio + synthesis + AndroidTTS. `updateVoiceStatus()` writes the status line
above the start screen ("Audio voice: neural ja-JP-NanamiNeural (online)" / "…Android text-to-speech (日本語)"
/ browser voice). `SRV = {tts, ttsVoice, ai, aiModel, checked}` filled by `fetchCapabilities()` from
`GET /api/capabilities` (only when served from 127.0.0.1/localhost; on `file://` or on the phone it stays
false). `speakText` replaces `［…］` / `[…]` placeholders with なにか.

**Speech (STT)** — `startMic()`: if `window.AndroidSTT` exists → `AndroidSTT.start()` and native results
arrive via `window.__jtSttResult(text, isFinal)` / `window.__jtSttError(msg)` (defined in app.js). Else
Web Speech API `SpeechRecognition` ja-JP (Chrome/Edge cloud; error messages for not-allowed/network/
no-speech/…). Recognised text goes into `#input` with note "Recognised: …" and is NOT auto-sent.

**UI extras**: home button `#btn-home` (`goHome()` adds `leaving` animation, 200 ms, then `finishGoHome()`
→ `goStart()` + `entering` on start; blur) — the 会 brand does the same in chat. `applyTheme()` sets
`html[data-theme]` + `meta theme-color` (#14110d dark / #bf3b2b light; `auto` uses
`prefers-color-scheme`). Drawer tab `settings` renders `settingsHtml()` (Theme select `#set-theme`,
Voice engine `#set-tts`, speed `#set-rate`, autospeak `#set-autospeak`, script `#set-script`, ratio
`#set-ratio`, mic select `#set-mic` + `#mic-test` level meter `#mic-meter`/`#mic-level`, `#tts-status`,
`#ai-status`); controls are **delegated** on `document` (input/change/click by element id) because the
drawer re-renders. `renderDrawer()` calls `syncSettings()` and (settings tab) `refreshMicList()`.
Other drawer tabs: progress (stats, weak list + "Practise these now" → `startSession('review', weakIds(20))`,
export/import/reset), phrases, intro, strategies, vocab, patterns, verbs, milestones (live status from
`msData()`), plus `todayPlan()` / `streak()` shown on the start screen overview. Hover glosses:
`buildGloss()`/`glossHtml()` wraps vocab words (kanji-bearing entries ≥2 chars, longest match first) in
`<span class="gl" title="reading — meaning">`; after English is revealed the whole question also gets a
`title` with the English. Kana-first mode swaps display in `blockHtml()` (`m.script === 'kana'`), flip
button `data-act="flip"` per qcard.

**AI mode** (`handleAiAnswer`, `aiSkip`, `startAiSession`, `aiRequest`, `aiMessages`, `AI_SYSTEM`):
opening line is canned (こんにちは！わたしは さくらです。…), then each user message → `POST /api/ai`
with `{messages:[{role:'system',content:AI_SYSTEM}, …S.aiHist]}` where the system prompt asks for a single
JSON object: `{reply_jp, reply_kana, reply_en, correction_you, correction_better, correction_why}`
(Qwen sometimes returns "None" → `serve.py` normalises to ""), replies as tutor block (kana only shown if
different) + optional feedback card, `speakText(reply_jp)`. `cur = {q:null, ai:true, …}`; helper
reading/english buttons disabled in AI mode; `dunno` sends わかりません; `skip` → `aiSkip()` asks the model
for a new question. `SRV.ai` false ⇒ the AI card is hidden and Settings shows "AI: no local model is running".

**Globals for debugging**: `window.JTApp` (if exposed — check bottom of app.js), `window.JT_DATA`,
`window.JTE`. Not a module; classic scripts.

---

## 4. engine.js (offline tutor) — API surface (`window.JTE`)

`classify(q)`, `analyze(q, text)` → `{kind, quality, corrections:[{said,natural,why,ruleId}], ruleIds,
tips[], notes[], topics, intro?:{found[],missing[]}}`, `modelAnswer(q)` → `{jap}`, `personaAnswer(q)` (106
canned answers for "ask the tutor"), `pickFollowup(q, analysis, opts)` → `{q}|{probe}`,
`askBackSuggestions(topics, cat, exclude)`, `matchQuestion(text)`, `QBYID`, `TOPICS`, `VERBS`, etc.
Rules include: です after verb (わかりませんです → わかりません), が vs を with わかる, を/が with 好き,
dictionary→ます forms, English/romaji detection (`kind:'english'`), number-only answers, etc.
Tests: `node tools/test_engine.js` (73 pass). Engine has no DOM dependencies.

---

## 5. serve.py details

- `ROOT` = `sys._MEIPASS` when frozen (PyInstaller onefile) else the script dir. `FROZEN` flag.
- `start_servers(port=8770, https_port=8771)`: ThreadingHTTPServer on 0.0.0.0; HTTPS wrapped with
  `ssl.SSLContext` using cert from `CERT_DIR` (`certs/` or `%LOCALAPPDATA%\JapaneseTutor\certs`); SAN IPs
  from `lan_ips()`; cert regenerates when IP list changes; `allow_reuse_address = os.name != "nt"` (Windows
  double-bind bug); raises `AlreadyRunning`.
- `GET /api/info` → `{ips, hostname, http, https}`; `/api/capabilities` → `{tts, ttsVoice, ai, aiModel}`;
  `/api/tts?text=&rate=&voice=` → MP3 via `edge_tts.Communicate(text, voice, rate="±N%")` (asyncio.run in
  the handler thread), LRU cache 160 entries, 503 on failure; `/qr.svg?u=` (qrcode SvgPathImage) and
  `/qr.png` alias; `/api/bye` (GET or POST) sets `_STATE['bye']`; any `GET /`, `/index.html` resets
  `_STATE['bye']=0` and sets `_STATE['loaded']`; `Cache-Control: no-store` on everything.
- `start_close_watchdog(grace=5.0, launch_timeout=90)`: thread; if `bye` older than grace and no page load
  since → `_EXIT.set()`; also exit if no page ever loaded within 90 s (used by the exe).
- `POST /api/ai`: reads JSON `{messages}`, posts to `http://127.0.0.1:8088/v1/chat/completions` with
  `temperature 0.6, max_tokens 400, response_format:{type:'json_object'}`, parses `choices[0].message.content`
  as JSON (tolerates code fences / surrounding text), coerces/“None”→“” for the six keys, returns
  `{ok:true, reply}` or `{ok:false, error}`.
- `ai_available()` = GET 8088 `/v1/models` ok within 1.2 s. `find_ai()` looks in `ai/llama/llama-server.exe`
  or `ai/llama-server.exe` plus `ai/models/*.gguf` or `ai/*.gguf`, under: exe dir (frozen), script dir,
  `%LOCALAPPDATA%\JapaneseTutor`. `start_ai_server()` → Popen (hidden window) with
  `-m model --host 127.0.0.1 --port 8088 -c 4096 -ngl 99 --reasoning-budget 0 -np 1 [--device Vulkan0]`
  (Vulkan device auto-detected via `llama-server --list-devices`), cwd = llama dir. `stop_ai_server(proc)`.

---

## 6. Local AI on the PC

- Model: **Qwen3.5-4B** `Qwen3.5-4B-Q4_K_M.gguf` (2.74 GB) from `unsloth/Qwen3.5-4B-GGUF` — chosen
  because the user's first pick, XHToken **Spark-X2.6-4B-GGUF**, is tagged `en`+`zh` only (no Japanese).
  User said "otherwise Qwen 3.5 4B" if Spark isn't multilingual.
- Runtime: llama.cpp **b13413** official Windows **Vulkan** build (`llama-b13413-bin-win-vulkan-x64.zip`),
  also a CPU build zip in `ai/` (`llama-cpu.zip`) unused. On this laptop (RTX 5060 Laptop 8 GB) with
  `--device Vulkan0 -ngl 99` it offloads 33/33 layers; replies 3–9 s for ~100–200 tokens. Without
  `--device` it silently fell back to CPU (~20 s). First load takes ~11–30 s (so `SRV.ai` flips true a
  bit after the app starts; `fetchCapabilities` re-polls at 6 s and 16 s).
- `AI_SYSTEM` prompt (in app.js): さくら persona, A1 polite Japanese, kana-friendly, 1–2 short sentences,
  at most ONE question, JSON keys as above, correction_why in English, never the word None.
  Output example: `{"reply_jp":"こんにちは、マイクさん！…","reply_kana":"…","reply_en":"…","correction_*":""}`.

---

## 7. Android APK (WebView shell)

- `MainActivity extends Activity` (no AppCompat). `onCreate`: `WebView.setWebContentsDebuggingEnabled(true)`
  (debug), `WebView` with JS + DOM storage + file access + `mediaPlaybackRequiresUserGesture(false)`,
  `addJavascriptInterface(new TtsBridge(), "AndroidTTS")`, `addJavascriptInterface(new SttBridge(), "AndroidSTT")`,
  `loadUrl("file:///android_asset/index.html")`, plus a `TextToSpeech` instance initialised with
  `Locale.JAPANESE` (logs "Japanese TTS voice data missing" + Toast if `setLanguage` returns
  LANG_MISSING_DATA/NOT_SUPPORTED; `pendingSpeakText` if called before init).
- `TtsBridge.speak(text, rate)` / `stop()` → runOnUiThread → `tts.setSpeechRate`, `tts.speak(QUEUE_FLUSH)`.
- `SttBridge.start()` / `stop()` → `startListeningWithPermission()` (runtime RECORD_AUDIO permission, code
  42, `wantStartAfterPermission`) → `beginRecognition()` using `SpeechRecognizer` + `RecognizerIntent`
  (free-form, ja-JP, partial results, max 1) → `onResults`/`onPartialResults` push
  `window.__jtSttResult(jsQuote(text), true|false)` via `web.evaluateJavascript`; `onError` maps
  ERROR_NO_MATCH / SPEECH_TIMEOUT / NETWORK / INSUFFICIENT_PERMISSIONS to messages pushed as
  `window.__jtSttError(...)`. `onDestroy` stops TTS/recognizer.
- Manifest: activity `.MainActivity`, `configChanges` orientation|screenSize|keyboardHidden|screenLayout|
  smallestScreenSize|uiMode, `windowSoftInputMode adjustResize`, theme `AppTheme` (Theme.Material.Light.
  NoActionBar, windowBackground #F4EFE4, statusBarColor #BF3B2B).
- The web app in the APK behaves like `file://` — `loadServerInfo()` returns early, so **no phone-panel,
  no `/api/capabilities`, no AI mode card, no server TTS**; TTS = AndroidTTS bridge, STT = AndroidSTT bridge.
  localStorage works in the WebView (DOM storage on) and persists per app install.
- Build: `python tools/build_apk.py` → root `JapaneseTutor.apk` (124 KB) + `JapaneseTutor.apk.idsig`.
  Debug keystore auto-created. `javac -encoding UTF-8` is required (otherwise the curly quotes in Java
  message strings become mojibake on Windows).

---

## 8. Build / run cheat-sheet

```bash
cd C:\Users\philo\Documents\JapaneseStudy\JapaneseTutor
node tools/test_engine.js                       # 73 passed
node --check app.js && node --check engine.js
python tools/build_data.py content/japanese_a1_conversation_practice_pack.md data.js   # regenerate data.js
build\venv311\Scripts\python serve.py --no-open  # dev server (venv311 has qrcode, cryptography, edge-tts)
tools\build_exe.cmd                              # rebuild JapaneseTutor.exe (run from anywhere; uses absolute paths)
python tools/build_apk.py                        # rebuild JapaneseTutor.apk (SDK at %LOCALAPPDATA%\Android\Sdk)
python tools/setup_ai.py                         # re-download llama.cpp + Qwen GGUF into ai/
adb install -r JapaneseTutor.apk                 # adb at %LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe
```
Shell is **git-bash on Windows** (POSIX syntax; native tools need `C:/…` paths; `MSYS_NO_PATHCONV=1` for
`taskkill`/`cmd`). `gh release upload v1.0.0 JapaneseTutor.apk JapaneseTutor.exe --clobber` updates the release.

---

## 9. CURRENT PROBLEM: "the phone app is not working"  ← likely first thing to debug

What is known right now (2026-12-18, phone was connected once, then unplugged):
- Device: **Samsung SM-S931B (Galaxy S25+), Android 17**, connected via USB with adb; APK installed with
  `adb install -r`, launched with `am start -n com.philosophylarp.japanesetutor/.MainActivity`.
- What was verified **via adb + WebView DevTools (CDP over `adb forward tcp:9222 localabstract:webview_devtools_remote_<pid>`)**:
  start screen renders, the ⚙ Settings panel opens (after the mobile header fix), dark theme toggles,
  guided practice starts (`#006 ニュージーランドのどこに住んでいますか。`), typed answer "はい" gets a reply,
  `window.AndroidTTS.speak('こんにちは。テストです。', 0.85)` called with no exception, mic button →
  Android permission dialog → "While using the app" → `#recnote` shows "Listening… speak Japanese, then
  pause." → after ~6 s "I didn’t catch any Japanese. Tap the mic and try again, or type." (logcat showed
  `SodaSpeechRecognizer: Offline recognizer` + `NO_SPEECH_DETECTED`), no JS errors.
- NOT verified: whether audio is actually audible (no one could hear the phone during the test), whether
  the **mic recognises real spoken Japanese**, whether the app survives longer use / rotation.
- `adb shell settings get secure tts_default_synth` → `null`; package `com.google.android.tts` is installed.
  A Japanese voice may not be downloaded in Google TTS → `setLanguage(JAPANESE)` returns LANG_MISSING_DATA →
  our code shows a Toast "Japanese text-to-speech voice is not installed on this phone" and the log line
  `JapaneseTutor: Japanese TTS voice data missing (result …)` (tag `JapaneseTutor`, message `"Japanese TTS
  voice data missing"`). SpeechRecognizer may likewise need the Japanese offline recogniser or a network.
- **The owner only said "the phone app is not work"** — no detail yet (silent TTS? mic doesn't hear?
  crash? nothing opens?). Phone is currently **not connected** (`adb devices` empty), so no logcat.
  → Ask exactly what happens; reconnect USB and check `adb logcat | grep -i japanesetutor`.

Likely candidates, in order:
1. **TTS silent** — no Japanese voice data in the phone's TTS engine, or default engine misconfigured;
   test: `adb shell am start -a android.speech.tts.engine.CHECK_TTS_DATA` / install Google TTS ja-JP data;
   improve MainActivity: log `tts.getAvailableLanguages()`, check `isLanguageAvailable(Locale.JAPANESE)`,
   call `tts.setLanguage` per utterance, expose `AndroidTTS.ready()` to JS so the status line can warn.
2. **STT** — recogniser returns NO_MATCH or errors for Japanese (network/offline model missing). Could add
   an `EXTRA_PREFER_OFFLINE` fallback, list `SpeechRecognizer.isRecognitionAvailable`, or an on-device
   whisper.cpp option later.
3. **App crash / blank WebView** — check logcat for `FATAL EXCEPTION` / `chromium` errors; e.g. WebView
   not installed/updatable, or the `java` code touching UI off main thread. (None seen so far.)
4. Remember the **AI mode is not in the APK** by design (model only on the PC) — if the owner expected
   AI on the phone, that's the missing feature, not a bug: see §10.

---

## 10. Not done / ideas / known limitations

- **Local LLM on the phone**: not implemented. Plan: bundle llama.cpp `llama-b13413-bin-android-arm64.*`
  (official builds exist; or NDK-build a JNI lib), let the app download `Qwen3.5-4B-Q4_K_M.gguf` (2.6 GB)
  into app storage on first run, run `llama-server`/JNI on 127.0.0.1:8089, and reuse the same `/api/ai`
  contract (or talk to the PC's 8088 when on the same Wi-Fi). An APK can't carry the 2.6 GB model.
- **"True native" desktop window**: exe still opens an Edge/Chrome `--app` window (WebView2/Electron lack
  the Web Speech recognition API, which is why the browser engine is used on the PC).
- Hover glosses only cover the 100-word vocab list; no furigana/ruby; no per-word tappable dictionary.
- Mic device picker only *tests* a device; Chrome's SpeechRecognition always uses the system default input.
- edge-tts neural voice needs internet (falls back to browser voice; the Android APK uses its own TTS).
- Possible future polish: an actual colour-palette picker, a native Android "reader" (TTS reader of
  reference lists), PWA "Install app" path for iPhone, on-phone model manager UI.
- The `/api/bye` watchdog & HTTPS cert are tailored to this machine's IP (`192.168.1.105`; certs regenerate
  when the LAN IP list changes).
