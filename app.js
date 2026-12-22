/* app.js — UI and session flow for the Japanese A1 Conversation Tutor */
(function () {
  'use strict';

  var D = window.JT_DATA, E = window.JTE;
  var STORE = 'jpTutor.v1';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  function todayStr(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function rnd(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  var CATS = {};
  D.categories.forEach(function (c) { CATS[c.id] = c; });
  var PRIORITY = {
    first_meetings: 0, school_studying: 1, family_home: 2, hobbies_entertainment: 3,
    friends_social: 4, clarifying_classroom: 5, travel_places_directions: 6,
    daily_life_time: 7, food_drink: 8, likes_opinions: 9
  };

  var INTRO_Q = {
    id: 'INTRO', cat: 'first_meetings', jap: 'かんたんに じこしょうかいを してください。',
    reading: 'かんたんに じこしょうかいを してください。',
    english: 'Please introduce yourself briefly.', level: 'A1', skills: ['speaking']
  };

  /* ------------------------------------------------------------------ *
   * Modes
   * ------------------------------------------------------------------ */
  var MODES = {
    guided: {
      name: 'Reply in Japanese', jp: 'にほんごで こたえる', reveal: 'after',
      sub: 'Practise answering the question in Japanese. Type or say a short reply of your own.',
      filter: function () { return true; }
    },
    meaning: {
      name: 'Guess the meaning', jp: 'いみを あてる', reveal: 'after',
      sub: 'Read the Japanese question, then type or say what it means in English. The translation appears after you answer.',
      filter: function () { return true; }
    },
    listening: {
      name: 'Listening first', jp: 'リスニング', reveal: 'hidden',
      sub: 'Listen and guess the English meaning. Follow the topics in order and revisit words when reviews are due.',
      filter: function () { return true; }
    },
    school: {
      name: 'School introduction', jp: 'がっこう', reveal: 'after', intro: true,
      sub: 'Start with your self-introduction, then questions about school, family and hobbies — like meeting a Japanese student or teacher.',
      filter: function (q) {
        return ['first_meetings', 'school_studying', 'family_home', 'hobbies_entertainment', 'friends_social'].indexOf(q.cat) >= 0;
      }
    },
    free: {
      name: 'Free conversation', jp: 'フリートーク', reveal: 'hidden',
      sub: 'Any topic, one question at a time, following up on whatever you say.',
      filter: function () { return true; }
    },
    travel: {
      name: 'Travel practice', jp: 'りょこう', reveal: 'after',
      sub: 'Directions, stations, shops, restaurants, prices and asking for recommendations.',
      filter: function (q) {
        return q.cat === 'travel_places_directions' ||
          /レストラン|いくら|ください|注文|買え|おすすめ|駅|電車|バス|コンビニ|切符|場所|道|まっすぐ|曲がり|トイレ/.test(q.jap);
      }
    },
    review: {
      name: 'Review mistakes', jp: 'ふくしゅう', reveal: 'after',
      sub: 'Only questions you got wrong, needed help with, or have not answered cleanly yet.',
      filter: function () { return true; }
    },
    ai: {
      name: 'AI conversation', jp: 'AI かいわ', reveal: 'after', ai: true,
      sub: 'Have an open Japanese chat. Sakura responds to what you mean and only fixes mistakes that make your meaning unclear.',
      filter: function () { return true; }
    },
    test: {
      name: 'No-hint test', jp: 'テスト', reveal: 'after',
      sub: 'Translate each Japanese question into English without kana, replay, hints or a model answer. The translation appears after you answer.',
      filter: function () { return true; }
    }
  };
  var MODE_ORDER = ['listening', 'guided', 'meaning', 'ai', 'review', 'test'];

  /* ------------------------------------------------------------------ *
   * Save data
   * ------------------------------------------------------------------ */
  function defaultSave() {
    return {
      v: 1,
      settings: { mode: 'listening', rate: 0.85, autoSpeak: true, reviewRatio: 0.7, script: 'kanji', micId: '', theme: 'light', tts: 'auto' },
      progress: {}, recent: [], probeRecent: [],
      totals: { turns: 0, askbacks: 0, sessions: 0 },
      daily: {}, sessions: []
    };
  }
  var save = defaultSave();
  function load() {
    try {
      var raw = localStorage.getItem(STORE);
      if (!raw) return;
      var s = JSON.parse(raw);
      if (!s || s.v !== 1) return;
      save = Object.assign(defaultSave(), s);
      save.settings = Object.assign(defaultSave().settings, s.settings || {});
      if (save.settings.mode === 'guided') save.settings.mode = 'meaning';
      save.totals = Object.assign({ turns: 0, askbacks: 0, sessions: 0 }, s.totals || {});
    } catch (e) { console.warn('load failed', e); }
  }
  function persist() { try { localStorage.setItem(STORE, JSON.stringify(save)); } catch (e) { /* private mode */ } }
  function peek(id) { return save.progress[id]; }
  function pg(id) {
    if (!save.progress[id]) {
      save.progress[id] = { n: 0, ok: 0, fixed: 0, bad: 0, conf: 2, errors: {}, helped: 0, last: null, lastAsked: 0 };
    }
    return save.progress[id];
  }
  function confLabel(c) {
    if (c >= 5) return 'Strong';
    if (c >= 3) return 'Getting there';
    if (c >= 2) return 'Practised';
    return 'Needs work';
  }
  function poolFor(modeId, excludeAsked) {
    if (modeId === 'review') {
      var rev = D.questions.filter(function (q) {
        var p = peek(q.id);
        return p && p.n > 0 && (p.conf < 3 || (p.fixed > 0 && p.ok === 0) || p.bad > p.ok);
      });
      if (!rev.length) {
        rev = D.questions.filter(function (q) { var p = peek(q.id); return p && p.n > 0; })
          .sort(function (a, b) { return peek(a.id).conf - peek(b.id).conf; }).slice(0, 12);
      }
      if (S && S.scope) rev = rev.filter(function (q) { return S.scope.indexOf(q.id) >= 0; });
      return rev;
    }
    return D.questions.filter(MODES[modeId].filter);
  }

  /* ------------------------------------------------------------------ *
   * Runtime state
   * ------------------------------------------------------------------ */
  var S = null;          // session
  var cur = null;        // current question state
  var messages = [];
  var msgSeq = 1;
  var pendingAskBack = null; // {suggestions:[], tries:0}
  var drawerTab = 'progress';
  var learnReturnScreen = 'screen-start';
  var kanjiFilter = 'everyday';

  /* ------------------------------------------------------------------ *
   * Speech: TTS
   * ------------------------------------------------------------------ */
  var synth = ('speechSynthesis' in window) ? window.speechSynthesis : null;
  var voices = [];

  function refreshVoices() {
    if (!synth) { updateVoiceStatus(); return; }
    try { voices = synth.getVoices() || []; } catch (e) { voices = []; }
    updateVoiceStatus();
  }
  function jaVoice() {
    var js = voices.filter(function (v) { return /^ja\b|^ja[-_]/i.test(v.lang || ''); });
    if (!js.length) return null;
    var pref = ['Google 日本語', 'Nanami', 'Haruka', 'Ayumi', 'Kyoko', 'Otoya', 'Ichiro', 'Microsoft'];
    for (var i = 0; i < pref.length; i++) {
      for (var k = 0; k < js.length; k++) if (js[k].name.indexOf(pref[i]) >= 0) return js[k];
    }
    return js[0];
  }
  var SRV = { tts: false, ttsVoice: 'ja-JP-NanamiNeural', ai: false, aiModel: '', checked: false };
  var srvAudio = null;
  var ttsError = false;

  function stopAudio() {
    if (srvAudio) { try { srvAudio.pause(); } catch (e) { /* ignore */ } srvAudio = null; }
    try { if (synth) synth.cancel(); } catch (e) { /* ignore */ }
    if (window.AndroidTTS && typeof window.AndroidTTS.stop === 'function') { try { window.AndroidTTS.stop(); } catch (e) { /* ignore */ } }
  }

  function synthSpeak(clean, spd) {
    if (!synth) return;
    try {
      synth.cancel();
      var u = new SpeechSynthesisUtterance(clean);
      u.lang = 'ja-JP';
      var v = jaVoice();
      if (v) u.voice = v;
      u.rate = spd;
      u.pitch = 1;
      synth.speak(u);
    } catch (e) { /* ignore */ }
  }

  function speakText(text, rate) {
    if (!text) return;
    var clean = String(text).replace(/［[^］]*］/g, 'なにか').replace(/\[[^\]]*\]/g, 'なにか');
    var spd = rate || save.settings.rate || 0.85;
    // Android APK bridge (WebView has no Web Speech API) -> native TextToSpeech
    if (window.AndroidTTS && typeof window.AndroidTTS.speak === 'function') {
      try { window.AndroidTTS.speak(clean, Number(spd)); } catch (e) { /* ignore */ }
      return;
    }
    // Local server neural voice (edge-tts) when available -> much less robotic than SAPI
    if (SRV.tts && save.settings.tts !== 'system') {
      try {
        if (srvAudio) { srvAudio.pause(); srvAudio = null; }
        var a = new Audio('/api/tts?rate=' + Number(spd).toFixed(2) + '&text=' + encodeURIComponent(clean));
        srvAudio = a;
        a.onerror = function () { ttsError = true; updateVoiceStatus(); synthSpeak(clean, spd); };
        var p = a.play();
        if (p && p.catch) p.catch(function () { ttsError = true; updateVoiceStatus(); synthSpeak(clean, spd); });
        return;
      } catch (e) { /* fall through to system voice */ }
    }
    synthSpeak(clean, spd);
  }
  function ttsEngineLabel() {
    if (window.AndroidTTS && typeof window.AndroidTTS.speak === 'function') return 'android';
    if (SRV.tts && save.settings.tts !== 'system') return 'server';
    return 'system';
  }
  function updateVoiceStatus() {
    var box = $('#voice-status');
    if (!box) return;
    var spd = Number(save.settings.rate).toFixed(2).replace(/0$/, '');
    var eng = ttsEngineLabel();
    if (ttsError) {
      box.className = 'voice-status warn';
      box.textContent = 'The neural voice could not play; using the PC system voice instead. Check your internet connection and Voice engine in Settings.';
      return;
    }
    if (eng === 'android') {
      box.className = 'voice-status';
      box.textContent = 'Audio voice: Android text-to-speech (日本語) · speed ' + spd;
      return;
    }
    if (eng === 'server') {
      box.className = 'voice-status';
      box.textContent = 'Audio voice: neural ' + SRV.ttsVoice + ' (online) · speed ' + spd;
      return;
    }
    if (!synth) {
      box.className = 'voice-status warn';
      box.textContent = SRV.tts
        ? 'Audio voice: neural ' + SRV.ttsVoice + ' (online).'
        : 'This browser has no speech synthesis — text still works, but audio is unavailable. Chrome or Edge on Windows/Mac is recommended.';
      return;
    }
    var v = jaVoice();
    if (v) {
      box.className = 'voice-status';
      box.textContent = 'Audio voice: ' + v.name + ' · ' + v.lang + ' · speed ' + spd;
    } else {
      box.className = 'voice-status warn';
      box.textContent = 'No Japanese voice found yet. Windows: Settings → Time & language → Speech → Add voices → 日本語 (Japanese), then reload. You can still type every answer.';
    }
  }

  /* ------------------------------------------------------------------ *
   * Speech: STT
   * ------------------------------------------------------------------ */
  var rec = null, recActive = false, recFinal = '', recBase = '', nativeFinal = '';
  function appendSpeech(base, spoken) {
    base = String(base || '').trim(); spoken = String(spoken || '').trim();
    if (!base) return spoken;
    if (!spoken) return base;
    return base + (/[。！？、\s]$/.test(base) ? '' : '、') + spoken;
  }
  function startMic() {
    if (window.AndroidSTT && typeof window.AndroidSTT.start === 'function') {
      if (recActive) { try { window.AndroidSTT.stop(); } catch (e) { /* ignore */ } recActive = false; updateMicUI(); return; }
      recBase = $('#input').value || ''; nativeFinal = ''; recActive = true; updateMicUI();
      setRecNote(isEnglishPractice() ? 'Listening… say the English meaning.' : 'Listening… speak Japanese, then pause.');
      try { window.AndroidSTT.start(); } catch (e) {
        recActive = false; updateMicUI();
        setRecNote('Could not start the microphone: ' + (e && e.message ? e.message : e), true);
      }
      return;
    }
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      setRecNote('Speech recognition is not available in this browser. Chrome or Edge supports the microphone; typing always works.', true);
      return;
    }
    if (recActive) { try { rec.stop(); } catch (e) {} return; }
    try {
      rec = new SR();
      rec.lang = isEnglishPractice() ? 'en-NZ' : 'ja-JP';
      rec.interimResults = true;
      rec.continuous = true;
      rec.maxAlternatives = 1;
      recBase = $('#input').value || ''; recFinal = '';
      rec.onresult = function (ev) {
        var interim = '';
        for (var i = ev.resultIndex; i < ev.results.length; i++) {
          var t = ev.results[i][0].transcript;
          if (ev.results[i].isFinal) recFinal += t; else interim += t;
        }
        $('#input').value = appendSpeech(recBase, recFinal + interim);
        if (interim) setRecNote('きいています… ' + interim);
      };
      rec.onerror = function (ev) {
        recActive = false; updateMicUI();
        var msg = {
          'not-allowed': 'Microphone permission was blocked. Allow the mic for this page (or open the app with Start Japanese Tutor.cmd, which serves it from localhost) and try again.',
          'service-not-allowed': 'The browser speech service is unavailable. Check that this page is allowed to use the microphone, or type your answer.',
          'no-speech': 'I didn’t hear anything. Tap the mic and speak a little louder, or type your answer.',
          'audio-capture': 'No microphone was found. Type your answer instead.',
          'network': 'Speech recognition needs a (brief) network connection in Chrome. Type your answer instead.'
        }[ev.error];
        setRecNote(msg || ('Speech recognition error: ' + ev.error + '. You can type your answer instead.'), true);
      };
      rec.onend = function () {
        recActive = false; updateMicUI();
        var finalText = ($('#input').value || '').trim();
        if (finalText) {
          setRecNote('Recognised: 「' + finalText + '」 — check it, fix it if needed, then press おくる. (Speech recognition is not always right.)');
        }
      };
      rec.start();
      recActive = true; updateMicUI();
      setRecNote(isEnglishPractice() ? 'Listening… say the English meaning.' : 'Listening… speak Japanese, then pause.');
    } catch (e) {
      recActive = false; updateMicUI();
      setRecNote('Could not start the microphone: ' + (e && e.message ? e.message : e), true);
    }
  }
  function updateMicUI() {
    var b = $('#mic');
    if (!b) return;
    b.classList.toggle('rec', recActive);
    b.textContent = recActive ? '■' : '🎤';
    b.title = recActive ? 'Stop listening' : 'Speak your answer (Japanese)';
  }
  function setRecNote(text, warn) {
    var n = $('#recnote');
    if (!n) return;
    n.className = 'recnote' + (warn ? ' warn' : '');
    n.textContent = text || '';
  }

  // Callbacks pushed from the Android APK bridge (MainActivity.java -> evaluateJavascript)
  window.__jtSttResult = function (text, isFinal) {
    text = String(text == null ? '' : text).trim();
    if (text) {
      if (isFinal) nativeFinal = text;
      $('#input').value = appendSpeech(recBase, isFinal ? (nativeFinal || text) : (nativeFinal + text));
    }
    if (isFinal) {
      recActive = false; updateMicUI();
      if (text) setRecNote('Recognised: 「' + text + '」 — check it, fix it if needed, then press おくる. (Speech recognition is not always right.)');
    } else if (text) {
      setRecNote('きいています… ' + text);
    }
  };
  window.__jtSttError = function (msg) {
    recActive = false; updateMicUI();
    setRecNote(msg || 'Speech recognition failed — type your answer instead.', true);
  };

  /* ------------------------------------------------------------------ *
   * Chat rendering
   * ------------------------------------------------------------------ */

  var preparedReadings = {"いつ家に帰りますか。":"いついえにかえりますか。","いつ日本語を勉強しますか。":"いつにほんごをべんきょうしますか。","おじいさんとおばあさんは近くに住んでいますか。":"おじいさんとおばあさんはちかくにすんでいますか。","おすすめの場所はどこですか。":"おすすめのばしょはどこですか。","おすすめの食べ物は何ですか。":"おすすめのたべものはなんですか。","お兄さんはいますか。":"おにいさんはいますか。","お名前は何ですか。":"おなまえはなんですか。","お姉さんはいますか。":"おねえさんはいますか。","お母さんは何をしていますか。":"おかあさんはなにをしていますか。","お父さんは何をしていますか。":"おとうさんはなにをしていますか。","お金":"おきん","お願いします":"おねがいします","お願いします。":"おねがいします。","ここから遠いですか。":"ここからとおいですか。","ここから駅までどのくらいですか。":"ここからえきまでどのくらいですか。","ここで降りますか。":"ここでおりますか。","このバスは駅に行きますか。":"このばすはえきにいきますか。","この道で合っていますか。":"このみちであっていますか。","これはどう読みますか。":"これはどうよみますか。","これはどこに置きますか。":"これはどこにおきますか。","これは何ですか。":"これはなんですか。","これは日本語で何と言いますか。":"これはにほんごでなんといいますか。","これは正しいですか。":"これはただしいですか。","これは英語で何と言いますか。":"これはえいごでなんといいますか。","これを買えますか。":"これをかえますか。","ご両親はどこに住んでいますか。":"ごりょうしんはどこにすんでいますか。","ご飯":"ごめし","そう思います。":"そうおもいます。","それについてどう思いますか。":"それについてどうおもいますか。","それは何ですか。":"それはなんですか。","ちょっと待ってください。":"ちょっとまってください。","ちょっと待ってもらえますか。":"ちょっとまってもらえますか。","ちょっと話してもいいですか。":"ちょっとはなしてもいいですか。","ちょっと難しいです。":"ちょっとむずかしいです。","どういう意味ですか。":"どういういみですか。","どうして日本語を勉強していますか。":"どうしてにほんごをべんきょうしていますか。","どこから来ましたか。":"どこからきましたか。","どこで会いますか。":"どこであいますか。","どこで切符を買いますか。":"どこできっぷをかいますか。","どこで日本語を勉強しますか。":"どこでにほんごをべんきょうしますか。","どこに座ればいいですか。":"どこにすわればいいですか。","どこに行きましたか。":"どこにいきましたか。","どこの学校に通っていますか。":"どこのがっこうにとおっていますか。","どのくらい勉強しますか。":"どのくらいべんきょうしますか。","どんなアニメが好きですか。":"どんなあにめがすきですか。","どんなゲームが好きですか。":"どんなげーむがすきですか。","どんなスポーツが好きですか。":"どんなすぽーつがすきですか。","どんな人が好きですか。":"どんなにんがすきですか。","どんな映画が好きですか。":"どんなえいががすきですか。","どんな映画を見たいですか。":"どんなえいがをみたいですか。","どんな本が好きですか。":"どんなほんがすきですか。","どんな音楽が好きですか。":"どんなおんがくがすきですか。","どんな食べ物を食べたいですか。":"どんなたべものをたべたいですか。","また明日会えますか。":"またあしたあえますか。","まっすぐ行けばいいですか。":"まっすぐいけばいいですか。","まっすぐ行って、それから左に曲がってください。":"まっすぐいって、それからひだりにまがってください。","まっすぐ行ってください。":"まっすぐいってください。","もう一度お願いします。":"もういちどおねがいします。","もう一度言ってください。":"もういちどいってください。","もう一度言ってもらえますか。":"もういちどいってもらえますか。","もう少しゆっくり話してもらえますか。":"もうすこしゆっくりはなしてもらえますか。","ゆっくりお願いします。":"ゆっくりおねがいします。","ゆっくり話してください。":"ゆっくりはなしてください。","よく料理をしますか。":"よくりょうりをしますか。","アニメを見ますか。":"あにめをみますか。","カードは使えますか。":"かーどはつかえますか。","コーヒーとお茶、どちらが好きですか。":"こーひーとおちゃ、どちらがすきですか。","コーヒーを飲みません。":"こーひーをのみません。","チェスが好きです。":"ちぇすがすきです。","トイレは廊下の左側です。":"といれはろうかのひだりがわです。","ニュージーランドから来ました。":"にゅーじーらんどからきました。","ニュージーランドのどこに住んでいますか。":"にゅーじーらんどのどこにすんでいますか。","ペットの名前は何ですか。":"ぺっとのなまえはなんですか。","ペットは何が好きですか。":"ぺっとはなにがすきですか。","ペットは何歳ですか。":"ぺっとはなんさいですか。","ラーメンは好きですか。":"らーめんはすきですか。","レストランで何をよく注文しますか。":"れすとらんでなにをよくちゅうもんしますか。","一番好きなものは何ですか。":"いちばんすきなものはなんですか。","一緒に写真を撮りませんか。":"いっしょにしゃしんをとりませんか。","一緒に行きませんか。":"いっしょにいきませんか。","今、何をしていますか。":"いま、なにをしていますか。","今、時間がありますか。":"いま、じかんがありますか。","今どこに住んでいますか。":"いまどこにすんでいますか。","今日、何の授業がありますか。":"きょう、なんのじゅぎょうがありますか。","今日の天気はどうですか。":"きょうのてんきはどうですか。","今日の授業は何ですか。":"きょうのじゅぎょうはなんですか。","今日は一人ですか。":"こんにちはひとりですか。","今日は何曜日ですか。":"こんにちはなんようびですか。","今日は楽しいですか。":"こんにちはたのしいですか。","今日は誰と来ましたか。":"こんにちはだれときましたか。","休みの日は何をしますか。":"やすみのにちはなにをしますか。","休みの日は何時に起きますか。":"やすみのにちはなんじにおきますか。","何か質問がありますか。":"なにかしつもんがありますか。","何が好きですか。":"なにがすきですか。","何が簡単ですか。":"なにがかんたんですか。","何が難しいですか。":"なにがむずかしいですか。","何が面白いですか。":"なにがおもしろいですか。","何と呼べばいいですか。":"なんとよべばいいですか。","何と言いましたか。":"なんといいましたか。","何の授業がありますか。":"なんのじゅぎょうがありますか。","何をしたいですか。":"なにをしたいですか。","何を持ってきますか。":"なにをもってきますか。","何を注文しますか。":"なにをちゅうもんしますか。","何を買いたいですか。":"なにをかいたいですか。","何を食べたいですか。":"なにをたべたいですか。","何を飲みたいですか。":"なにをのみたいですか。","何ページを開きますか。":"なにぺーじをひらきますか。","何年生ですか。":"なんねんなまですか。","何時に会いますか。":"なんじにあいますか。","何月生まれですか。":"なんがつうまれですか。","何歳ですか。":"なんさいですか。","何語を話しますか。":"なにごをはなしますか。","使う":"つかう","兄弟はいますか。":"きょうだいはいますか。","先生はどこですか。":"せんせいはどこですか。","先生は優しいですか。":"せんせいはやさしいですか。","入り口":"いりぐち","写真を撮ってもいいですか。":"しゃしんをとってもいいですか。","出身はどこですか。":"しゅっしんはどこですか。","分かる":"わかる","切符はいくらですか。":"きっぷはいくらですか。","制服を着ますか。":"せいふくをちゃくますか。","友達とどこに行きますか。":"ともだちとどこにいきますか。","友達とよく何をしますか。":"ともだちとよくなにをしますか。","友達とアニメを見ますか。":"ともだちとあにめをみますか。","友達とゲームをしますか。":"ともだちとげーむをしますか。","友達はいますか。":"ともだちはいますか。","友達はどこに住んでいますか。":"ともだちはどこにすんでいますか。","友達は何が好きですか。":"ともだちはなにがすきですか。","友達は何歳ですか。":"ともだちはなんさいですか。","右に曲がりますか。":"みぎにまがりますか。","夏と冬、どちらが好きですか。":"なつとふゆ、どちらがすきですか。","夜は何をしますか。":"よるはなにをしますか。","大きい":"おおきい","大きい町と小さい町、どちらが好きですか。":"おおきいまちとちーさいまち、どちらがすきですか。","大丈夫です":"だいじょうぶです","大丈夫です。":"だいじょうぶです。","好きなアニメは何ですか。":"すきなあにめはなんですか。","好きな教科は何ですか。":"すきなきょうかはなんですか。","好きな歌手は誰ですか。":"すきなかしゅはだれですか。","好きな食べ物は何ですか。":"すきなたべものはなんですか。","好きな飲み物は何ですか。":"すきなのみものはなんですか。","妹はいますか。":"いもうとはいますか。","嫌いなものは何ですか。":"きらいなものはなんですか。","嫌いな食べ物はありますか。":"きらいなたべものはありますか。","学校で友達と何をしますか。":"がっこうでともだちとなにをしますか。","学校にクラブや部活動がありますか。":"がっこうにくらぶやぶかつどうがありますか。","学校の名前は何ですか。":"がっこうのなまえはなんですか。","学校は何時に始まりますか。":"がっこうはなんじにはじまりますか。","学校は何時に終わりますか。":"がっこうはなんじにおわりますか。","学校は好きですか。":"がっこうはすきですか。","学校までどうやって行きますか。":"がっこうまでどうやっていきますか。","学校までどのくらいかかりますか。":"がっこうまでどのくらいかかりますか。","学生です。":"がくせいです。","学生ですか。":"がくせいですか。","安い":"やすい","家に帰ってから何をしますか。":"いえにかえってからなにをしますか。","家族とよく話しますか。":"かぞくとよくはなしますか。","家族と一緒に住んでいますか。":"かぞくといっしょにすんでいますか。","家族には誰がいますか。":"かぞくにはだれがいますか。","家族の写真を見せてもらえますか。":"かぞくのしゃしんをみせてもらえますか。","家族は何が好きですか。":"かぞくはなにがすきですか。","家族は何人ですか。":"かぞくはなんにんですか。","宿題は多いですか。":"しゅくだいはおおいですか。","寿司は好きですか。":"すしはすきですか。","小さい":"ちーさい","左に曲がってください。":"ひだりにまがってください。","左に曲がりますか。":"ひだりにまがりますか。","帰る":"かえる","弟はいますか。":"おとうとはいますか。","待つ":"まつ","後ろ":"うしろ","思う":"おもう","悪い":"わるい","料理は得意ですか。":"りょうりはとくいですか。","料理をするのが好きですか。":"りょうりをするのがすきですか。","新しい":"あたらしい","日本に来たことがありますか。":"にっぽんにきたことがありますか。","日本に行きたいです。":"にっぽんにいきたいです。","日本のどこに行きたいですか。":"にっぽんのどこにいきたいですか。","日本は初めてですか。":"にっぽんははじめてですか。","日本料理は好きですか。":"にほんりょうりはすきですか。","日本語がまだよくわかりません。":"にほんごがまだよくわかりません。","日本語がわかりますか。":"にほんごがわかりますか。","日本語がわかりません。":"にほんごがわかりません。","日本語が少しわかります。":"にほんごがすこしわかります。","日本語と英語、どちらが難しいですか。":"にほんごとえいご、どちらがむずかしいですか。","日本語の授業はありますか。":"にほんごのじゅぎょうはありますか。","日本語は好きですか。":"にほんごはすきですか。","日本語をどのくらい勉強していますか。":"にほんごをどのくらいべんきょうしていますか。","日本語を勉強しています。よろしくお願いします。":"にほんごをべんきょうしています。よろしくおねがいします。","日本語を勉強していますか。":"にほんごをべんきょうしていますか。","日本語を少し話せます。":"にほんごをすこしはなせます。","明日は何をしますか。":"あしたはなにをしますか。","映画をよく見ますか。":"えいがをよくみますか。","昨日、勉強しました。":"きのう、べんきょうしました。","昨日は何をしましたか。":"きのうはなにをしましたか。","昼ご飯はどこで食べますか。":"ひるごめしはどこでたべますか。","昼ご飯は何を食べますか。":"ひるごめしはなにをたべますか。","時間があります。":"じかんがあります。","晩ご飯は何を食べますか。":"ばんごめしはなにをたべますか。","曲がる":"まがる","朝ご飯に何を食べますか。":"あさごめしになにをたべますか。","朝ご飯を食べますか。":"あさごめしをたべますか。","朝と夜、どちらが好きですか。":"あさとよる、どちらがすきですか。","朝は忙しいですか。":"あさはいそがしいですか。","本を読みますか。":"ほんをよみますか。","本当ですか。":"ほんとうですか。","来ました（きました）":"きました（きました）","来ます（きます）":"きます（きます）","来ません（きません）":"きません（きません）","来る":"くる","来る（くる）":"くる（くる）","東京に行きたいですか。":"とうきょうにいきたいですか。","楽しい":"たのしい","毎日何をしますか。":"まいにちなにをしますか。","毎日勉強します。":"まいにちべんきょうします。","毎日勉強しますか。":"まいにちべんきょうしますか。","毎日宿題をしますか。":"まいにちしゅくだいをしますか。","毎晩何時に寝ますか。":"まいばんなんじにねますか。","毎朝何時に起きますか。":"まいあさなんじにおきますか。","水をください。":"みずをください。","水をよく飲みますか。":"みずをよくのみますか。","渡る":"わたる","犬がいます。":"いぬがいます。","犬と猫、どちらが好きですか。":"いぬとねこ、どちらがすきですか。","知る":"しる","私に何か質問がありますか。":"わたしになにかしつもんがありますか。","私もです。":"わたしもです。","簡単に自己紹介してもらえますか。":"かんたんにじこしょうかいしてもらえますか。","絵を描くのが好きですか。":"えをえがくのがすきですか。","聞く":"きく","苦手な教科は何ですか。":"にがてなきょうかはなんですか。","英語でお願いします。":"えいごでおねがいします。","英語を話しますか。":"えいごをはなしますか。","英語を話せますか。":"えいごをはなせますか。","行きました":"いきました","行きます":"いきます","行きません":"いきません","行く":"いく","行く（いく）":"いく（いく）","見ました":"みました","見ます":"みます","見ません":"みません","見る":"みる","見る（みる）":"みる（みる）","親友の名前は何ですか。":"しんゆうのなまえはなんですか。","角を右に曲がってください。":"かくをみぎにまがってください。","言う":"いう","話しました":"はなしました","話します":"はなします","話しません":"はなしません","話す":"はなす","話す（はなす）":"はなす（はなす）","誕生日はいつですか。":"たんじょうびはいつですか。","読む":"よむ","買う":"かう","趣味は何ですか。":"しゅみはなんですか。","趣味は［しゅみ］です。":"しゅみは［しゅみ］です。","辛い食べ物が好きではありません。":"つらいたべものがすきではありません。","辛い食べ物は好きですか。":"つらいたべものはすきですか。","近く":"ちかく","近くですか。":"ちかくですか。","近くにコンビニがありますか。":"ちかくにこんびにがありますか。","週末は家族と何をしますか。":"しゅうまつはかぞくとなにをしますか。","週末は忙しいですか。":"しゅうまつはいそがしいですか。","遠く":"とおく","難しい":"むずかしい","難しいですが、楽しいです。":"むずかしいですが、たのしいです。","電車は何時に来ますか。":"でんしゃはなんじにきますか。","音楽を聞きますか。":"おんがくをききますか。","食べました":"たべました","食べます":"たべます","食べません":"たべません","食べる":"たべる","食べる（たべる）":"たべる（たべる）","飲みました":"のみました","飲みます":"のみます","飲みません":"のみません","飲む":"のむ","飲む（のむ）":"のむ（のむ）","駅はどこですか。":"えきはどこですか。","駅までどうやって行きますか。":"えきまでどうやっていきますか。","高い":"たかい","高校生ですか。":"こうこうせいですか。","［がっこう］に通っています。":"［がっこう］にとおっています。","［とし］歳です。":"［とし］としです。","［まち］に住んでいます。":"［まち］にすんでいます。"};
  // Readings and word explanations used in Learn and after a meaning check.
  var studyLex = null, studyKeys = null, studyReadings = null;
  function studyInit() {
    if (studyLex) return;
    studyLex = Object.create(null); studyReadings = Object.create(null);
    function add(j, r, en) {
      if (!j || !r) return;
      if (!studyLex[j] && en) studyLex[j] = { reading: r, meaning: en };
      if (!studyReadings[j]) studyReadings[j] = r;
    }
    (D.vocab || []).concat(D.directionVocab || []).forEach(function(v) { add(v.jap, v.reading, v.meaning); });
    var extra = [
      ['何','なに','what'],['何歳','なんさい','how old'],['何時','なんじ','what time'],
      ['名前','なまえ','name'],['お名前','おなまえ','your name'],['今','いま','now'],
      ['誰','だれ','who'],['どこ','どこ','where'],['いつ','いつ','when'],
      ['どう','どう','how'],['どんな','どんな','what kind of'],['どの','どの','which'],
      ['どちら','どちら','which / where (polite)'],['いくら','いくら','how much'],
      ['いくつ','いくつ','how many / how old'],['どこに','どこに','where (location)'],
      ['日本語','にほんご','Japanese language'],['英語','えいご','English language'],
      ['好き','すき','like / fond of'],['嫌い','きらい','dislike'],
      ['住んでいます','すんでいます','live / am living'],['住んで','すんで','living'],
      ['住む','すむ','to live'],['来ました','きました','came'],
      ['来ます','きます','come'],['行きます','いきます','go'],['行って','いって','go (connecting form)'],
      ['話します','はなします','speak'],['話せます','はなせます','can speak'],
      ['話しています','はなしています','am speaking'],['話す','はなす','to speak'],
      ['食べます','たべます','eat'],['飲みます','のみます','drink'],
      ['見ます','みます','see / watch'],['聞きます','ききます','listen / ask'],
      ['読みます','よみます','read'],['書きます','かきます','write'],
      ['勉強しています','べんきょうしています','am studying'],['勉強','べんきょう','study'],
      ['通っています','かよっています','attend / go regularly'],['呼べば','よべば','if (you) call'],
      ['言います','いいます','say'],['言って','いって','say (connecting form)'],
      ['分かります','わかります','understand'],['わかります','わかります','understand'],
      ['わかりません','わかりません','do not understand'],['分かりません','わかりません','do not understand'],
      ['あります','あります','there is / have'],['います','います','there is (animate)'],
      ['します','します','do'],['ですか','ですか','polite question ending'],
      ['です','です','polite is / am / are'],['でした','でした','polite was / were'],
      ['ませんか','ませんか','polite invitation'],['か','か','question marker'],
      ['は','は','topic marker'],['が','が','subject marker'],['を','を','object marker'],
      ['に','に','to / at (destination or time)'],['で','で','at / by (place or means)'],
      ['の','の','of / possessive marker'],['と','と','and / with'],
      ['も','も','also / too'],['から','から','from / because'],['まで','まで','until / as far as'],
      ['へ','へ','toward'],['ね','ね','seeking agreement'],['よ','よ','emphasis'],
      ['かた','かた','way of doing'],['さん','さん','polite name suffix'],
      ['高校生','こうこうせい','high school student'],['学生','がくせい','student'],
      ['先生','せんせい','teacher'],['学校','がっこう','school'],['家族','かぞく','family'],
      ['趣味','しゅみ','hobby'],['誕生日','たんじょうび','birthday'],
      ['何人','なんにん','how many people'],['人','ひと','person'],
      ['年','とし','year / age'],['歳','さい','years old'],['時','じ','o’clock'],
      ['分','ふん','minute'],['今日','きょう','today'],['明日','あした','tomorrow'],
      ['昨日','きのう','yesterday'],['毎日','まいにち','every day'],
      ['右','みぎ','right'],['左','ひだり','left'],['前','まえ','front / before'],
      ['後ろ','うしろ','behind'],['先','さき','ahead'],['廊下','ろうか','hallway'],
      ['曲がって','まがって','turn (connecting form)'],['曲がります','まがります','turn'],
      ['交差点','こうさてん','intersection'],['角','かど','corner'],
      ['入口','いりぐち','entrance'],['出口','でぐち','exit'],
      ['真っすぐ','まっすぐ','straight'],['大丈夫','だいじょうぶ','all right'],
      ['お願いします','おねがいします','please / I request'],['初めまして','はじめまして','nice to meet you']
    ];
    extra.forEach(function(v) { add(v[0], v[1], v[2]); });
    (D.verbs || []).forEach(function(v) {
      var m = String(v.dict).match(/^(.+?)[（(](.+?)[）)]/);
      if (!m) return;
      add(m[1], m[2], 'to ' + v.meaning);
      var prefix = m[1].replace(/[ぁ-ん]+$/, '');
      var rp = m[2].replace(/[ぁ-ん]$/, '');
      if (prefix && m[2].length > 1) {
        [v.polite, v.negative, v.past].forEach(function(form, i) {
          var tail = ['ます','ません','ました'][i];
          var stem = String(form).replace(new RegExp(tail + '$'), '');
          var kanaTail = stem.slice(prefix.length);
          var dictTail = m[1].slice(prefix.length);
          var readingPrefix = m[2].slice(0, m[2].length - dictTail.length);
          add(form, readingPrefix + kanaTail + tail, v.meaning + (i === 1 ? ' (negative)' : i === 2 ? ' (past)' : ' (polite)'));
        });
      }
    });
    (D.questions || []).concat(D.phrases || [], D.directionPhrases || []).forEach(function(v) {
      if (v.jap && v.reading) studyReadings[v.jap] = v.reading;
    });
    (D.intro.full || []).forEach(function(j,i) { if (D.intro.reading[i]) studyReadings[j] = D.intro.reading[i]; });
    studyKeys = Object.keys(studyLex).sort(function(a,b) { return b.length-a.length; });
  }
  function studyPieces(s) {
    studyInit(); s = String(s || ''); var out = [], i = 0;
    while (i < s.length) {
      var hit = null;
      for (var k=0; k<studyKeys.length; k++) {
        var key = studyKeys[k];
        if (s.slice(i, i+key.length) === key) { hit = key; break; }
      }
      if (hit) { out.push({ text: hit, reading: studyLex[hit].reading, meaning: studyLex[hit].meaning }); i += hit.length; }
      else {
        var ch = s.charAt(i++);
        if (/[\s。、！？!?.,\[\]［］〇]/.test(ch)) { out.push({ text: ch }); continue; }
        var unknown = ch;
        while (i < s.length && /[\u4e00-\u9faf]/.test(s.charAt(i)) && !studyLex[s.charAt(i)]) unknown += s.charAt(i++);
        out.push({ text: unknown, reading: /[\u4e00-\u9faf]/.test(unknown) ? '' : unknown, meaning: '' });
      }
    }
    return out;
  }
  function studyReading(s) {
    studyInit();
    if (studyReadings[s]) return studyReadings[s];
    if (preparedReadings[s]) return preparedReadings[s];
    if (studyLex[s]) return studyLex[s].reading;
    return studyPieces(s).map(function(p) { return p.reading === undefined ? p.text : p.reading || p.text; }).join('');
  }
  function romanize(s) {
    var h = String(s || '').replace(/[ァ-ヶ]/g, function(c) { return String.fromCharCode(c.charCodeAt(0)-0x60); });
    var rows = [
      ['あいうえお','a i u e o'],['かきくけこ','ka ki ku ke ko'],['さしすせそ','sa shi su se so'],
      ['たちつてと','ta chi tsu te to'],['なにぬねの','na ni nu ne no'],['はひふへほ','ha hi fu he ho'],
      ['まみむめも','ma mi mu me mo'],['やゆよ','ya yu yo'],['らりるれろ','ra ri ru re ro'],
      ['わをん','wa o n'],['がぎぐげご','ga gi gu ge go'],['ざじずぜぞ','za ji zu ze zo'],
      ['だぢづでど','da ji zu de do'],['ばびぶべぼ','ba bi bu be bo'],['ぱぴぷぺぽ','pa pi pu pe po']
    ], map = {};
    rows.forEach(function(row) { var a = Array.from(row[0]), b = row[1].split(' '); a.forEach(function(c,i) { map[c]=b[i]; }); });
    [['き','ky'],['ぎ','gy'],['し','sh'],['じ','j'],['ち','ch'],['に','ny'],['ひ','hy'],['び','by'],['ぴ','py'],['み','my'],['り','ry']].forEach(function(p) {
      ['ゃ','ゅ','ょ'].forEach(function(c,i) { map[p[0]+c] = p[1]+['a','u','o'][i]; });
    });
    Object.assign(map, {'ふぁ':'fa','ふぃ':'fi','ふぇ':'fe','ふぉ':'fo','てぃ':'ti','でぃ':'di','うぃ':'wi','うぇ':'we','うぉ':'wo','しぇ':'she','じぇ':'je','ちぇ':'che','つぁ':'tsa','つぃ':'tsi','つぇ':'tse','つぉ':'tso','ゔ':'vu'});
    var out = '', gem = false;
    for (var i=0;i<h.length;i++) {
      var c=h.charAt(i);
      if (c==='っ') { gem=true; continue; }
      if (c==='ー') { var vowel=out.match(/[aeiou](?=[^aeiou]*$)/); if (vowel) out+=vowel[0]; continue; }
      var pair=h.slice(i,i+2), sound=map[pair] || map[c] || c;
      if (map[pair]) i++;
      if (gem && /^[a-z]/.test(sound)) { out += sound.indexOf('ch')===0 ? 't' : sound.charAt(0); gem=false; }
      if (c==='ん' && /^[aeiouy]/.test(map[h.slice(i+1,i+3)] || map[h.charAt(i+1)] || '')) sound="n'";
      out += sound;
    }
    return out;
  }
  function speakListeningWord(word) {
    var surface = word.textContent, reading = word.getAttribute('data-reading') || surface;
    var particles = { 'は': 'わ', 'を': 'お', 'へ': 'え' };
    stopAudio();
    speakText(particles[surface] || reading, 0.8);
  }
  function listeningAnswer(m) {
    var q = E.QBYID[m.qid], parts = listeningWords[m.qid] || [];
    var missed = m.rated && m.said === 'I don’t know yet';
    var sentence = parts.map(function(p) {
      if (!p.m) return esc(p.t);
      return '<button type="button" class="listen-word" data-listen-word data-reading="' + esc(p.r) +
        '" data-meaning="' + esc(p.m) + '" aria-expanded="false">' + esc(p.t) + '</button>';
    }).join('');
    if (!sentence && q) sentence = esc(q.jap);
    return '<div class="msg feedback listening-answer"><div class="listen-translation">' + esc(m.natural) + '</div>' +
      '<div class="listen-sentence" lang="ja">' + sentence + '</div>' +
      '<div class="listen-hint">Tap a word to hear it and see its meaning.</div>' +
      '<div class="listen-definition" hidden><span class="listen-definition-text" aria-live="polite"></span><button type="button" data-listen-play>▶ Play word</button></div>' +
      (!missed ? '<div class="listen-guess">Your answer: ' + esc(m.said) + '</div>' : '') +
      (!m.rated ? '<div class="meaning-rate"><div>How well did you understand it?</div><div class="meaning-rate-actions">' +
        '<button type="button" data-review-mark="got" data-qid="' + esc(m.qid) + '">Got it</button>' +
        '<button type="button" data-review-mark="partial" data-qid="' + esc(m.qid) + '">Partly</button>' +
        '<button type="button" data-review-mark="missed" data-qid="' + esc(m.qid) + '">Missed it</button></div></div>' : '') + '</div>';
  }
  // Prepared word explanations for listening questions.
  var listeningWords = {"001":[{"t":"お","r":"お","m":"polite prefix"},{"t":"名前","r":"なまえ","m":"name"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"002":[{"t":"何","r":"なん","m":"what"},{"t":"と","r":"と","m":"and / with / quotation marker"},{"t":"呼べ","r":"よべ","m":"call"},{"t":"ば","r":"ば","m":"if"},{"t":"いい","r":"いい","m":"good"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"003":[{"t":"何","r":"なん","m":"what"},{"t":"歳","r":"さい","m":"years old"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"004":[{"t":"どこ","r":"どこ","m":"where"},{"t":"から","r":"から","m":"from / because"},{"t":"来ました","r":"きました","m":"come"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"005":[{"t":"今","r":"いま","m":"now"},{"t":"どこ","r":"どこ","m":"where"},{"t":"に","r":"に","m":"to / at / in"},{"t":"住んでいます","r":"すんでいます","m":"live / reside"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"006":[{"t":"ニュージーランド","r":"にゅーじーらんど","m":"New Zealand"},{"t":"の","r":"の","m":"of / possessive marker"},{"t":"どこ","r":"どこ","m":"where"},{"t":"に","r":"に","m":"to / at / in"},{"t":"住んでいます","r":"すんでいます","m":"live / reside"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"007":[{"t":"出身","r":"しゅっしん","m":"hometown / origin"},{"t":"は","r":"は","m":"topic marker"},{"t":"どこ","r":"どこ","m":"where"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"008":[{"t":"何語","r":"なにご","m":"what language"},{"t":"を","r":"を","m":"object marker"},{"t":"話します","r":"はなします","m":"speak"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"009":[{"t":"英語","r":"えいご","m":"English language"},{"t":"を","r":"を","m":"object marker"},{"t":"話します","r":"はなします","m":"speak"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"010":[{"t":"日本","r":"にっぽん","m":"Japan"},{"t":"語","r":"ご","m":"language"},{"t":"を","r":"を","m":"object marker"},{"t":"勉強","r":"べんきょう","m":"study"},{"t":"しています","r":"しています","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"011":[{"t":"日本","r":"にっぽん","m":"Japan"},{"t":"語","r":"ご","m":"language"},{"t":"を","r":"を","m":"object marker"},{"t":"どの","r":"どの","m":"what kind of"},{"t":"くらい","r":"くらい","m":"particle"},{"t":"勉強","r":"べんきょう","m":"study"},{"t":"しています","r":"しています","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"012":[{"t":"日本","r":"にっぽん","m":"Japan"},{"t":"語","r":"ご","m":"language"},{"t":"は","r":"は","m":"topic marker"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"013":[{"t":"どう","r":"どう","m":"how"},{"t":"して","r":"して","m":"do"},{"t":"日本","r":"にっぽん","m":"Japan"},{"t":"語","r":"ご","m":"language"},{"t":"を","r":"を","m":"object marker"},{"t":"勉強","r":"べんきょう","m":"study"},{"t":"しています","r":"しています","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"014":[{"t":"日本","r":"にっぽん","m":"Japan"},{"t":"に","r":"に","m":"to / at / in"},{"t":"来た","r":"きた","m":"come"},{"t":"こと","r":"こと","m":"thing / matter"},{"t":"が","r":"が","m":"subject marker"},{"t":"あります","r":"あります","m":"exist / have"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"015":[{"t":"日本","r":"にっぽん","m":"Japan"},{"t":"は","r":"は","m":"topic marker"},{"t":"初めて","r":"はじめて","m":"for the first time"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"016":[{"t":"誕生","r":"たんじょう","m":"birth"},{"t":"日","r":"ひ","m":"day"},{"t":"は","r":"は","m":"topic marker"},{"t":"いつ","r":"いつ","m":"when"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"017":[{"t":"何","r":"なん","m":"what"},{"t":"月","r":"がつ","m":"month"},{"t":"生まれ","r":"うまれ","m":"birth / born"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"018":[{"t":"学生","r":"がくせい","m":"student"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"019":[{"t":"高校","r":"こうこう","m":"high school"},{"t":"生","r":"せい","m":"student (suffix)"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"020":[{"t":"簡単","r":"かんたん","m":"easy / simple"},{"t":"に","r":"に","m":"is / am / are"},{"t":"自己","r":"じこ","m":"self"},{"t":"紹介","r":"しょうかい","m":"introduction"},{"t":"して","r":"して","m":"do"},{"t":"もらえます","r":"もらえます","m":"receive"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"021":[{"t":"家族","r":"かぞく","m":"family"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"人","r":"にん","m":"person"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"022":[{"t":"家族","r":"かぞく","m":"family"},{"t":"に","r":"に","m":"to / at / in"},{"t":"は","r":"は","m":"topic marker"},{"t":"誰","r":"だれ","m":"who"},{"t":"が","r":"が","m":"subject marker"},{"t":"います","r":"います","m":"be doing (ongoing action)"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"023":[{"t":"兄弟","r":"きょうだい","m":"siblings"},{"t":"は","r":"は","m":"topic marker"},{"t":"います","r":"います","m":"be doing (ongoing action)"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"024":[{"t":"お","r":"お","m":"polite prefix"},{"t":"兄","r":"あに","m":"older brother"},{"t":"さん","r":"さん","m":"polite name suffix"},{"t":"は","r":"は","m":"topic marker"},{"t":"います","r":"います","m":"be doing (ongoing action)"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"025":[{"t":"お","r":"お","m":"polite prefix"},{"t":"姉","r":"あね","m":"older sister"},{"t":"さん","r":"さん","m":"polite name suffix"},{"t":"は","r":"は","m":"topic marker"},{"t":"います","r":"います","m":"be doing (ongoing action)"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"026":[{"t":"弟","r":"おとうと","m":"younger brother"},{"t":"は","r":"は","m":"topic marker"},{"t":"います","r":"います","m":"be doing (ongoing action)"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"027":[{"t":"妹","r":"いもうと","m":"younger sister"},{"t":"は","r":"は","m":"topic marker"},{"t":"います","r":"います","m":"be doing (ongoing action)"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"028":[{"t":"ご","r":"ご","m":"polite prefix"},{"t":"両親","r":"りょうしん","m":"parents"},{"t":"は","r":"は","m":"topic marker"},{"t":"どこ","r":"どこ","m":"where"},{"t":"に","r":"に","m":"to / at / in"},{"t":"住んでいます","r":"すんでいます","m":"live / reside"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"029":[{"t":"お","r":"お","m":"polite prefix"},{"t":"父","r":"ちち","m":"father"},{"t":"さん","r":"さん","m":"polite name suffix"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"を","r":"を","m":"object marker"},{"t":"しています","r":"しています","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"030":[{"t":"お","r":"お","m":"polite prefix"},{"t":"母","r":"はは","m":"mother"},{"t":"さん","r":"さん","m":"polite name suffix"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"を","r":"を","m":"object marker"},{"t":"しています","r":"しています","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"031":[{"t":"家族","r":"かぞく","m":"family"},{"t":"と","r":"と","m":"and / with / quotation marker"},{"t":"一緒","r":"いっしょ","m":"together"},{"t":"に","r":"に","m":"to / at / in"},{"t":"住んでいます","r":"すんでいます","m":"live / reside"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"032":[{"t":"ペット","r":"ぺっと","m":"pet"},{"t":"は","r":"は","m":"topic marker"},{"t":"います","r":"います","m":"be doing (ongoing action)"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"033":[{"t":"ペット","r":"ぺっと","m":"pet"},{"t":"の","r":"の","m":"of / possessive marker"},{"t":"名前","r":"なまえ","m":"name"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"034":[{"t":"ペット","r":"ぺっと","m":"pet"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"歳","r":"さい","m":"years old"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"035":[{"t":"ペット","r":"ぺっと","m":"pet"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"が","r":"が","m":"subject marker"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"036":[{"t":"週末","r":"しゅうまつ","m":"weekend"},{"t":"は","r":"は","m":"topic marker"},{"t":"家族","r":"かぞく","m":"family"},{"t":"と","r":"と","m":"and / with / quotation marker"},{"t":"何","r":"なん","m":"what"},{"t":"を","r":"を","m":"object marker"},{"t":"します","r":"します","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"037":[{"t":"家族","r":"かぞく","m":"family"},{"t":"と","r":"と","m":"and / with / quotation marker"},{"t":"よく","r":"よく","m":"often / well"},{"t":"話します","r":"はなします","m":"speak"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"038":[{"t":"家族","r":"かぞく","m":"family"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"が","r":"が","m":"subject marker"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"039":[{"t":"お","r":"お","m":"polite prefix"},{"t":"じい","r":"じい","m":"grandfather"},{"t":"さん","r":"さん","m":"polite name suffix"},{"t":"と","r":"と","m":"and / with / quotation marker"},{"t":"お","r":"お","m":"polite prefix"},{"t":"ばあ","r":"ばあ","m":"grandmother"},{"t":"さん","r":"さん","m":"polite name suffix"},{"t":"は","r":"は","m":"topic marker"},{"t":"近く","r":"ちかく","m":"nearby"},{"t":"に","r":"に","m":"to / at / in"},{"t":"住んでいます","r":"すんでいます","m":"live / reside"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"040":[{"t":"家族","r":"かぞく","m":"family"},{"t":"の","r":"の","m":"of / possessive marker"},{"t":"写真","r":"しゃしん","m":"photograph"},{"t":"を","r":"を","m":"object marker"},{"t":"見せて","r":"みせて","m":"show"},{"t":"もらえます","r":"もらえます","m":"receive"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"041":[{"t":"どこ","r":"どこ","m":"where"},{"t":"の","r":"の","m":"of / possessive marker"},{"t":"学校","r":"がっこう","m":"school"},{"t":"に","r":"に","m":"to / at / in"},{"t":"通っています","r":"かよっています","m":"attend / commute"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"042":[{"t":"学校","r":"がっこう","m":"school"},{"t":"の","r":"の","m":"of / possessive marker"},{"t":"名前","r":"なまえ","m":"name"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"043":[{"t":"何","r":"なん","m":"what"},{"t":"年","r":"ねん","m":"year"},{"t":"生","r":"せい","m":"student (suffix)"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"044":[{"t":"学校","r":"がっこう","m":"school"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"時","r":"じ","m":"time / hour"},{"t":"に","r":"に","m":"to / at / in"},{"t":"始まります","r":"はじまります","m":"start"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"045":[{"t":"学校","r":"がっこう","m":"school"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"時","r":"じ","m":"time / hour"},{"t":"に","r":"に","m":"to / at / in"},{"t":"終わります","r":"おわります","m":"finish"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"046":[{"t":"学校","r":"がっこう","m":"school"},{"t":"まで","r":"まで","m":"until / as far as"},{"t":"どう","r":"どう","m":"how"},{"t":"やって","r":"やって","m":"do"},{"t":"行きます","r":"いきます","m":"go"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"047":[{"t":"学校","r":"がっこう","m":"school"},{"t":"まで","r":"まで","m":"until / as far as"},{"t":"どの","r":"どの","m":"what kind of"},{"t":"くらい","r":"くらい","m":"particle"},{"t":"かかります","r":"かかります","m":"take (time) / cost"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"048":[{"t":"学校","r":"がっこう","m":"school"},{"t":"は","r":"は","m":"topic marker"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"049":[{"t":"好き","r":"すき","m":"like / fond of"},{"t":"な","r":"な","m":"is / am / are"},{"t":"教科","r":"きょうか","m":"school subject"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"050":[{"t":"苦手","r":"にがて","m":"not good at"},{"t":"な","r":"な","m":"is / am / are"},{"t":"教科","r":"きょうか","m":"school subject"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"051":[{"t":"何","r":"なん","m":"what"},{"t":"の","r":"の","m":"of / possessive marker"},{"t":"授業","r":"じゅぎょう","m":"class / lesson"},{"t":"が","r":"が","m":"subject marker"},{"t":"あります","r":"あります","m":"exist / have"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"052":[{"t":"今日","r":"きょう","m":"today"},{"t":"、"},{"t":"何","r":"なん","m":"what"},{"t":"の","r":"の","m":"of / possessive marker"},{"t":"授業","r":"じゅぎょう","m":"class / lesson"},{"t":"が","r":"が","m":"subject marker"},{"t":"あります","r":"あります","m":"exist / have"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"053":[{"t":"日本","r":"にっぽん","m":"Japan"},{"t":"語","r":"ご","m":"language"},{"t":"の","r":"の","m":"of / possessive marker"},{"t":"授業","r":"じゅぎょう","m":"class / lesson"},{"t":"は","r":"は","m":"topic marker"},{"t":"あります","r":"あります","m":"exist / have"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"054":[{"t":"宿題","r":"しゅくだい","m":"homework"},{"t":"は","r":"は","m":"topic marker"},{"t":"多い","r":"おおい","m":"many"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"055":[{"t":"毎日","r":"まいにち","m":"every day"},{"t":"宿題","r":"しゅくだい","m":"homework"},{"t":"を","r":"を","m":"object marker"},{"t":"します","r":"します","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"056":[{"t":"昼ご飯","r":"ひるごはん","m":"lunch"},{"t":"は","r":"は","m":"topic marker"},{"t":"どこ","r":"どこ","m":"where"},{"t":"で","r":"で","m":"at / by / using"},{"t":"食べます","r":"たべます","m":"eat"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"057":[{"t":"学校","r":"がっこう","m":"school"},{"t":"で","r":"で","m":"at / by / using"},{"t":"友達","r":"ともだち","m":"friend"},{"t":"と","r":"と","m":"and / with / quotation marker"},{"t":"何","r":"なん","m":"what"},{"t":"を","r":"を","m":"object marker"},{"t":"します","r":"します","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"058":[{"t":"制服","r":"せいふく","m":"uniform"},{"t":"を","r":"を","m":"object marker"},{"t":"着ます","r":"きます","m":"wear"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"059":[{"t":"学校","r":"がっこう","m":"school"},{"t":"に","r":"に","m":"to / at / in"},{"t":"クラブ","r":"くらぶ","m":"club"},{"t":"や","r":"や","m":"and (non-exhaustive)"},{"t":"部","r":"ぶ","m":"club / section"},{"t":"活動","r":"かつどう","m":"activity"},{"t":"が","r":"が","m":"subject marker"},{"t":"あります","r":"あります","m":"exist / have"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"060":[{"t":"先生","r":"せんせい","m":"teacher"},{"t":"は","r":"は","m":"topic marker"},{"t":"優しい","r":"やさしい","m":"kind / gentle"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"061":[{"t":"趣味","r":"しゅみ","m":"hobby"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"062":[{"t":"休み","r":"やすみ","m":"rest / day off"},{"t":"の","r":"の","m":"of / possessive marker"},{"t":"日","r":"ひ","m":"day"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"を","r":"を","m":"object marker"},{"t":"します","r":"します","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"063":[{"t":"ゲーム","r":"げーむ","m":"game"},{"t":"を","r":"を","m":"object marker"},{"t":"します","r":"します","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"064":[{"t":"どんな","r":"どんな","m":"what kind of"},{"t":"ゲーム","r":"げーむ","m":"game"},{"t":"が","r":"が","m":"subject marker"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"065":[{"t":"どの","r":"どの","m":"what kind of"},{"t":"ゲーム","r":"げーむ","m":"game"},{"t":"を","r":"を","m":"object marker"},{"t":"よく","r":"よく","m":"good"},{"t":"します","r":"します","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"066":[{"t":"アニメ","r":"あにめ","m":"anime"},{"t":"を","r":"を","m":"object marker"},{"t":"見ます","r":"みます","m":"see / watch"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"067":[{"t":"どんな","r":"どんな","m":"what kind of"},{"t":"アニメ","r":"あにめ","m":"anime"},{"t":"が","r":"が","m":"subject marker"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"068":[{"t":"好き","r":"すき","m":"like / fond of"},{"t":"な","r":"な","m":"is / am / are"},{"t":"アニメ","r":"あにめ","m":"anime"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"069":[{"t":"映画","r":"えいが","m":"movie"},{"t":"を","r":"を","m":"object marker"},{"t":"よく","r":"よく","m":"often / well"},{"t":"見ます","r":"みます","m":"see / watch"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"070":[{"t":"どんな","r":"どんな","m":"what kind of"},{"t":"映画","r":"えいが","m":"movie"},{"t":"が","r":"が","m":"subject marker"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"071":[{"t":"音楽","r":"おんがく","m":"music"},{"t":"を","r":"を","m":"object marker"},{"t":"聞きます","r":"ききます","m":"listen / ask"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"072":[{"t":"どんな","r":"どんな","m":"what kind of"},{"t":"音楽","r":"おんがく","m":"music"},{"t":"が","r":"が","m":"subject marker"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"073":[{"t":"好き","r":"すき","m":"like / fond of"},{"t":"な","r":"な","m":"is / am / are"},{"t":"歌手","r":"かしゅ","m":"singer"},{"t":"は","r":"は","m":"topic marker"},{"t":"誰","r":"だれ","m":"who"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"074":[{"t":"本","r":"ほん","m":"book"},{"t":"を","r":"を","m":"object marker"},{"t":"読みます","r":"よみます","m":"read"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"075":[{"t":"どんな","r":"どんな","m":"what kind of"},{"t":"本","r":"ほん","m":"book"},{"t":"が","r":"が","m":"subject marker"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"076":[{"t":"スポーツ","r":"すぽーつ","m":"sports"},{"t":"を","r":"を","m":"object marker"},{"t":"します","r":"します","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"077":[{"t":"どんな","r":"どんな","m":"what kind of"},{"t":"スポーツ","r":"すぽーつ","m":"sports"},{"t":"が","r":"が","m":"subject marker"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"078":[{"t":"チェス","r":"ちぇす","m":"chess"},{"t":"を","r":"を","m":"object marker"},{"t":"します","r":"します","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"079":[{"t":"料理","r":"りょうり","m":"cooking / dish"},{"t":"を","r":"を","m":"object marker"},{"t":"する","r":"する","m":"to do"},{"t":"の","r":"の","m":"of / possessive marker"},{"t":"が","r":"が","m":"subject marker"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"080":[{"t":"絵","r":"え","m":"picture"},{"t":"を","r":"を","m":"object marker"},{"t":"描く","r":"えがく","m":"draw"},{"t":"の","r":"の","m":"of / possessive marker"},{"t":"が","r":"が","m":"subject marker"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"081":[{"t":"毎朝","r":"まいあさ","m":"every morning"},{"t":"何時","r":"なんどき","m":"what time"},{"t":"に","r":"に","m":"to / at / in"},{"t":"起きます","r":"おきます","m":"get up / wake up"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"082":[{"t":"毎晩","r":"まいばん","m":"every evening"},{"t":"何","r":"なん","m":"what"},{"t":"時","r":"じ","m":"time / hour"},{"t":"に","r":"に","m":"to / at / in"},{"t":"寝ます","r":"ねます","m":"sleep / go to bed"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"083":[{"t":"朝ご飯","r":"あさごはん","m":"breakfast"},{"t":"を","r":"を","m":"object marker"},{"t":"食べます","r":"たべます","m":"eat"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"084":[{"t":"朝ご飯","r":"あさごはん","m":"breakfast"},{"t":"に","r":"に","m":"to / at / in"},{"t":"何","r":"なん","m":"what"},{"t":"を","r":"を","m":"object marker"},{"t":"食べます","r":"たべます","m":"eat"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"085":[{"t":"毎日","r":"まいにち","m":"every day"},{"t":"何","r":"なん","m":"what"},{"t":"を","r":"を","m":"object marker"},{"t":"します","r":"します","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"086":[{"t":"朝","r":"あさ","m":"morning"},{"t":"は","r":"は","m":"topic marker"},{"t":"忙しい","r":"いそがしい","m":"busy"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"087":[{"t":"夜","r":"よる","m":"night"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"を","r":"を","m":"object marker"},{"t":"します","r":"します","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"088":[{"t":"毎日","r":"まいにち","m":"every day"},{"t":"勉強","r":"べんきょう","m":"study"},{"t":"します","r":"します","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"089":[{"t":"どの","r":"どの","m":"what kind of"},{"t":"くらい","r":"くらい","m":"particle"},{"t":"勉強","r":"べんきょう","m":"study"},{"t":"します","r":"します","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"090":[{"t":"いつ","r":"いつ","m":"when"},{"t":"日本","r":"にっぽん","m":"Japan"},{"t":"語","r":"ご","m":"language"},{"t":"を","r":"を","m":"object marker"},{"t":"勉強","r":"べんきょう","m":"study"},{"t":"します","r":"します","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"091":[{"t":"どこ","r":"どこ","m":"where"},{"t":"で","r":"で","m":"at / by / using"},{"t":"日本","r":"にっぽん","m":"Japan"},{"t":"語","r":"ご","m":"language"},{"t":"を","r":"を","m":"object marker"},{"t":"勉強","r":"べんきょう","m":"study"},{"t":"します","r":"します","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"092":[{"t":"今日","r":"きょう","m":"today"},{"t":"は","r":"は","m":"topic marker"},{"t":"何曜","r":"なんよう","m":"what day of the week"},{"t":"日","r":"ひ","m":"day"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"093":[{"t":"今日","r":"きょう","m":"today"},{"t":"の","r":"の","m":"of / possessive marker"},{"t":"天気","r":"てんき","m":"weather"},{"t":"は","r":"は","m":"topic marker"},{"t":"どう","r":"どう","m":"how"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"094":[{"t":"明日","r":"あす","m":"tomorrow"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"を","r":"を","m":"object marker"},{"t":"します","r":"します","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"095":[{"t":"昨日","r":"きのう","m":"yesterday"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"を","r":"を","m":"object marker"},{"t":"しました","r":"しました","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"096":[{"t":"今","r":"いま","m":"now"},{"t":"、"},{"t":"何","r":"なん","m":"what"},{"t":"を","r":"を","m":"object marker"},{"t":"しています","r":"しています","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"097":[{"t":"いつ","r":"いつ","m":"when"},{"t":"家","r":"や","m":"home / house"},{"t":"に","r":"に","m":"to / at / in"},{"t":"帰ります","r":"かえります","m":"return / go home"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"098":[{"t":"家","r":"いえ","m":"home / house"},{"t":"に","r":"に","m":"to / at / in"},{"t":"帰って","r":"かえって","m":"return / go home"},{"t":"から","r":"から","m":"from / because"},{"t":"何","r":"なん","m":"what"},{"t":"を","r":"を","m":"object marker"},{"t":"します","r":"します","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"099":[{"t":"週末","r":"しゅうまつ","m":"weekend"},{"t":"は","r":"は","m":"topic marker"},{"t":"忙しい","r":"いそがしい","m":"busy"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"100":[{"t":"休み","r":"やすみ","m":"rest / day off"},{"t":"の","r":"の","m":"of / possessive marker"},{"t":"日","r":"ひ","m":"day"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"時","r":"じ","m":"time / hour"},{"t":"に","r":"に","m":"to / at / in"},{"t":"起きます","r":"おきます","m":"get up / wake up"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"101":[{"t":"好き","r":"すき","m":"like / fond of"},{"t":"な","r":"な","m":"is / am / are"},{"t":"食べ物","r":"たべもの","m":"food"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"102":[{"t":"好き","r":"すき","m":"like / fond of"},{"t":"な","r":"な","m":"is / am / are"},{"t":"飲み物","r":"のみもの","m":"drink"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"103":[{"t":"嫌い","r":"きらい","m":"dislike"},{"t":"な","r":"な","m":"is / am / are"},{"t":"食べ物","r":"たべもの","m":"food"},{"t":"は","r":"は","m":"topic marker"},{"t":"あります","r":"あります","m":"exist / have"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"104":[{"t":"辛い","r":"つらい","m":"spicy"},{"t":"食べ物","r":"たべもの","m":"food"},{"t":"は","r":"は","m":"topic marker"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"105":[{"t":"日本","r":"にっぽん","m":"Japan"},{"t":"料理","r":"りょうり","m":"cooking / dish"},{"t":"は","r":"は","m":"topic marker"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"106":[{"t":"寿司","r":"すし","m":"sushi"},{"t":"は","r":"は","m":"topic marker"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"107":[{"t":"ラーメン","r":"らーめん","m":"ramen"},{"t":"は","r":"は","m":"topic marker"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"108":[{"t":"何","r":"なん","m":"what"},{"t":"を","r":"を","m":"object marker"},{"t":"食べたいです","r":"たべたいです","m":"eat"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"109":[{"t":"何","r":"なん","m":"what"},{"t":"を","r":"を","m":"object marker"},{"t":"飲みたいです","r":"のみたいです","m":"drink"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"110":[{"t":"昼ご飯","r":"ひるごはん","m":"lunch"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"を","r":"を","m":"object marker"},{"t":"食べます","r":"たべます","m":"eat"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"111":[{"t":"晩ご飯","r":"ばんごはん","m":"dinner"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"を","r":"を","m":"object marker"},{"t":"食べます","r":"たべます","m":"eat"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"112":[{"t":"よく","r":"よく","m":"often / well"},{"t":"料理","r":"りょうり","m":"cooking / dish"},{"t":"を","r":"を","m":"object marker"},{"t":"します","r":"します","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"113":[{"t":"料理","r":"りょうり","m":"cooking / dish"},{"t":"は","r":"は","m":"topic marker"},{"t":"得意","r":"とくい","m":"good at"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"114":[{"t":"水","r":"みず","m":"water"},{"t":"を","r":"を","m":"object marker"},{"t":"よく","r":"よく","m":"often / well"},{"t":"飲みます","r":"のみます","m":"drink"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"115":[{"t":"コーヒー","r":"こーひー","m":"coffee"},{"t":"と","r":"と","m":"and / with / quotation marker"},{"t":"お","r":"お","m":"polite prefix"},{"t":"茶","r":"ちゃ","m":"tea"},{"t":"、"},{"t":"どちら","r":"どちら","m":"which way / which one (polite)"},{"t":"が","r":"が","m":"subject marker"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"116":[{"t":"レストラン","r":"れすとらん","m":"restaurant"},{"t":"で","r":"で","m":"at / by / using"},{"t":"何","r":"なん","m":"what"},{"t":"を","r":"を","m":"object marker"},{"t":"よく","r":"よく","m":"often / well"},{"t":"注文","r":"ちゅうもん","m":"order"},{"t":"します","r":"します","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"117":[{"t":"何","r":"なん","m":"what"},{"t":"を","r":"を","m":"object marker"},{"t":"注文","r":"ちゅうもん","m":"order"},{"t":"します","r":"します","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"118":[{"t":"これ","r":"これ","m":"this"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"119":[{"t":"お","r":"お","m":"polite prefix"},{"t":"すすめ","r":"すすめ","m":"recommend"},{"t":"の","r":"の","m":"of / possessive marker"},{"t":"食べ物","r":"たべもの","m":"food"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"120":[{"t":"これ","r":"これ","m":"this"},{"t":"は","r":"は","m":"topic marker"},{"t":"いくら","r":"いくら","m":"how much"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"121":[{"t":"何","r":"なん","m":"what"},{"t":"が","r":"が","m":"subject marker"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"122":[{"t":"一番","r":"いちばん","m":"most / number one"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"な","r":"な","m":"is / am / are"},{"t":"もの","r":"もの","m":"thing"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"123":[{"t":"嫌い","r":"きらい","m":"dislike"},{"t":"な","r":"な","m":"is / am / are"},{"t":"もの","r":"もの","m":"thing"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"124":[{"t":"犬","r":"いぬ","m":"dog"},{"t":"と","r":"と","m":"and / with / quotation marker"},{"t":"猫","r":"ねこ","m":"cat"},{"t":"、"},{"t":"どちら","r":"どちら","m":"which way / which one (polite)"},{"t":"が","r":"が","m":"subject marker"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"125":[{"t":"夏","r":"なつ","m":"summer"},{"t":"と","r":"と","m":"and / with / quotation marker"},{"t":"冬","r":"ふゆ","m":"winter"},{"t":"、"},{"t":"どちら","r":"どちら","m":"which way / which one (polite)"},{"t":"が","r":"が","m":"subject marker"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"126":[{"t":"朝","r":"あさ","m":"morning"},{"t":"と","r":"と","m":"and / with / quotation marker"},{"t":"夜","r":"よる","m":"night"},{"t":"、"},{"t":"どちら","r":"どちら","m":"which way / which one (polite)"},{"t":"が","r":"が","m":"subject marker"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"127":[{"t":"大きい","r":"おおきい","m":"big"},{"t":"町","r":"まち","m":"town"},{"t":"と","r":"と","m":"and / with / quotation marker"},{"t":"小さい","r":"ちいさい","m":"small"},{"t":"町","r":"まち","m":"town"},{"t":"、"},{"t":"どちら","r":"どちら","m":"which way / which one (polite)"},{"t":"が","r":"が","m":"subject marker"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"128":[{"t":"日本","r":"にっぽん","m":"Japan"},{"t":"語","r":"ご","m":"language"},{"t":"と","r":"と","m":"and / with / quotation marker"},{"t":"英語","r":"えいご","m":"English language"},{"t":"、"},{"t":"どちら","r":"どちら","m":"which way / which one (polite)"},{"t":"が","r":"が","m":"subject marker"},{"t":"難しい","r":"むずかしい","m":"difficult"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"129":[{"t":"どんな","r":"どんな","m":"what kind of"},{"t":"人","r":"ひと","m":"person"},{"t":"が","r":"が","m":"subject marker"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"130":[{"t":"今日","r":"きょう","m":"today"},{"t":"は","r":"は","m":"topic marker"},{"t":"楽しい","r":"たのしい","m":"fun"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"131":[{"t":"日本","r":"にっぽん","m":"Japan"},{"t":"の","r":"の","m":"of / possessive marker"},{"t":"どこ","r":"どこ","m":"where"},{"t":"に","r":"に","m":"to / at / in"},{"t":"行きたいです","r":"いきたいです","m":"go"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"132":[{"t":"何","r":"なん","m":"what"},{"t":"を","r":"を","m":"object marker"},{"t":"したいです","r":"したいです","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"133":[{"t":"何","r":"なん","m":"what"},{"t":"を","r":"を","m":"object marker"},{"t":"買いたいです","r":"かいたいです","m":"buy"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"134":[{"t":"どんな","r":"どんな","m":"what kind of"},{"t":"映画","r":"えいが","m":"movie"},{"t":"を","r":"を","m":"object marker"},{"t":"見たいです","r":"みたいです","m":"see / watch"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"135":[{"t":"どんな","r":"どんな","m":"what kind of"},{"t":"食べ物","r":"たべもの","m":"food"},{"t":"を","r":"を","m":"object marker"},{"t":"食べたいです","r":"たべたいです","m":"eat"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"136":[{"t":"何","r":"なん","m":"what"},{"t":"が","r":"が","m":"subject marker"},{"t":"面白い","r":"おもしろい","m":"interesting"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"137":[{"t":"何","r":"なん","m":"what"},{"t":"が","r":"が","m":"subject marker"},{"t":"難しい","r":"むずかしい","m":"difficult"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"138":[{"t":"何","r":"なん","m":"what"},{"t":"が","r":"が","m":"subject marker"},{"t":"簡単","r":"かんたん","m":"easy / simple"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"139":[{"t":"これ","r":"これ","m":"this"},{"t":"は","r":"は","m":"topic marker"},{"t":"どう","r":"どう","m":"how"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"140":[{"t":"それ","r":"それ","m":"that (near the listener)"},{"t":"に","r":"に","m":"to / at / in"},{"t":"ついて","r":"ついて","m":"arrive / be attached"},{"t":"どう","r":"どう","m":"how"},{"t":"思います","r":"おもいます","m":"think"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"141":[{"t":"友達","r":"ともだち","m":"friend"},{"t":"は","r":"は","m":"topic marker"},{"t":"います","r":"います","m":"be doing (ongoing action)"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"142":[{"t":"親友","r":"しんゆう","m":"close friend"},{"t":"の","r":"の","m":"of / possessive marker"},{"t":"名前","r":"なまえ","m":"name"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"143":[{"t":"友達","r":"ともだち","m":"friend"},{"t":"と","r":"と","m":"and / with / quotation marker"},{"t":"よく","r":"よく","m":"often / well"},{"t":"何","r":"なん","m":"what"},{"t":"を","r":"を","m":"object marker"},{"t":"します","r":"します","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"144":[{"t":"友達","r":"ともだち","m":"friend"},{"t":"と","r":"と","m":"and / with / quotation marker"},{"t":"どこ","r":"どこ","m":"where"},{"t":"に","r":"に","m":"to / at / in"},{"t":"行きます","r":"いきます","m":"go"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"145":[{"t":"友達","r":"ともだち","m":"friend"},{"t":"と","r":"と","m":"and / with / quotation marker"},{"t":"ゲーム","r":"げーむ","m":"game"},{"t":"を","r":"を","m":"object marker"},{"t":"します","r":"します","m":"do"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"146":[{"t":"友達","r":"ともだち","m":"friend"},{"t":"と","r":"と","m":"and / with / quotation marker"},{"t":"アニメ","r":"あにめ","m":"anime"},{"t":"を","r":"を","m":"object marker"},{"t":"見ます","r":"みます","m":"see / watch"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"147":[{"t":"友達","r":"ともだち","m":"friend"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"が","r":"が","m":"subject marker"},{"t":"好き","r":"すき","m":"like / fond of"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"148":[{"t":"友達","r":"ともだち","m":"friend"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"歳","r":"さい","m":"years old"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"149":[{"t":"友達","r":"ともだち","m":"friend"},{"t":"は","r":"は","m":"topic marker"},{"t":"どこ","r":"どこ","m":"where"},{"t":"に","r":"に","m":"to / at / in"},{"t":"住んでいます","r":"すんでいます","m":"live / reside"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"150":[{"t":"今日","r":"きょう","m":"today"},{"t":"は","r":"は","m":"topic marker"},{"t":"誰","r":"だれ","m":"who"},{"t":"と","r":"と","m":"and / with / quotation marker"},{"t":"来ました","r":"きました","m":"come"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"151":[{"t":"今日","r":"きょう","m":"today"},{"t":"は","r":"は","m":"topic marker"},{"t":"一人","r":"ひとり","m":"one person / alone"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"152":[{"t":"一緒","r":"いっしょ","m":"together"},{"t":"に","r":"に","m":"to / at / in"},{"t":"行きません","r":"いきません","m":"go"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"153":[{"t":"一緒","r":"いっしょ","m":"together"},{"t":"に","r":"に","m":"to / at / in"},{"t":"写真","r":"しゃしん","m":"photograph"},{"t":"を","r":"を","m":"object marker"},{"t":"撮りません","r":"とりません","m":"take"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"154":[{"t":"今","r":"いま","m":"now"},{"t":"、"},{"t":"時間","r":"じかん","m":"time / hours"},{"t":"が","r":"が","m":"subject marker"},{"t":"あります","r":"あります","m":"exist / have"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"155":[{"t":"ちょっと","r":"ちょっと","m":"a little / just a moment"},{"t":"話して","r":"はなして","m":"speak"},{"t":"も","r":"も","m":"also / too"},{"t":"いい","r":"いい","m":"good"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"156":[{"t":"何","r":"なん","m":"what"},{"t":"か","r":"か","m":"question marker"},{"t":"質問","r":"しつもん","m":"question"},{"t":"が","r":"が","m":"subject marker"},{"t":"あります","r":"あります","m":"exist / have"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"157":[{"t":"私","r":"わたくし","m":"I / me"},{"t":"に","r":"に","m":"to / at / in"},{"t":"何","r":"なん","m":"what"},{"t":"か","r":"か","m":"question marker"},{"t":"質問","r":"しつもん","m":"question"},{"t":"が","r":"が","m":"subject marker"},{"t":"あります","r":"あります","m":"exist / have"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"158":[{"t":"何","r":"なん","m":"what"},{"t":"時","r":"じ","m":"time / hour"},{"t":"に","r":"に","m":"to / at / in"},{"t":"会います","r":"あいます","m":"meet"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"159":[{"t":"どこ","r":"どこ","m":"where"},{"t":"で","r":"で","m":"at / by / using"},{"t":"会います","r":"あいます","m":"meet"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"160":[{"t":"また","r":"また","m":"again"},{"t":"明日","r":"あす","m":"tomorrow"},{"t":"会えます","r":"あえます","m":"meet"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"161":[{"t":"日本","r":"にっぽん","m":"Japan"},{"t":"の","r":"の","m":"of / possessive marker"},{"t":"どこ","r":"どこ","m":"where"},{"t":"に","r":"に","m":"to / at / in"},{"t":"行きたいです","r":"いきたいです","m":"go"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"162":[{"t":"東京","r":"とうきょう","m":"Tokyo"},{"t":"に","r":"に","m":"to / at / in"},{"t":"行きたいです","r":"いきたいです","m":"go"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"163":[{"t":"どこ","r":"どこ","m":"where"},{"t":"に","r":"に","m":"to / at / in"},{"t":"行きました","r":"いきました","m":"go"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"164":[{"t":"ここ","r":"ここ","m":"here"},{"t":"は","r":"は","m":"topic marker"},{"t":"どこ","r":"どこ","m":"where"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"165":[{"t":"駅","r":"えき","m":"station"},{"t":"は","r":"は","m":"topic marker"},{"t":"どこ","r":"どこ","m":"where"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"166":[{"t":"トイレ","r":"といれ","m":"toilet / bathroom"},{"t":"は","r":"は","m":"topic marker"},{"t":"どこ","r":"どこ","m":"where"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"167":[{"t":"近く","r":"ちかく","m":"nearby"},{"t":"に","r":"に","m":"to / at / in"},{"t":"コンビニ","r":"こんびに","m":"convenience store"},{"t":"が","r":"が","m":"subject marker"},{"t":"あります","r":"あります","m":"exist / have"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"168":[{"t":"ここ","r":"ここ","m":"here"},{"t":"から","r":"から","m":"from / because"},{"t":"駅","r":"えき","m":"station"},{"t":"まで","r":"まで","m":"until / as far as"},{"t":"どの","r":"どの","m":"what kind of"},{"t":"くらい","r":"くらい","m":"particle"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"169":[{"t":"駅","r":"えき","m":"station"},{"t":"まで","r":"まで","m":"until / as far as"},{"t":"どう","r":"どう","m":"how"},{"t":"やって","r":"やって","m":"do"},{"t":"行きます","r":"いきます","m":"go"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"170":[{"t":"この","r":"この","m":"this… (before a noun)"},{"t":"バス","r":"ばす","m":"bus"},{"t":"は","r":"は","m":"topic marker"},{"t":"駅","r":"えき","m":"station"},{"t":"に","r":"に","m":"to / at / in"},{"t":"行きます","r":"いきます","m":"go"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"171":[{"t":"電車","r":"でんしゃ","m":"train"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"時","r":"じ","m":"time / hour"},{"t":"に","r":"に","m":"to / at / in"},{"t":"来ます","r":"きます","m":"come"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"172":[{"t":"切符","r":"きっぷ","m":"ticket"},{"t":"は","r":"は","m":"topic marker"},{"t":"いくら","r":"いくら","m":"how much"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"173":[{"t":"どこ","r":"どこ","m":"where"},{"t":"で","r":"で","m":"at / by / using"},{"t":"切符","r":"きっぷ","m":"ticket"},{"t":"を","r":"を","m":"object marker"},{"t":"買います","r":"かいます","m":"buy"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"174":[{"t":"この","r":"この","m":"this… (before a noun)"},{"t":"道","r":"みち","m":"road / way"},{"t":"で","r":"で","m":"at / by / using"},{"t":"合っています","r":"あっています","m":"match / fit"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"175":[{"t":"右","r":"みぎ","m":"right"},{"t":"に","r":"に","m":"to / at / in"},{"t":"曲がります","r":"まがります","m":"turn"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"176":[{"t":"左","r":"ひだり","m":"left"},{"t":"に","r":"に","m":"to / at / in"},{"t":"曲がります","r":"まがります","m":"turn"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"177":[{"t":"まっすぐ","r":"まっすぐ","m":"straight ahead"},{"t":"行け","r":"いけ","m":"go"},{"t":"ば","r":"ば","m":"if"},{"t":"いい","r":"いい","m":"good"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"178":[{"t":"ここ","r":"ここ","m":"here"},{"t":"で","r":"で","m":"at / by / using"},{"t":"降ります","r":"おります","m":"get off / descend"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"179":[{"t":"写真","r":"しゃしん","m":"photograph"},{"t":"を","r":"を","m":"object marker"},{"t":"撮って","r":"とって","m":"take"},{"t":"も","r":"も","m":"also / too"},{"t":"いい","r":"いい","m":"good"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"180":[{"t":"お","r":"お","m":"polite prefix"},{"t":"すすめ","r":"すすめ","m":"recommend"},{"t":"の","r":"の","m":"of / possessive marker"},{"t":"場所","r":"ばしょ","m":"place"},{"t":"は","r":"は","m":"topic marker"},{"t":"どこ","r":"どこ","m":"where"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"181":[{"t":"これ","r":"これ","m":"this"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"182":[{"t":"これ","r":"これ","m":"this"},{"t":"を","r":"を","m":"object marker"},{"t":"買えます","r":"かえます","m":"buy"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"183":[{"t":"カード","r":"かーど","m":"card"},{"t":"は","r":"は","m":"topic marker"},{"t":"使えます","r":"つかえます","m":"use"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"184":[{"t":"英語","r":"えいご","m":"English language"},{"t":"を","r":"を","m":"object marker"},{"t":"話せます","r":"はなせます","m":"speak"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"185":[{"t":"日本","r":"にっぽん","m":"Japan"},{"t":"語","r":"ご","m":"language"},{"t":"が","r":"が","m":"subject marker"},{"t":"わかります","r":"わかります","m":"understand"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"186":[{"t":"もう","r":"もう","m":"already / anymore"},{"t":"一","r":"いち","m":"one"},{"t":"度","r":"ど","m":"time / occasion"},{"t":"言って","r":"いって","m":"say"},{"t":"もらえます","r":"もらえます","m":"receive"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"187":[{"t":"もう","r":"もう","m":"already / anymore"},{"t":"少し","r":"すこし","m":"a little"},{"t":"ゆっくり","r":"ゆっくり","m":"slowly"},{"t":"話して","r":"はなして","m":"speak"},{"t":"もらえます","r":"もらえます","m":"receive"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"188":[{"t":"これ","r":"これ","m":"this"},{"t":"は","r":"は","m":"topic marker"},{"t":"どう","r":"どう","m":"how"},{"t":"読みます","r":"よみます","m":"read"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"189":[{"t":"どう","r":"どう","m":"how"},{"t":"いう","r":"いう","m":"say"},{"t":"意味","r":"いみ","m":"meaning"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"190":[{"t":"何","r":"なん","m":"what"},{"t":"と","r":"と","m":"and / with / quotation marker"},{"t":"言いました","r":"いいました","m":"say"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"191":[{"t":"これ","r":"これ","m":"this"},{"t":"は","r":"は","m":"topic marker"},{"t":"日本","r":"にっぽん","m":"Japan"},{"t":"語","r":"ご","m":"language"},{"t":"で","r":"で","m":"at / by / using"},{"t":"何","r":"なん","m":"what"},{"t":"と","r":"と","m":"and / with / quotation marker"},{"t":"言います","r":"いいます","m":"say"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"192":[{"t":"これ","r":"これ","m":"this"},{"t":"は","r":"は","m":"topic marker"},{"t":"英語","r":"えいご","m":"English language"},{"t":"で","r":"で","m":"at / by / using"},{"t":"何","r":"なん","m":"what"},{"t":"と","r":"と","m":"and / with / quotation marker"},{"t":"言います","r":"いいます","m":"say"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"193":[{"t":"これ","r":"これ","m":"this"},{"t":"は","r":"は","m":"topic marker"},{"t":"正しい","r":"ただしい","m":"correct"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"194":[{"t":"今日","r":"きょう","m":"today"},{"t":"の","r":"の","m":"of / possessive marker"},{"t":"授業","r":"じゅぎょう","m":"class / lesson"},{"t":"は","r":"は","m":"topic marker"},{"t":"何","r":"なん","m":"what"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"195":[{"t":"先生","r":"せんせい","m":"teacher"},{"t":"は","r":"は","m":"topic marker"},{"t":"どこ","r":"どこ","m":"where"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"196":[{"t":"どこ","r":"どこ","m":"where"},{"t":"に","r":"に","m":"to / at / in"},{"t":"座れ","r":"すわれ","m":"sit"},{"t":"ば","r":"ば","m":"if"},{"t":"いい","r":"いい","m":"good"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"197":[{"t":"何","r":"なん","m":"what"},{"t":"ページ","r":"ぺーじ","m":"page"},{"t":"を","r":"を","m":"object marker"},{"t":"開きます","r":"ひらきます","m":"open"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"198":[{"t":"何","r":"なん","m":"what"},{"t":"を","r":"を","m":"object marker"},{"t":"持って","r":"もって","m":"hold"},{"t":"きます","r":"きます","m":"come"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"199":[{"t":"これ","r":"これ","m":"this"},{"t":"は","r":"は","m":"topic marker"},{"t":"どこ","r":"どこ","m":"where"},{"t":"に","r":"に","m":"to / at / in"},{"t":"置きます","r":"おきます","m":"put"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}],"200":[{"t":"どう","r":"どう","m":"how"},{"t":"すれ","r":"すれ","m":"do"},{"t":"ば","r":"ば","m":"if"},{"t":"いい","r":"いい","m":"good"},{"t":"です","r":"です","m":"polite is / am / are"},{"t":"か","r":"か","m":"question marker"},{"t":"。"}]};
  // End prepared listening word explanations.
  function wordBreakdown(j) {
    var parts = studyPieces(j).filter(function(p) { return p.meaning || (p.reading && /[\u4e00-\u9faf]/.test(p.text)); });
    if (!parts.length) return '';
    return '<details class="word-breakdown" open><summary>Word by word</summary><div class="word-parts">' +
      parts.map(function(p) { return '<div class="word-part"><b>' + esc(p.text) + '</b><small>' +
        esc(p.reading && p.reading !== p.text ? p.reading : '') + '</small><span>' + esc(p.meaning || 'See sentence translation') + '</span></div>'; }).join('') + '</div></details>';
  }

  function metaHtml(q, script) {
    var cat = CATS[q.cat] || { name: '', jap: '' };
    return '<div class="q-meta"><span class="qid"' + (q.id === 'INTRO' ? ' title="Self-introduction"' : '') + '>' + (q.id === 'INTRO' ? 'じこしょうかい' : '#' + esc(q.id)) + '</span>' +
      '<span class="dot">·</span><span>' + esc(cat.name) + '</span>' +
      '<span class="dot">·</span><span>' + esc(q.level === 'A1_stretch' ? 'A1 stretch' : 'A1') + '</span>' +
      (S && S.mode === 'test' ? '' : '<button type="button" class="speak-btn" data-act="replay" title="Play this question">▶ きく</button>' +
      '<button type="button" class="speak-btn" data-act="flip" title="Toggle kana / kanji">' + (script === 'kana' ? 'かんじで' : 'かなで') + '</button>') + '</div>';
  }

  /* Hover-to-translate: wrap known vocabulary words in the Japanese text with a tooltip
     (reading + English meaning). Built from the 100-word core vocabulary in the pack. */
  var GLOSS = null, GLOSS_KEYS = null;
  function buildGloss() {
    if (GLOSS) return;
    GLOSS = {};
    var add = function (k, v) { if (k && k.length >= 2 && !(k in GLOSS)) GLOSS[k] = v; };
    D.vocab.forEach(function (v) {
      var j = String(v.jap || '');
      if (!/[\u4e00-\u9faf]/.test(j)) return;
      var entry = { reading: v.reading, meaning: v.meaning };
      add(j, entry);
      var stem = j.replace(/[ぁ-ん]+$/, '');
      if (stem !== j && stem.length >= 2) add(stem, entry);
    });
    GLOSS_KEYS = Object.keys(GLOSS).sort(function (a, b) { return b.length - a.length; });
  }
  function glossHtml(text) {
    text = String(text == null ? '' : text);
    buildGloss();
    var out = '', i = 0;
    while (i < text.length) {
      var hit = null;
      for (var k = 0; k < GLOSS_KEYS.length; k++) {
        var key = GLOSS_KEYS[k];
        if (text.substr(i, key.length) === key) { hit = key; break; }
      }
      if (hit) {
        var g = GLOSS[hit];
        out += '<span class="gl" title="' + esc(g.reading + ' — ' + g.meaning) + '">' + esc(hit) + '</span>';
        i += hit.length;
      } else {
        out += esc(text.charAt(i));
        i++;
      }
    }
    return out;
  }

  function blockHtml(b, m) {
    var rv = m.reveal || { jp: true, reading: true, english: false };
    var kana = !!(m.qcard && m.script === 'kana' && b.reading && b.reading !== b.jp);
    var big = kana ? b.reading : b.jp;
    var sub = kana ? b.jp : b.reading;
    var html = '';
    if (m.qcard) html += metaHtml(m.q, m.script);
    if (m.qcard && !kana && sub && !(S && S.mode === 'test' && !rv.reading)) {
      if (!rv.reading) html += '<div class="reading locked">よみかた — hidden until you answer</div>';
      else html += '<div class="reading kanji furigana-reading"><span>よみかた</span>' + esc(sub) + '</div>';
    }
    if (big) {
      if (m.qcard && !rv.jp) {
        html += '<div class="jp-big jp-hidden">🎧 リスニング<span>Listen first, then answer. Press 「あ よみかた」 if you need the reading.</span></div>';
      } else {
        var tAttr = (m.qcard && b.english && rv.english) ? ' title="' + esc(b.english) + '"' : '';
        html += '<div class="jp-big"' + tAttr + '>' + glossHtml(big) + '</div>';
      }
    }
    if (sub && (!m.qcard || kana)) {
      if (m.qcard && !rv.reading) html += '<div class="reading locked">' + (kana ? 'かんじ' : 'よみかた') + ' — hidden until you answer</div>';
      else html += '<div class="reading' + (kana ? ' kanji' : '') + '">' + esc(sub) + '</div>';
    }
    if (b.english) {
      if (rv.english) html += '<div class="english">' + esc(b.english) + '</div>';
      else if (m.qcard) html += '<div class="english locked">English — hidden until you answer</div>';
    }
    if (m.qcard) {
      var task = S && S.mode === 'test'
        ? 'No hints: type the English meaning, then press Send to reveal the translation.'
        : (S && S.mode === 'meaning'
          ? 'Type or say the English meaning, then press Send to check your guess.'
          : (S && S.mode === 'listening'
            ? 'Listen, then type or say what the Japanese means in English.'
            : 'Answer in Japanese. Type or say your own short reply.'));
      html += '<div class="question-task"><b>Your turn</b><span>' + task + '</span></div>';
    }
    return html;
  }

  function msgHtml(m) {
    if (m.role === 'learner') {
      return '<div class="msg learner"><div class="learner-text">' + esc(m.text) + '</div>' +
        (m.meaning ? '<div class="learner-meaning">' + esc(m.meaning) + '</div>' : '') +
        '<div class="via">' + (m.via === 'mic' ? '🎤 recognised' : (m.via === 'chip' ? 'question picked' : '⌨ typed')) + '</div></div>';
    }
    if (m.role === 'feedback') {
      var meaningCheck = m.kind === 'meaning';
      if (meaningCheck && E.QBYID[m.qid]) return listeningAnswer(m);
      return '<div class="msg feedback">' +
        (m.questionJp && !meaningCheck ? '<div class="fb-question"><div class="fb-label">The question</div><div class="fb-q-jp">' + esc(m.questionJp) + '</div><div class="fb-q-en">' + esc(m.questionEn || '') + '</div></div>' : '') +
        '<div class="fb-row"><div class="fb-label">' + (meaningCheck ? 'Your guess' : 'You said') + '</div><div class="fb-said">' + esc(m.said) + '</div></div>' +
        '<div class="fb-row"><div class="fb-label">' + (meaningCheck ? 'Translation' : 'More natural') + '</div><div class="fb-nat">' + esc(m.natural) + '</div></div>' +
        (m.why ? '<div class="fb-row"><div class="fb-label">' + (meaningCheck ? 'Compare' : 'Why') + '</div><div class="fb-why">' + esc(m.why) + '</div></div>' : '') + (meaningCheck && !m.rated ? '<div class="meaning-rate"><div>After comparing, how well did you understand it?</div><div class="meaning-rate-actions"><button type="button" data-review-mark="got" data-qid="' + esc(m.qid) + '">Got it</button><button type="button" data-review-mark="partial" data-qid="' + esc(m.qid) + '">Partly</button><button type="button" data-review-mark="missed" data-qid="' + esc(m.qid) + '">Missed it</button></div></div>' : (meaningCheck ? '<div class="meaning-rate">Saved · ' + esc(m.ratingLabel || '') + '</div>' : '')) + (meaningCheck && E.QBYID && E.QBYID[m.qid] ? wordBreakdown(E.QBYID[m.qid].jap) : '') + '</div>';
    }
    if (m.role === 'typing') return '<div class="msg typing">' + esc(m.text) + '</div>';
    if (m.role === 'tip') return '<div class="msg tip"><span aria-hidden="true">💡</span><div>' + esc(m.text) + '</div></div>';
    if (m.role === 'note') return '<div class="msg note"><div>' + esc(m.text) + '</div></div>';
    if (m.role === 'system') return '<div class="msg system">' + esc(m.text) + '</div>';
    if (m.role === 'checklist') {
      var items = m.found.map(function (it) {
        return '<div class="cl-item have"><span class="tick">✓</span><span>' + esc(it.hint) + ' <small>' + esc(it.label) + '</small></span></div>';
      }).concat(m.missing.map(function (it) {
        return '<div class="cl-item miss"><span class="tick">·</span><span>' + esc(it.hint) + ' <small>' + esc(it.label) + '</small></span></div>';
      })).join('');
      return '<div class="msg checklist"><h4>Your self-introduction — what I heard</h4>' + items +
        '<div class="cl-hint">Fill in the dotted lines for a fuller introduction. A short version is fine too.</div></div>';
    }
    if (m.role === 'summary') {
      var rows = m.items.filter(function (it) { return it.note; }).map(function (it) {
        return '<li><span class="jp">' + esc(it.jap) + '</span> — ' + esc(it.note) + '</li>';
      }).join('');
      return '<div class="msg summary"><h3>おつかれさま！ Session finished</h3>' +
        '<div class="s-stats">' +
        '<div class="s-stat"><b>' + m.items.length + '</b><span>answers</span></div>' +
        '<div class="s-stat"><b>' + m.clean + '</b><span>clean</span></div>' +
        '<div class="s-stat"><b>' + m.fixed + '</b><span>with a fix</span></div>' +
        '<div class="s-stat"><b>' + m.helped + '</b><span>needed help</span></div></div>' +
        (rows ? '<div class="fb-label">Things to look at again</div><ul>' + rows + '</ul>' : '<p class="fine">No corrections this time — nice.</p>') +
        '<div class="s-actions"><button type="button" class="btn primary" data-action="again">New session</button>' +
        (m.fixed + m.helped > 0 ? '<button type="button" class="btn" data-action="review">Practise what I missed</button>' : '') +
        '</div></div>';
    }
    // tutor
    var inner = '';
    (m.blocks || []).forEach(function (b, i) {
      inner += (i > 0 ? '<div class="block">' : '<div class="block">') + blockHtml(b, m) + '</div>';
    });
    return '<div class="msg tutor' + (m.qcard ? ' qcard' : '') + '"' + (m.qcard && m.q ? ' data-question-id="' + esc(m.q.id) + '"' : '') + '>' + inner + '</div>';
  }

  function renderChat() {
    var chat = $('#chat');
    if (!chat) return;
    chat.innerHTML = messages.map(msgHtml).join('');
    chat.scrollTop = chat.scrollHeight;
  }
  function pushMsg(m) { m.id = msgSeq++; messages.push(m); return m; }
  function scrollDown() {
    var chat = $('#chat');
    if (chat) chat.scrollTop = chat.scrollHeight;
  }
  function lastTutorMsg() {
    for (var i = messages.length - 1; i >= 0; i--) if (messages[i].role === 'tutor') return messages[i];
    return null;
  }
  function findMsg(id) {
    for (var i = 0; i < messages.length; i++) if (messages[i].id === id) return messages[i];
    return null;
  }
  function setReveal(msgId, part) {
    var m = findMsg(msgId);
    if (!m) return;
    m.reveal = m.reveal || { jp: true, reading: true, english: false };
    m.reveal[part] = true;
    renderChat();
  }

  /* ------------------------------------------------------------------ *
   * Tutor reply helpers
   * ------------------------------------------------------------------ */
  var ACKS_GOOD = [
    { jp: 'いいですね！', reading: 'いいですね！', english: 'Nice!' },
    { jp: 'なるほど。いいですね。', reading: 'なるほど。いいですね。', english: 'I see — nice.' },
    { jp: 'そうですか。いいですね！', reading: 'そうですか。いいですね！', english: 'Oh, nice!' },
    { jp: 'じょうずですね！', reading: 'じょうずですね！', english: 'That’s good!' },
    { jp: 'いいこたえですね。', reading: 'いいこたえですね。', english: 'Good answer.' }
  ];
  var ACKS_FIX = [
    { jp: 'なるほど。', reading: 'なるほど。', english: 'I see.' },
    { jp: 'そうですか。なるほど。', reading: 'そうですか。なるほど。', english: 'I see — good to know.' }
  ];
  var ACKS_LOW = [
    { jp: 'そうですか。', reading: 'そうですか。', english: 'I see.' },
    { jp: 'うーん。むずかしいですか。', reading: 'うーん。むずかしいですか。', english: 'Hmm — is it difficult?' }
  ];
  var lastAckJp = '';
  function ackBlock(kind) {
    var list = (kind === 'good' ? ACKS_GOOD : (kind === 'fix' ? ACKS_FIX : ACKS_LOW)).filter(function (a) { return a.jp !== lastAckJp; });
    var pick = rnd(list.length ? list : ACKS_GOOD);
    lastAckJp = pick.jp;
    return pick;
  }
  function tutorReply(blocks, opts) {
    opts = opts || {};
    var m = pushMsg({
      role: 'tutor', blocks: blocks, qcard: false, q: opts.q || null,
      reveal: { jp: true, reading: opts.showReading !== false, english: !!opts.showEnglish }
    });
    renderChat();
    return m;
  }

  /* ------------------------------------------------------------------ *
   * Question selection
   * ------------------------------------------------------------------ */
  function recentIdsSet() {
    var s = {};
    (save.recent || []).slice(0, 14).forEach(function (id) { s[id] = 1; });
    return s;
  }
  function lastCats() {
    if (!S) return [];
    return S.askedList.slice(-2).map(function (id) { return id === 'INTRO' ? 'first_meetings' : (E.QBYID[id] ? E.QBYID[id].cat : ''); });
  }
  function revScore(q) {
    var p = pg(q.id);
    var days = p.last ? Math.max(0, (Date.now() - new Date(p.last + 'T00:00:00').getTime()) / 86400000) : 3;
    var s = (5 - p.conf) * 1.2 + Math.min(days, 10) * 0.18 + (p.fixed > 0 ? 0.6 : 0) + (p.helped > 0 ? 0.3 : 0) + (p.bad > p.ok ? 0.8 : 0);
    if (lastCats().indexOf(q.cat) >= 0) s -= 1.2;
    return s + Math.random() * 0.7;
  }
  function newScore(q) {
    var s = (PRIORITY[q.cat] != null ? PRIORITY[q.cat] : 5) * 1.0 + (q.level === 'A1_stretch' ? 1.6 : 0) + Math.random() * 1.4;
    if (lastCats().indexOf(q.cat) >= 0) s += 1.6;
    return s;
  }
  var LISTEN_DAY = 24 * 60 * 60 * 1000;
  function listeningHistory() {
    if (!save.listening) {
      save.listening = {};
      // Earlier progress covers all practice modes. Treat it as material to review.
      Object.keys(save.progress).forEach(function(id) {
        if (save.progress[id].n > 0) save.listening[id] = { grade: 'previous', due: 0, streak: 0 };
      });
      persist();
    }
    return save.listening;
  }
  function listeningOrder() {
    return D.questions.slice().sort(function(a, b) {
      var ca = PRIORITY[a.cat] == null ? 99 : PRIORITY[a.cat];
      var cb = PRIORITY[b.cat] == null ? 99 : PRIORITY[b.cat];
      return ca - cb || (a.level === 'A1_stretch') - (b.level === 'A1_stretch') || String(a.id).localeCompare(String(b.id));
    });
  }
  function recordListening(id, grade, replace) {
    if (!S || S.mode !== 'listening') return;
    var history = listeningHistory(), old = history[id] || {};
    var streak = grade === 'got' ? (old.streak || 0) + 1 : (grade === 'unrated' ? old.streak || 0 : 0);
    var days = grade === 'got' ? [3, 7, 14, 30][Math.min(streak - 1, 3)] : (grade === 'missed' ? 1 : 2);
    history[id] = { grade: grade, streak: streak, due: Date.now() + days * LISTEN_DAY };
    recordDailyItem('listen', id);
    persist();
    updateListeningGuide();
  }
  function pickListening() {
    var history = listeningHistory();
    var available = listeningOrder().filter(function(q) { return !S.asked[q.id] && (!S.scope || S.scope.indexOf(q.id) >= 0); });
    var fresh = available.filter(function(q) { return !history[q.id]; });
    var due = available.filter(function(q) { return history[q.id] && history[q.id].due <= Date.now(); });
    var rank = { missed: 0, partial: 1, previous: 2, unrated: 3, got: 4 };
    due.sort(function(a, b) {
      var x = history[a.id], y = history[b.id];
      return (rank[x.grade] == null ? 5 : rank[x.grade]) - (rank[y.grade] == null ? 5 : rank[y.grade]) || x.due - y.due;
    });
    if (due.length && (!fresh.length || (S.listeningNewSinceReview || 0) >= 3)) {
      S.listeningNewSinceReview = 0; S.listeningReview = true; return due[0];
    }
    if (fresh.length) {
      S.listeningNewSinceReview = (S.listeningNewSinceReview || 0) + 1;
      S.listeningReview = false; return fresh[0];
    }
    if (S.scope && available.length) { S.listeningReview = true; return available[0]; }
    return null;
  }
  function updateListeningGuide() {
    var guide = $('#listening-guide');
    if (!guide) return;
    guide.hidden = !(S && S.mode === 'listening' && !S.ended);
    if (guide.hidden) return;
    var history = listeningHistory(), count = D.questions.filter(function(q) { return !!history[q.id]; }).length;
    $('#listening-guide-count').textContent = count + ' / ' + D.questions.length + ' covered';
    var order = listeningOrder(), cats = [];
    order.forEach(function(q) { if (cats.indexOf(q.cat) < 0) cats.push(q.cat); });
    $('#listening-guide-body').innerHTML =
      '<p>New questions follow the topics below. After three new questions, a due review can appear. Earlier practice is included as review material.</p>' +
      (cur ? '<p>Current topic · ' + esc((CATS[cur.q.cat] || {}).name || '') + (S.listeningReview ? ' · Review' : ' · New') + '</p>' : '') +
      '<ol>' + cats.map(function(cat) {
        var qs = order.filter(function(q) { return q.cat === cat; });
        var covered = qs.filter(function(q) { return !!history[q.id]; }).length;
        return '<li><span>' + esc((CATS[cat] || {}).name || cat) + '</span><b>' + covered + '/' + qs.length + '</b></li>';
      }).join('') + '</ol>';
  }
  function pickNext() {
    if (S.mode === 'listening') return pickListening();
    var pool = poolFor(S.mode);
    if (!pool.length) return null;
    var fresh = pool.filter(function (q) { return !S.asked[q.id]; });
    if (!fresh.length) {
      // allow a second pass through a small pool, but never re-ask the question just answered
      if (pool.length > 1 && S.askedList.length < 6) {
        var lastId = S.askedList[S.askedList.length - 1];
        fresh = pool.filter(function (q) { return q.id !== lastId; });
      }
      if (!fresh.length) return null;
    }
    var recent = recentIdsSet();
    var cooled = fresh.filter(function (q) { return !recent[q.id]; });
    if (cooled.length) fresh = cooled;
    var rev = fresh.filter(function (q) { var p = peek(q.id); return p && p.n > 0; });
    var neu = fresh.filter(function (q) { var p = peek(q.id); return !p || p.n === 0; });
    var preferReview = (S.mode === 'review' && rev.length) ||
      (rev.length > 0 && (neu.length === 0 || Math.random() < save.settings.reviewRatio));
    var list = preferReview ? rev : (neu.length ? neu : rev);
    if (!list.length) return null;
    if (preferReview) {
      list = list.slice().sort(function (a, b) { return revScore(b) - revScore(a); });
      var topN = Math.max(1, Math.ceil(list.length * 0.35));
      return list[Math.floor(Math.random() * Math.min(topN, list.length))];
    }
    list = list.slice().sort(function (a, b) { return newScore(a) - newScore(b); });
    return list[0];
  }

  /* ------------------------------------------------------------------ *
   * Session flow
   * ------------------------------------------------------------------ */
  function startSession(modeId, scope) {
    modeId = MODES[modeId] ? modeId : 'meaning';
    S = {
      mode: modeId, scope: scope || null, asked: {}, askedList: [], turns: 0, askbacks: 0, sinceAsk: 0,
      items: [], corrections: 0, helped: 0, clean: 0, startedAt: Date.now(), probes: {}, ended: false,
      mistakeIds: {}
    };
    if (modeId === 'listening') listeningHistory();
    save.settings.mode = modeId;
    save.totals.sessions++;
    persist();
    messages = []; msgSeq = 1; cur = null; pendingAskBack = null; drawerTab = 'progress';

    $('#screen-start').hidden = true;
    var chatEl0 = $('#screen-chat');
    chatEl0.hidden = false;
    chatEl0.classList.remove('entering', 'leaving'); void chatEl0.offsetWidth; chatEl0.classList.add('entering');
    $('#mode-chip').textContent = MODES[modeId].jp + ' · ' + MODES[modeId].name;
    $('#btn-new').hidden = false;
    $('#chips').innerHTML = '';
    setRecNote('');
    updateTurnStat();
    renderChat();
    closeDrawer();
    $('#input').focus();

    pushMsg({ role: 'system', text: 'New session · ' + MODES[modeId].name + ' · ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) });
    renderChat();
    if (MODES[modeId].ai) { startAiSession(); return; }
    if (['meaning', 'listening', 'test'].indexOf(modeId) < 0) {
      tutorReply([
        { jp: 'こんにちは！ わたしは さくらです。いっしょに れんしゅうしましょう。', reading: 'こんにちは！ わたしは さくらです。いっしょに れんしゅうしましょう。', english: 'Hello! I’m Sakura. Let’s practise together.' }
      ], { showEnglish: true });
    }

    if (MODES[modeId].intro) askQuestion(INTRO_Q);
    else nextQuestion();
  }

  function updateTurnStat() {
    var el = $('#turn-stat');
    if (!el || !S) return;
    el.textContent = S.turns + (S.turns === 1 ? ' answer' : ' answers') + (S.askbacks ? ' · ' + S.askbacks + ' asked back' : '');
    updateListeningGuide();
  }

  function askQuestion(q) {
    if (!S || S.ended) return;
    var rv = { jp: MODES[S.mode].reveal !== 'hidden' || q.id === 'INTRO' || S.mode === 'meaning', reading: S.mode === 'meaning', english: false };
    var m = pushMsg({ role: 'tutor', blocks: [{ jp: q.jap, reading: q.reading, english: q.english }], qcard: true, q: q, reveal: rv, script: S.mode === 'test' ? 'kanji' : save.settings.script });
    cur = { q: q, msgId: m.id, helped: 0, assisted: false, attempts: 0, answered: false };
    updateListeningGuide();
    S.asked[q.id] = 1;
    S.askedList.push(q.id);
    if (q.id !== 'INTRO') pg(q.id).lastAsked = Date.now();
    renderChat();
    updateHelperState();
    if (save.settings.autoSpeak && S.mode !== 'test') speakText(q.jap);
  }

  function nextQuestion() {
    if (!S || S.ended) return;
    var q = pickNext();
    if (!q) { endSession(true); return; }
    askQuestion(q);
  }

  function acceptInput() {
    return S && !S.ended;
  }
  function isEnglishPractice() {
    return !!(S && ['meaning', 'listening', 'test'].indexOf(S.mode) >= 0);
  }

  function updateHelperState() {
    var awaiting = !!(cur && !cur.answered && !pendingAskBack && acceptInput());
    $$('#helper button').forEach(function (b) {
      var act = b.getAttribute('data-act');
      var mode = S && S.mode;
      var translation = isEnglishPractice();
      b.hidden = (mode === 'test' && !(act === 'skip' && cur && cur.answered)) || (translation && (act === 'help' || act === 'reading' || act === 'english'));
      var always = (act === 'replay' || act === 'slow' || act === 'english' || act === 'reading');
      if (cur && cur.ai && (act === 'reading' || act === 'english')) { b.disabled = true; return; }
      b.disabled = !acceptInput() || (!awaiting && !always);
    });
    var meaningNext = !!(cur && cur.answered && isEnglishPractice());
    $('#send').disabled = !acceptInput() || !awaiting;
    $('#input').disabled = !acceptInput() || !awaiting;
    $('#mic').disabled = !acceptInput() || !awaiting;
    $('#input').placeholder = isEnglishPractice() ? 'Type the English meaning…' : 'Answer in Japanese…';
    $('#mic').title = isEnglishPractice() ? 'Speak your English guess' : 'Speak your Japanese answer';
    var skipBtn = $('#helper [data-act="skip"]');
    if (skipBtn) { skipBtn.textContent = meaningNext ? 'Next question →' : 'つぎへ →'; skipBtn.title = meaningNext ? 'Continue to the next meaning question' : 'Skip this question'; skipBtn.disabled = !acceptInput() || (!awaiting && !meaningNext); }
  }

  /* ---------- handling learner answers ---------- */
  function submit(text, via) {
    if (!acceptInput()) return;
    text = String(text || '').trim();
    if (!text) return;
    if (text.length > 300) text = text.slice(0, 300);

    pushMsg({ role: 'learner', text: text, via: via || 'text' });
    $('#input').value = '';
    setRecNote('');
    renderChat();

    if (pendingAskBack) { handleAskBack(text); return; }
    if (S && MODES[S.mode] && MODES[S.mode].ai) { handleAiAnswer(text); return; }
    if (!cur || cur.answered) { renderChat(); return; }
    if (isEnglishPractice()) { handleMeaningAnswer(text); return; }
    if (cur.q.id === 'INTRO') { handleIntroAnswer(text); return; }
    handleAnswer(text);
  }

  function handleMeaningAnswer(text) {
    var q = cur.q, msg = findMsg(cur.msgId);
    cur.answered = true;
    recordListening(q.id, 'unrated');
    S.turns++; countDaily(); updateTurnStat();
    S.items.push({ qid: q.id, jap: q.jap, en: q.english, note: 'meaning checked', quality: 0 });
    pushMsg({ role: 'feedback', kind: 'meaning', qid: q.id, questionJp: q.jap, questionEn: '', said: text, natural: q.english, why: '', rated: false });
    renderChat(); updateHelperState();
  }

  function handleAnswer(text) {
    var q = cur.q;
    var a = E.analyze(q, text);
    cur.attempts++;
    var msg = findMsg(cur.msgId);

    // ---- answered in English / romaji ----
    if (a.kind === 'english') {
      cur.assisted = true;
      if (msg) { msg.reveal.reading = true; msg.reveal.english = true; }
      var m = E.modelAnswer(q);
      tutorReply([
        { jp: 'あ、英語ですね。日本語で 言ってみましょう。', reading: 'あ、えいごですね。にほんごで いってみましょう。', english: 'Ah, English! Let’s try it in Japanese.' },
        { jp: m.jap, reading: null, english: 'Model answer — change it for your own details.' }
      ], { showEnglish: true, q: q });
      pushMsg({ role: 'note', text: 'Take your time, then answer again in Japanese. Press 「つぎへ」 if you want to move on.' });
      renderChat(); updateHelperState();
      $('#input').focus();
      return;
    }

    // ---- just a number ----
    if (a.kind === 'number') {
      var mm = E.modelAnswer(q);
      var filled = mm.jap.replace('［すうじ］', text).replace('［とし］', text).replace('［かず］', text);
      tutorReply([
        { jp: 'いいですね。文で 言ってみましょう。', reading: 'いいですね。ぶんで いってみましょう。', english: 'Good — now try it as a full sentence.' },
        { jp: filled, reading: null, english: 'Model sentence.' }
      ], { showEnglish: true, q: q });
      renderChat(); updateHelperState();
      $('#input').focus();
      return;
    }

    // ---- Japanese answer ----
    cur.answered = true;
    cur.assisted = cur.assisted || cur.helped > 0;
    if (msg) { msg.reveal.jp = true; msg.reveal.reading = true; msg.reveal.english = true; }

    recordResult(q, a, cur);
    S.turns++; S.sinceAsk++;
    countDaily();
    updateTurnStat();

    var blocks = [];
    var ackKind = a.corrections.length ? 'fix' : (a.quality >= 3 ? 'good' : 'low');
    blocks.push(ackBlock(ackKind));

    // messages that come right after the acknowledgement, in this order
    var after = [];
    var item = { qid: q.id, jap: q.jap, en: q.english, note: '', quality: a.quality };
    if (a.corrections.length) {
      S.corrections++;
      S.mistakeIds[q.id] = 1;
      item.note = 'fix: ' + a.corrections[0].natural;
      after.push({ role: 'feedback', questionJp: q.jap, questionEn: q.english, said: a.corrections[0].said, natural: a.corrections[0].natural, why: a.corrections[0].why });
    }
    else after.push({ role: 'note', text: 'That answers the question. Check the question’s English meaning above, then try the next one.' });
    if (cur.helped > 0) { S.helped++; item.note = item.note || 'needed help'; }
    if (!a.corrections.length && a.quality >= 3) S.clean++;
    if (q.id === 'INTRO' && a.intro) {
      after.push({ role: 'checklist', found: a.intro.found, missing: a.intro.missing });
      item.note = item.note || (a.intro.missing.length ? 'add: ' + a.intro.missing.slice(0, 2).map(function (x) { return x.label; }).join(', ') : 'good self-introduction');
      save.intro = { found: Math.max(save.intro ? save.intro.found : 0, a.intro.found.length), at: Date.now() };
      persist();
    }
    a.tips.forEach(function (t) { after.push({ role: 'tip', text: t }); });
    a.notes.forEach(function (t) { after.push({ role: 'note', text: t }); });
    S.items.push(item);

    tutorReply(blocks, { showEnglish: false, q: q });
    after.forEach(function (mdef) { pushMsg(mdef); });
    renderChat();

    // ---- decide what comes next ----
    // 1) every 4 answers, invite the learner to ask me something
    if (save.settings.mode !== 'review' && S.sinceAsk >= 4 && S.turns >= 3) {
      openAskBack(a.topics, q.cat);
      return;
    }
    // 2) related follow-up
    var fu = E.pickFollowup(q, a, {
      asked: S.asked, recent: recentIdsSet(), allowed: MODES[S.mode].filter,
      usedProbes: S.probes, rng: Math.random
    });
    if (fu && fu.q) { askQuestion(fu.q); updateHelperState(); return; }
    if (fu && fu.probe) {
      S.probes[fu.probe.key] = 1;
      if (Object.keys(S.probes).length > 6) { S.probes = {}; S.probes[fu.probe.key] = 1; }
      followUpProbe(fu.probe);
      return;
    }
    // 3) brand-new question
    nextQuestion();
    updateHelperState();
  }

  function followUpProbe(p) {
    if (!S || S.ended) return;
    var q = { id: 'PROBE-' + p.key, cat: cur && cur.q ? cur.q.cat : 'hobbies_entertainment', jap: p.jap, reading: p.reading, english: p.english, level: 'A1', skills: ['speaking'], probe: true };
    cur = { q: q, msgId: null, helped: 0, assisted: false, attempts: 0, answered: false, isProbe: true };
    var m = pushMsg({ role: 'tutor', blocks: [{ jp: p.jap, reading: p.reading, english: p.english }], qcard: true, q: q, reveal: { jp: true, reading: false, english: false }, script: save.settings.script });
    cur.msgId = m.id;
    renderChat(); updateHelperState();
    if (save.settings.autoSpeak) speakText(p.jap);
  }

  function recordResult(q, a, c) {
    if (!q || q.probe || q.id === 'INTRO') return;
    var p = pg(q.id);
    p.n++; p.last = todayStr();
    if (a.corrections.length) {
      p.fixed++;
      (a.ruleIds || []).forEach(function (r) { p.errors[r] = (p.errors[r] || 0) + 1; });
    }
    if (c && c.helped > 0) p.helped++;
    if (a.quality >= 3 && !a.corrections.length) {
      p.ok++;
      if (!c || (!c.assisted && c.helped === 0)) p.conf = Math.min(5, p.conf + 1);
      else p.conf = Math.min(Math.max(p.conf, 2), 3);
    } else if (a.quality <= 1) {
      p.bad++; p.conf = Math.max(0, p.conf - 1);
    } else if (a.corrections.length) {
      p.conf = Math.max(1, Math.min(p.conf, 3));
    }
    save.recent.unshift(q.id);
    save.recent = save.recent.filter(function (v, i, arr) { return arr.indexOf(v) === i; }).slice(0, 30);
    save.totals.turns++;
    persist();
  }

  function countDaily() {
    var d = todayStr();
    if (!save.daily[d]) save.daily[d] = { turns: 0 };
    save.daily[d].turns++;
    persist();
  }

  /* ---------- self-introduction pseudo question ---------- */
  function handleIntroAnswer(text) {
    var a = E.analyze(INTRO_Q, text);
    var msg = findMsg(cur.msgId);

    if (a.kind === 'english') {
      cur.assisted = true;
      if (msg) { msg.reveal.reading = true; msg.reveal.english = true; }
      tutorReply([
        { jp: 'あ、英語ですね。日本語で じこしょうかいを してみましょう。', reading: 'あ、えいごですね。にほんごで じこしょうかいを してみましょう。', english: 'Ah, English! Let’s try the introduction in Japanese.' },
        { jp: D.intro.full.join(' '), reading: D.intro.reading.join(' '), english: 'Use this template with your own details.' }
      ], { showEnglish: true, q: INTRO_Q });
      pushMsg({ role: 'note', text: 'Write it in Japanese (use the じこしょうかい tab in Reference if you need the template), or press 「つぎへ」 to skip.' });
      renderChat(); updateHelperState();
      $('#input').focus();
      return;
    }

    cur.answered = true;
    if (msg) { msg.reveal.reading = true; msg.reveal.english = true; }
    S.turns++; S.sinceAsk++;
    countDaily();
    updateTurnStat();
    var blocks = [ackBlock(a.quality >= 3 ? 'good' : (a.corrections.length ? 'fix' : 'low'))];
    var after = [];
    if (a.corrections.length) {
      S.corrections++; S.mistakeIds[INTRO_Q.id] = 1;
      after.push({ role: 'feedback', said: a.corrections[0].said, natural: a.corrections[0].natural, why: a.corrections[0].why });
    }
    if (a.intro) {
      after.push({ role: 'checklist', found: a.intro.found, missing: a.intro.missing });
      save.intro = { found: Math.max(save.intro ? save.intro.found : 0, a.intro.found.length), at: Date.now() };
      persist();
    }
    a.tips.forEach(function (t) { after.push({ role: 'tip', text: t }); });
    S.items.push({
      qid: 'INTRO', jap: 'じこしょうかい', en: 'Introduce yourself',
      note: (a.intro && a.intro.missing.length ? 'add: ' + a.intro.missing.slice(0, 2).map(function (x) { return x.label; }).join(', ') : 'good self-introduction'),
      quality: a.quality
    });
    if (a.quality >= 3) S.clean++;
    tutorReply(blocks, { q: INTRO_Q });
    after.forEach(function (mdef) { pushMsg(mdef); });
    renderChat();
    nextQuestion();
    updateHelperState();
  }

  /* ---------- asking the tutor a question ---------- */
  function openAskBack(topics, cat) {
    S.sinceAsk = 0;
    var exclude = Object.keys(S.asked);
    var sug = E.askBackSuggestions(topics, cat, exclude);
    if (!sug.length) { sug = E.askBackSuggestions(topics, cat, []); }
    pendingAskBack = { suggestions: sug, tries: 0 };
    tutorReply([
      { jp: 'ところで、わたしに しつもんが ありますか。', reading: 'ところで、わたしに しつもんが ありますか。', english: 'By the way — do you have a question for me?' }
    ], { showReading: true });
    renderChips();
    updateHelperState();
    $('#input').placeholder = 'わたしに しつもんして ください…';
    $('#input').focus();
  }
  function renderChips() {
    var box = $('#chips');
    if (!pendingAskBack) { box.innerHTML = ''; return; }
    var html = '<div class="chips-label">しつもんを えらぶ (pick a question to ask me) — or write your own</div>';
    pendingAskBack.suggestions.forEach(function (q) {
      html += '<button type="button" class="chip-btn" data-chip="' + esc(q.jap) + '">' + esc(q.jap) + '<span class="en">' + esc(q.english) + '</span></button>';
    });
    box.innerHTML = html;
  }
  function handleAskBack(text) {
    var q = E.matchQuestion(text);
    var ans = q ? E.personaAnswer(q) : null;
    if (ans) {
      S.askbacks++; save.totals.askbacks++;
      var blocks = [
        { jp: 'いいしつもんですね！', reading: 'いいしつもんですね！', english: 'Good question!' },
        { jp: ans.jap, reading: null, english: null }
      ];
      if (q) blocks[1].english = q.english.replace('?', '') + ' → (my answer)';
      pendingAskBack = null;
      renderChips();
      $('#input').placeholder = 'にほんごで こたえてください…';
      tutorReply(blocks, { q: q, showEnglish: true });
      updateTurnStat();
      renderChat();
      nextQuestion();
      updateHelperState();
      return;
    }
    if (q && !ans) {
      pendingAskBack.tries++;
      tutorReply([
        { jp: 'いいしつもんですね。でも、ごめんなさい、その しつもんの こたえは まだ わかりません。', reading: 'いいしつもんですね。でも、ごめんなさい、その しつもんの こたえは まだ わかりません。', english: 'Good question — but sorry, I don’t have a reliable answer for that one yet. Try one of these:' }
      ], { showEnglish: true });
    } else {
      pendingAskBack.tries++;
      tutorReply([
        { jp: 'うーん、よく わかりませんでした。みじかい ぶんで、もう いちど おねがいします。', reading: 'うーん、よく わかりませんでした。みじかい ぶんで、もう いちど おねがいします。', english: 'Hmm, I didn’t catch that. Try again as a short question — or pick one below.' }
      ], { showEnglish: true });
    }
    if (pendingAskBack.tries >= 2) {
      pendingAskBack = null;
      renderChips();
      $('#input').placeholder = 'にほんごで こたえてください…';
      nextQuestion();
    } else {
      pendingAskBack.suggestions = pendingAskBack.suggestions.slice(0, 3);
      renderChips();
    }
    updateHelperState();
    $('#input').focus();
  }

  /* ---------- help ladder (わかりません) ---------- */
  function pressHelp() {
    if (!acceptInput() || !cur || cur.answered || pendingAskBack) return;
    var q = cur.q;
    cur.helped++;
    cur.assisted = true;
    pushMsg({ role: 'learner', text: 'わかりません。', meaning: 'I don’t know / I don’t understand.', via: 'text' });
    var msg = findMsg(cur.msgId);
    if (msg) msg.reveal.jp = true;

    if (cur.helped === 1) {
      if (msg) msg.reveal.reading = true;
      tutorReply([
        { jp: 'だいじょうぶです。もう いちど、ゆっくり 言いますね。', reading: 'だいじょうぶです。もう いちど、ゆっくり いいますね。', english: 'It’s okay. I’ll say it once more, slowly.' }
      ], { showReading: true });
      speakText(q.jap, 0.62);
    } else if (cur.helped === 2) {
      if (msg) { msg.reveal.reading = true; msg.reveal.english = true; }
      var m = E.modelAnswer(q);
      tutorReply([
        { jp: 'こたえの かたちは、こうです。', reading: 'こたえの かたちは、こうです。', english: 'Here is the shape of an answer.' },
        { jp: m.jap, reading: null, english: 'Model answer — swap the ［ ］ parts for your own words.' }
      ], { showEnglish: true, q: q });
    } else {
      var m2 = E.modelAnswer(q);
      if (msg) { msg.reveal.reading = true; msg.reveal.english = true; }
      tutorReply([
        { jp: 'いっしょに 言ってみましょう。', reading: 'いっしょに いってみましょう。', english: 'Let’s say it together.' },
        { jp: m2.jap, reading: null, english: 'Say this, then press つぎへ when you are ready.' }
      ], { showEnglish: true, q: q });
      speakText(m2.jap, 0.7);
    }
    renderChat();
    updateHelperState();
  }

  function skipQuestion() {
    if (!S || S.ended || !cur) return;
    if (isEnglishPractice() && cur.answered) { nextQuestion(); return; }
    if (cur.answered) return;
    if (MODES[S.mode] && MODES[S.mode].ai) { aiSkip(); return; }
    pushMsg({ role: 'system', text: 'Skipped — not counted.' });
    cur.answered = true;
    renderChat();
    nextQuestion();
    updateHelperState();
  }

  /* ---------- "I don't know" — show the answer and move on ---------- */
  function answerDunno() {
    if (!acceptInput() || !cur || cur.answered || pendingAskBack) return;
    if (MODES[S.mode] && MODES[S.mode].ai) { submit('わかりません。', 'text'); return; }
    var q = cur.q;
    if (isEnglishPractice()) {
      cur.answered = true; cur.assisted = true; cur.helped++;
      recordListening(q.id, 'missed');
      var answerMsg = findMsg(cur.msgId);

      S.turns++; countDaily(); updateTurnStat();
      var p = pg(q.id); p.n++; p.bad++; p.conf = Math.max(0, p.conf - 1); p.last = todayStr();
      save.recent.unshift(q.id); save.recent = save.recent.filter(function (v, i, a) { return a.indexOf(v) === i; }).slice(0, 30); persist();
      S.items.push({ qid: q.id, jap: q.jap, en: q.english, note: 'Missed — added to review', quality: 0 });
      pushMsg({ role: 'feedback', kind: 'meaning', qid: q.id, questionJp: q.jap, questionEn: '', said: 'I don’t know yet', natural: q.english, why: '', rated: true, ratingLabel: 'Missed — added to review' });
      renderChat(); updateHelperState();
      return;
    }
    cur.answered = true; cur.assisted = true; cur.helped++;
    var msg = findMsg(cur.msgId);
    if (msg) { msg.reveal.jp = true; msg.reveal.reading = true; msg.reveal.english = true; }
    pushMsg({ role: 'learner', text: 'わかりません。', via: 'text' });
    var model = q.id === 'INTRO'
      ? { jap: D.intro.full.join(' '), reading: D.intro.reading.join(' ') }
      : E.modelAnswer(q);
    if (q.id !== 'INTRO') {
      S.turns++; countDaily();
      recordResult(q, { quality: 1, corrections: [], ruleIds: [] }, cur);
      S.helped++;
    }
    S.mistakeIds[q.id] = 1;
    S.items.push({ qid: q.id, jap: q.jap, en: q.english, note: 'didn\'t know — model: ' + model.jap, quality: 1 });
    updateTurnStat();
    tutorReply([
      { jp: 'だいじょうぶです。こたえの れいを みてみましょう。', reading: 'だいじょうぶです。こたえの れいを みてみましょう。', english: 'That’s okay. Here is an example answer.' },
      { jp: q.jap, reading: q.reading, english: 'The question: ' + q.english },
      { jp: model.jap, reading: model.reading || null, english: q.id === 'INTRO' ? 'Example introduction. Replace the bracketed details with your own. よろしくお願いします is a polite greeting at the end.' : 'Example answer. Replace any ［ ］ part with your own detail. You can just read it, then try the next question.' }
    ], { showEnglish: true, q: q });
    speakText(model.jap, 0.7);
    renderChat();
    nextQuestion();
    updateHelperState();
  }

  /* ---------- ending ---------- */
  function endSession(auto) {
    if (!S || S.ended) return;
    S.ended = true;
    pendingAskBack = null;
    renderChips();
    $('#input').placeholder = 'セッションは おわりました';
    if (!S.items.length && auto) {
      // nothing answered; silently return to start
      save.totals.sessions = Math.max(0, save.totals.sessions - 1);
      persist();
      const el = $('#chat');
      el.innerHTML = '';
      messages = [];
      goStart();
      return;
    }
    var dur = Math.round((Date.now() - S.startedAt) / 60000);
    save.sessions.unshift({ ts: new Date().toISOString(), mode: S.mode, items: S.items.length, clean: S.clean, fixed: S.corrections, helped: S.helped, minutes: dur });
    save.sessions = save.sessions.slice(0, 60);
    persist();
    pushMsg({
      role: 'summary', items: S.items, clean: S.clean, fixed: S.corrections, helped: S.helped,
      minutes: dur, mode: S.mode
    });
    renderChat();
    cur = null;
    updateHelperState();
  }

  /* ---------- drawer / reference ---------- */
  var LEARN_TABS = [
    ['speaking', 'Speaking'], ['phrases', 'Useful phrases'], ['kanji', 'Kanji'], ['vocab', 'Words'],
    ['intro', 'Self-intro'], ['strategies', 'Strategies'], ['patterns', 'Patterns'],
    ['verbs', 'Verbs'], ['milestones', 'Goals']
  ];
  var drawerSection = 'learn';

  function openDrawer(tab) {
    drawerTab = tab || drawerTab;
    drawerSection = drawerTab === 'progress' ? 'progress' : (drawerTab === 'settings' ? 'settings' : 'learn');
    var d = $('#drawer'), sc = $('#scrim');
    d.hidden = false; sc.hidden = false;
    renderDrawer();
  }
  function closeDrawer() {
    $('#drawer').hidden = true; $('#scrim').hidden = true;
  }
  /* ------------------------------------------------------------------ *
   * Coach helpers: streak, weak questions, milestone status, today's plan
   * ------------------------------------------------------------------ */
  function streak() {
    var set = {};
    Object.keys(save.daily || {}).forEach(function (d) { if (save.daily[d].turns > 0) set[d] = 1; });
    var days = Object.keys(set).sort();
    if (!days.length) return { cur: 0, kept: false };
    var today = todayStr();
    var y = new Date(); y.setDate(y.getDate() - 1);
    var yesterday = todayStr(y);
    var last = days[days.length - 1];
    if (last !== today && last !== yesterday) return { cur: 0, kept: false };
    var kept = last === today;
    var t = new Date((kept ? today : yesterday) + 'T00:00:00');
    var cur = 0;
    while (set[todayStr(t)]) { cur++; t.setDate(t.getDate() - 1); }
    return { cur: cur, kept: kept };
  }

  function weakIds(limit) {
    var arr = D.questions.filter(function (q) { var p = peek(q.id); return p && p.n > 0 && p.conf < 3; })
      .sort(function (a, b) { return peek(a.id).conf - peek(b.id).conf; });
    var ids = arr.map(function (q) { return q.id; });
    return limit ? ids.slice(0, limit) : ids;
  }

  function msData() {
    var cnt = function (cat, pred) {
      return D.questions.filter(function (q) {
        if (q.cat !== cat) return false;
        var p = peek(q.id);
        return p && p.n > 0 && (!pred || pred(p));
      }).length;
    };
    var introN = (save.intro && save.intro.found) || 0;
    var schoolStrong = cnt('school_studying', function (p) { return p.conf >= 3; });
    var askedBack = (save.totals.askbacks || 0) > 0;
    var repair = cnt('clarifying_classroom');
    var meet = cnt('first_meetings'), hob = cnt('hobbies_entertainment'), fr = cnt('friends_social');
    var meetOk = meet >= 2, hobOk = hob >= 2, frOk = fr >= 2;
    var trav = cnt('travel_places_directions');
    return [
      { title: 'Milestone 1 — Self-introduction', jp: 'じこしょうかい', en: 'Introduce yourself without reading, and handle five follow-up questions.', mode: 'guided', done: introN >= 7, detail: introN + '/9 parts covered (name, age, NZ, school, hobbies, family…)' },
      { title: 'Milestone 2 — School conversation', jp: 'がっこう', en: 'Answer questions about school, subjects, hobbies and family; ask two back.', mode: 'guided', done: schoolStrong >= 5 && askedBack, detail: schoolStrong + '/5 school topics strong · ' + (askedBack ? 'asked back ✓' : 'ask a question back') },
      { title: 'Milestone 3 — Conversation repair', jp: 'ききなおし', en: 'Use わかりません, もう一度お願いします, ゆっくり話してください, どういう意味ですか, 英語でお願いします.', mode: 'guided', done: repair >= 5, detail: repair + '/20 clarifying questions practised' },
      { title: 'Milestone 4 — Visitor chat', jp: 'こうりゅう', en: 'A short exchange about meetings, hobbies and friends, with help when needed.', mode: 'ai', done: meetOk && hobOk && frOk, detail: (meetOk ? 1 : 0) + (hobOk ? 1 : 0) + (frOk ? 1 : 0) + '/3 topics practised (meetings, hobbies, friends)' },
      { title: 'Milestone 5 — Japan interactions', jp: 'りょこう', en: 'Ask where things are, understand directions, ask what’s recommended, order, ask a price.', mode: 'listening', done: trav >= 8, detail: trav + '/20 travel questions practised' }
    ];
  }
  function nextMilestone() {
    var ms = msData();
    for (var i = 0; i < ms.length; i++) if (!ms[i].done) return ms[i];
    return null;
  }
  function todayPlan() {
    var plan = [];
    var weak = weakIds(20);
    if (weak.length) plan.push({ jp: 'ふくしゅう', en: 'Review ' + Math.min(weak.length, 10) + ' shaky question' + (weak.length === 1 ? '' : 's'), mode: 'review' });
    plan.push({ jp: 'リスニング', en: 'Listen, then guess the English meaning of 5 questions', mode: 'listening' });
    var nm = nextMilestone();
    if (nm) plan.push({ jp: nm.jp, en: nm.en, mode: nm.mode });
    return plan;
  }

  function renderDrawer() {
    var tabsEl = $('#drawer-tabs');
    tabsEl.innerHTML = drawerSection === 'learn' ? LEARN_TABS.map(function (t) {
      return '<button type="button" class="tab' + (t[0] === drawerTab ? ' on' : '') + '" data-tab="' + t[0] + '">' + esc(t[1]) + '</button>';
    }).join('') : '<span class="drawer-section-label">' + (drawerSection === 'progress' ? 'Progress' : 'Settings') + '</span>';
    $('#drawer-body').innerHTML = drawerHtml(drawerTab);
    syncSettings();
    if (drawerTab === 'settings') refreshMicList();
  }
  function renderLearnPage() {
    $('#learn-tabs').innerHTML = LEARN_TABS.map(function (t) { return '<button type="button" class="tab' + (t[0] === drawerTab ? ' on' : '') + '" data-tab="' + t[0] + '">' + esc(t[1]) + '</button>'; }).join('');
    var body = $('#learn-body');
    body.innerHTML = '<label class="learn-romaji"><input type="checkbox" id="learn-romaji"' +
      (save.settings.showRomaji ? ' checked' : '') + '> Show romaji</label>' + drawerHtml(drawerTab);
    $$('.ref-jp, td.jp', body).forEach(function(el) {
      var text = Array.from(el.childNodes).filter(function(n) { return n.nodeType === 3; })
        .map(function(n) { return n.textContent; }).join('').trim();
      if (!text || !/[\u3040-\u30ff\u4e00-\u9faf]/.test(text)) return;
      var reading = studyReading(text);
      if (!reading) return;
      var line = document.createElement('span');
      line.className = 'learn-reading';
      if (/[\u4e00-\u9faf]/.test(text)) line.textContent = 'よみ: ' + reading;
      if (save.settings.showRomaji) {
        if (line.textContent) line.appendChild(document.createElement('br'));
        line.appendChild(document.createTextNode(romanize(reading)));
      }
      if (line.textContent) el.insertBefore(line, el.firstChild);
    });
  }
  function openLearnPage() {
    learnReturnScreen = $('#screen-chat').hidden ? 'screen-start' : 'screen-chat';
    $('#screen-start').hidden = true; $('#screen-chat').hidden = true; $('#screen-learn').hidden = false;
    ['btn-settings','btn-progress','btn-ref','btn-new'].forEach(function (id) { var b = $('#' + id); if (b) b.hidden = true; });
    $('#btn-learn-back').hidden = false;
    drawerTab = drawerTab === 'progress' || drawerTab === 'settings' ? 'phrases' : drawerTab;
    renderLearnPage();
    window.scrollTo(0, 0);
  }
  function closeLearnPage() {
    $('#screen-learn').hidden = true;
    ['btn-settings','btn-progress','btn-ref'].forEach(function (id) { var b = $('#' + id); if (b) b.hidden = false; });
    $('#btn-new').hidden = learnReturnScreen === 'screen-start';
    $('#btn-learn-back').hidden = true;
    $('#' + learnReturnScreen).hidden = false;
    window.scrollTo(0, 0);
  }

  function ttsStatusText() {
    var eng = ttsEngineLabel();
    if (eng === 'android') return 'Voice: Android text-to-speech (日本語).';
    if (eng === 'server') return 'Voice: neural ' + SRV.ttsVoice + ' — good quality, needs internet.';
    if (SRV.tts) return 'Voice: browser/system voice — a neural voice is available; set “Voice engine” to Neural.';
    return 'Voice: browser/system voice (no neural server found).';
  }
  function aiStatusText() {
    if (SRV.ai) return 'AI: connected to local model ' + (SRV.aiModel || 'Qwen3.5-4B') + '. Use the “AI かいわ” mode to talk with it.';
    return 'AI: no local model is running. Put llama-server and Qwen3.5-4B-Q4_K_M.gguf in the ai/ folder next to the app and restart.';
  }
  function optHtml(id, opts, cur) {
    return '<select id="' + id + '">' + opts.map(function (o) {
      return '<option value="' + esc(o[0]) + '"' + (String(cur) === String(o[0]) ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
    }).join('') + '</select>';
  }
  function reminderState() {
    if (!window.AndroidReminder) return null;
    try { return JSON.parse(window.AndroidReminder.state()); } catch (e) { return null; }
  }
  function reminderSettingsHtml() {
    var state = reminderState();
    if (!state) return '';
    return '<div class="ref-group">Daily reminder</div>' +
      '<label class="row check"><input id="set-reminder" type="checkbox"><span>Enable daily notification</span></label>' +
      '<label class="row sel"><span>Reminder time</span><input id="set-reminder-time" type="time"></label>' +
      '<p class="fine" id="reminder-status">Your phone may deliver reminders a little later than the chosen time.</p>';
  }
  function syncReminder() {
    var box = $('#set-reminder'), time = $('#set-reminder-time'), state = reminderState();
    if (!box || !time || !state) return;
    box.checked = !!state.enabled;
    time.value = String(state.hour).padStart(2,'0') + ':' + String(state.minute).padStart(2,'0');
  }
  window.__jtReminderChanged = function() { syncReminder(); };
  function configureReminder() {
    var box = $('#set-reminder'), time = $('#set-reminder-time');
    if (!box || !time || !window.AndroidReminder) return;
    var parts = (time.value || '18:00').split(':');
    window.AndroidReminder.configure(box.checked, Number(parts[0]), Number(parts[1]));
  }
  function settingsHtml() {
    var s = save.settings || {};
    var S1 = '<span></span>';
    return '<h3>せってい · Settings</h3><p class="sub">Voice, theme and microphone — changes are saved automatically. Progress is in the Progress tab.</p>' +
      '<div class="settings-panel">' +
      '<div class="ref-group">Theme</div>' +
      '<label class="row sel"><span>Theme</span>' + optHtml('set-theme', [['light', 'Light (warm paper)'], ['dark', 'Dark'], ['auto', 'Match system']], s.theme || 'light') + '</label>' +
      reminderSettingsHtml() +
      '<div class="ref-group">Voice (TTS)</div>' +
      '<div id="tts-status" class="fine tts-status">' + esc(ttsStatusText()) + '</div>' +
      '<label class="row sel"><span>Voice engine</span>' + optHtml('set-tts', [['auto', 'Neural voice (more natural; internet required)'], ['system', 'System voice (works offline)']], s.tts || 'auto') + '</label>' +
      '<label class="row"><span>Voice speed</span><input id="set-rate" type="range" min="0.6" max="1.1" step="0.05"><output id="set-rate-out"></output></label>' +
      '<label class="row check"><input id="set-autospeak" type="checkbox"><span>Play each question aloud automatically</span></label>' +
      '<div class="ref-group">Questions</div>' +
      '<label class="row sel"><span>Show questions in</span>' + optHtml('set-script', [['kanji', 'Kanji + kana reading'], ['kana', 'Kana first (kanji below)']], s.script || 'kanji') + '</label>' +
      '<label class="row"><span>Review / new mix</span><input id="set-ratio" type="range" min="0.4" max="0.9" step="0.05"><output id="set-ratio-out"></output></label>' +
      '<div class="ref-group">Microphone</div>' +
      '<label class="row sel"><span>Microphone</span><select id="set-mic"><option value="">System default</option></select></label>' +
      '<div class="row mic-test-row"><button id="mic-test" class="btn" type="button">🎤 Test microphone</button><span id="mic-test-out" class="fine"></span></div>' +
      '<div id="mic-meter" class="mic-meter" hidden><div id="mic-level" class="mic-level"></div></div>' +
      '<p class="fine">Speech recognition uses the system default input (Windows: Settings → System → Sound → Input). The test shows which device is live. Romaji can be enabled in Learn.</p>' +
      '<div class="ref-group">Local AI</div>' +
      '<div id="ai-status" class="fine tts-status">' + esc(aiStatusText()) + '</div>' +
      '</div>';
  }

  function drawerHtml(tab) {
    if (tab === 'settings') return settingsHtml();
    if (tab === 'progress') return progressHtml();
    if (tab === 'speaking') {
      return '<h3>はなす · Speaking practice</h3><p class="sub">Build real conversation one small answer at a time. Say your answer aloud with the microphone, or type it if you prefer.</p>' +
        '<div class="ref-item"><div class="ref-group">Start here</div><div class="ref-en">I ask a simple question. You answer in Japanese. Then we review the meaning together.</div>' +
        '<button type="button" class="btn primary" data-drawer="start-speaking">Start replying in Japanese</button></div>' +
        (SRV.ai ? '<div class="ref-item"><div class="ref-group">AI conversation</div><div class="ref-en">Chat freely in Japanese with Sakura, who responds to your meaning.</div>' +
        '<button type="button" class="btn" data-drawer="start-ai">Start AI conversation</button></div>' : '') +
        '<div class="ref-group">Try saying these</div>' + D.phrases.slice(0, 8).map(function (p) {
          return '<div class="ref-item"><div class="ref-jp" data-speak="' + esc(p.jap) + '">' + esc(p.jap) + '</div><div class="ref-read">' + esc(p.reading) + '</div><div class="ref-en">' + esc(p.meaning) + '</div></div>';
        }).join('');
    }
    if (tab === 'phrases') {
      return '<h3>じっさいに つかう フレーズ</h3><p class="sub">Corrections and essential phrases from the pack. Tap any Japanese to hear it.</p>' +
        D.phrases.concat(D.directionPhrases || []).map(function (p) {
          return '<div class="ref-item"><div class="ref-jp" data-speak="' + esc(p.jap) + '">' + esc(p.jap) + '</div>' +
            '<div class="ref-read">' + esc(p.reading) + '</div><div class="ref-en">' + esc(p.meaning) + '</div>' +
            '<div class="ref-note">' + esc(p.note) + '</div></div>';
        }).join('') +
        '<div class="ref-group">Grammar points</div>' +
        D.grammar.map(function (g) { return '<div class="ref-item"><div class="ref-en">' + esc(g) + '</div></div>'; }).join('');
    }
    if (tab === 'intro') {
      return '<h3>じこしょうかい</h3><p class="sub">Use the parts that are true. Say it naturally — a shorter version is fine.</p>' +
        '<div class="ref-group">Template</div>' +
        D.intro.full.map(function (l) { return '<div class="ref-item"><div class="ref-jp" data-speak="' + esc(l.replace(/\[[^\]]*\]/g, 'なにか')) + '">' + esc(l) + '</div></div>'; }).join('') +
        '<div class="ref-group">Reading</div>' +
        D.intro.reading.map(function (l) { return '<div class="ref-item"><div class="ref-read" style="font-size:.95rem">' + esc(l) + '</div></div>'; }).join('') +
        '<div class="ref-group">Example answer</div>' +
        D.intro.example.map(function (l) { return '<div class="ref-item"><div class="ref-jp">' + esc(l) + '</div></div>'; }).join('');
    }
    if (tab === 'strategies') {
      return '<h3>かいわを つなぐ ことば</h3><p class="sub">A beginner doesn’t need every word — these keep the conversation going.</p>' +
        D.strategies.map(function (s) {
          return '<div class="ref-item"><div class="ref-jp" data-speak="' + esc(s.jap) + '">' + esc(s.jap) + '</div>' +
            '<div class="ref-en">' + esc(s.meaning) + '</div></div>';
        }).join('') +
        '<div class="ref-group">Answer pattern</div>' +
        '<div class="ref-item"><div class="ref-en">1. Answer the question. 2. Add one small detail. 3. Ask a related question back.</div>' +
        '<div class="ref-jp" style="margin-top:8px">チェスが好きです。よく チェスを します。〇〇さんは ゲームが 好きですか。</div>' +
        '<div class="ref-en">I like chess. I play chess often. Do you like games?</div></div>';
    }
    if (tab === 'vocab') {
      var out = '<h3>たいせつな たんご 100</h3><p class="sub">Recognise these when you hear them in simple sentences.</p>';
      var lastGroup = '';
      D.vocab.forEach(function (v) {
        if (v.group !== lastGroup) { out += '<div class="ref-group">' + esc(v.group) + '</div>'; lastGroup = v.group; }
        out += '<div class="ref-item"><div class="ref-jp" data-speak="' + esc(v.jap) + '">' + esc(v.jap) + ' <span class="ref-read">' + esc(v.reading) + '</span></div>' +
          '<div class="ref-en">' + esc(v.meaning) + '</div></div>';
      });
      return out;
    }
    if (tab === 'kanji') {
      var allVocab = (D.vocab || []).concat(D.directionVocab || []);
      var filter = kanjiFilter || 'everyday';
      var travelRe = /station|train|bus|ticket|road|way|place|shop|restaurant|bathroom|toilet|nearby|turn|left|right|straight|intersection|corner|entrance|exit|stairs|hallway|cross/i;
      var schoolRe = /school|teacher|student|class|lesson|study|book|page|homework|classroom/i;
      var selected = allVocab.filter(function (v) {
        var meaning = v.meaning || '';
        if (filter === 'directions') return v.group === 'Directions vocabulary (supplemental)';
        if (filter === 'school') return schoolRe.test(meaning) || /学校|先生|学生|授業|教室|宿題|本|ページ/.test(v.jap);
        if (filter === 'travel') return travelRe.test(meaning) || /駅|電車|バス|切符|道|場所|店|レストラン|トイレ|曲が|まっすぐ|交差点|角|入り口|出口/.test(v.jap);
        return !schoolRe.test(meaning) && !travelRe.test(meaning) && v.group !== 'Directions vocabulary (supplemental)';
      });
      var kanjiWords = {};
      selected.forEach(function (v) { Array.from(String(v.jap || '')).forEach(function (ch) {
        if (/^[\u4e00-\u9faf]$/.test(ch)) { kanjiWords[ch] = kanjiWords[ch] || []; if (kanjiWords[ch].length < 4) kanjiWords[ch].push(v); }
      }); });
      var filters = [['everyday','Everyday'],['school','School'],['travel','Travel'],['directions','Directions']];
      return '<h3>Kanji in useful words</h3><p class="sub">Filter by where you are likely to hear or use each word. Click a word to hear it.</p>' +
        '<div class="kanji-filters">' + filters.map(function (f) { return '<button type="button" class="kanji-filter' + (filter === f[0] ? ' on' : '') + '" data-kanji-filter="' + f[0] + '">' + f[1] + '</button>'; }).join('') + '</div>' +
        '<div class="kanji-list">' + Object.keys(kanjiWords).sort().map(function (ch) {
          return '<div class="ref-item kanji-card"><div class="kanji-char">' + esc(ch) + '</div><div>' + kanjiWords[ch].map(function (v) {
            return '<div class="kanji-word"><span class="ref-jp" data-speak="' + esc(v.jap) + '">' + esc(v.jap) + '</span> <span class="ref-read">' + esc(v.reading) + '</span><span class="ref-en">' + esc(v.meaning) + '</span></div>';
          }).join('') + '</div></div>';
        }).join('') + '</div>';
    }
    if (tab === 'patterns') {
      return '<h3>こたえの かたち</h3><p class="sub">Reusable frames — the point of the pack is patterns, not memorised sentences.</p>' +
        '<table class="ref-table"><thead><tr><th>Pattern</th><th>Example</th></tr></thead><tbody>' +
        D.patterns.map(function (p) {
          return '<tr><td class="jp">' + esc(p.pattern) + '<div class="ref-en">' + esc(p.meaning) + '</div></td>' +
            '<td class="jp" data-speak="' + esc(p.example) + '">' + esc(p.example) + '<div class="ref-en">' + esc(p.exampleMeaning) + '</div></td></tr>';
        }).join('') + '</tbody></table>';
    }
    if (tab === 'verbs') {
      return '<h3>どうしの かたち</h3><p class="sub">Know the dictionary form? Make sure you recognise it when it changes.</p>' +
        '<table class="ref-table"><thead><tr><th>Polite</th><th>Negative</th><th>Past</th><th>English</th></tr></thead><tbody>' +
        D.verbs.map(function (v) {
          return '<tr><td class="jp" data-speak="' + esc(v.polite) + '">' + esc(v.polite) + '<div class="ref-read">' + esc(v.dict) + '</div></td>' +
            '<td class="jp">' + esc(v.negative) + '</td><td class="jp">' + esc(v.past) + '</td><td>' + esc(v.meaning) + '</td></tr>';
        }).join('') + '</tbody></table>' +
        '<div class="ref-group">Endings to recognise</div>' +
        D.endings.map(function (e) {
          return '<div class="ref-item"><span class="ref-jp">' + esc(e.ending) + '</span> <span class="ref-en">— ' + esc(e.meaning) + '</span></div>';
        }).join('');
    }
    if (tab === 'milestones') {
      return '<h3>マイルストーン</h3><p class="sub">Practical goals — not pass/fail tests. Status is based on what you have practised.</p>' +
        msData().map(function (m, i) {
          var orig = D.milestones[i] || { items: [] };
          return '<div class="ref-item ms-item' + (m.done ? ' done' : '') + '">' +
            '<div class="ms-head"><span class="ref-jp" style="font-size:1rem">' + (m.done ? '✓ ' : '') + esc(m.title) + '</span>' +
            '<span class="ms-status">' + (m.done ? 'done' : 'next up') + '</span></div>' +
            '<div class="ref-en">' + esc(orig.text || m.en) + '</div>' +
            (orig.items.length ? '<ul class="ms-list">' + orig.items.map(function (it) { return '<li class="ref-jp" data-speak="' + esc(it) + '">' + esc(it) + '</li>'; }).join('') + '</ul>' : '') +
            '<div class="ms-detail">' + esc(m.detail) + '</div></div>';
        }).join('') +
        '<div class="ref-group">Daily practice (10–20 min)</div><div class="ref-item"><div class="ref-en">3–5 min review · 3–5 min listen without English · 3–5 min answer aloud · 3–5 min role-play. Shorter is fine. Sleep beats studying.</div></div>';
    }
    return '';
  }

  function progressHtml() {
    var practised = 0, strong = 0, seen = 0;
    D.questions.forEach(function (q) {
      var p = peek(q.id);
      if (p && p.n > 0) { practised++; seen += p.n; if (p.conf >= 5) strong++; }
    });
    var days = Object.keys(save.daily || {}).filter(function (d) { return save.daily[d].turns > 0; }).sort();
    var catHtml = D.categories.map(function (c) {
      var done = D.questions.filter(function (q) { return q.cat === c.id && peek(q.id) && peek(q.id).n > 0; }).length;
      return '<div class="cat-bar"><span>' + esc(c.name) + '</span><div class="bar"><div class="fill" style="width:' + (done / 20 * 100) + '%"></div></div><span class="n">' + done + '/20</span></div>';
    }).join('');
    var weak = D.questions.filter(function (q) { var p = peek(q.id); return p && p.n > 0 && p.conf < 3; })
      .sort(function (a, b) { return peek(a.id).conf - peek(b.id).conf; }).slice(0, 12);
    var weakHtml = weak.length ? weak.map(function (q) {
      var p = peek(q.id);
      return '<div class="weak-item"><div><div class="jp">' + esc(q.jap) + '</div><div class="en">' + esc(q.english) + '</div></div>' +
        '<span class="conf">' + esc(confLabel(p.conf)) + ' · ' + p.n + '×</span></div>';
    }).join('') : '<p class="sub">Nothing shaky yet. Questions you miss or need help with will show up here.</p>';

    return '<h3>しんちょく</h3><p class="sub">Practical progress, not a fluency score. A topic only counts as strong after repeated clean answers.</p>' +
      '<div class="prog-grid">' +
      '<div class="prog-box"><b>' + practised + '/200</b><span>questions practised</span></div>' +
      '<div class="prog-box"><b>' + seen + '</b><span>total answers</span></div>' +
      '<div class="prog-box"><b>' + strong + '</b><span>answered strong (5×)</span></div>' +
      '<div class="prog-box"><b>' + days.length + '</b><span>days practised</span></div>' +
      '</div>' +
      '<div class="ref-group">By topic</div>' + catHtml +
      '<div class="ref-group">Needs another look</div>' + weakHtml +
      (weak.length ? '<div class="drawer-actions"><button type="button" class="btn" data-drawer="practise-weak">Practise these now</button></div>' : '') +
      '<div class="drawer-actions">' +
      '<button type="button" class="btn" data-drawer="export">Export progress (JSON)</button>' +
      '<button type="button" class="btn" data-drawer="import">Import…</button>' +
      '<input type="file" id="import-file" accept="application/json,.json" hidden>' +
      '<button type="button" class="btn danger" data-drawer="reset">Reset all progress</button>' +
      '</div>' +
      (save.sessions.length ? '<div class="ref-group">Recent sessions</div>' + save.sessions.slice(0, 6).map(function (s) {
        return '<div class="weak-item"><div>' + esc(new Date(s.ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })) +
          ' · ' + esc((MODES[s.mode] || {}).name || s.mode) + '</div><span class="conf">' + s.items + ' ans · ' + s.fixed + ' fixes</span></div>';
      }).join('') : '');
  }

  function exportProgress() {
    var blob = new Blob([JSON.stringify(save, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'jp-tutor-progress-' + todayStr() + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    toast('Progress exported');
  }
  function importProgress(file) {
    var fr = new FileReader();
    fr.onload = function () {
      try {
        var data = JSON.parse(fr.result);
        if (!data || typeof data !== 'object' || !data.progress) throw new Error('Not a progress file');
        save = Object.assign(defaultSave(), data);
        save.settings = Object.assign(defaultSave().settings, data.settings || {});
        persist();
        renderDrawer(); renderStart();
        toast('Progress imported');
      } catch (e) { toast('Could not import: ' + e.message); }
    };
    fr.readAsText(file);
  }
  function resetProgress() {
    if (!window.confirm('Reset all progress, settings and session history? This cannot be undone.')) return;
    save = defaultSave();
    persist(); renderDrawer(); renderStart();
    toast('Progress reset');
  }

  /* ------------------------------------------------------------------ *
   * Start screen
   * ------------------------------------------------------------------ */
  function loadServerInfo() {
    if (location.protocol === 'file:' || typeof fetch !== 'function') { SRV.checked = true; return; }
    if (/^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname || '')) {
      fetch('/api/info', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (info) {
        if (info && info.ips && info.ips.length) renderPhoneCard(info);
      }).catch(function () { /* not served by serve.py — no phone panel */ });
      fetchCapabilities();
      setTimeout(fetchCapabilities, 6000);
      setTimeout(fetchCapabilities, 16000);
    }
  }
  function fetchCapabilities() {
    if (typeof fetch !== 'function') return;
    fetch('/api/capabilities', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (c) {
      if (!c) return;
      var wasAi = SRV.ai;
      SRV.tts = !!c.tts; SRV.ttsVoice = c.ttsVoice || SRV.ttsVoice; SRV.ai = !!c.ai; SRV.aiModel = c.aiModel || SRV.aiModel; SRV.checked = true;
      updateVoiceStatus();
      if (wasAi !== SRV.ai && $('#screen-start') && !$('#screen-start').hidden) renderStart();
      var ts = $('#tts-status'); if (ts) ts.textContent = ttsStatusText();
      var as = $('#ai-status'); if (as) as.textContent = aiStatusText();
    }).catch(function () { /* ignore */ });
  }
  function renderPhoneCard(info) {
    var box = $('#phone-card');
    if (!box) return;
    var ip = info.ips[0];
    var httpsUrl = info.https ? 'https://' + ip + ':' + info.https + '/index.html' : '';
    var httpUrl = 'http://' + ip + ':' + info.http + '/index.html';
    var qrTarget = httpsUrl || httpUrl;
    function row(tag, url) {
      return '<div class="url-row"><span class="url-tag">' + esc(tag) + '</span><code>' + esc(url) + '</code></div>';
    }
    box.innerHTML =
      '<img class="phone-qr" src="/qr.svg?u=' + encodeURIComponent(qrTarget) + '" alt="QR code for the phone address" width="164" height="164" onerror="this.style.display=\'none\'">' +
      '<div class="phone-text">' +
      '<h3>📱 Open on your phone</h3>' +
      '<p class="sub">Same Wi-Fi as this PC. Scan the code, or type one of these addresses into the phone browser.</p>' +
      (httpsUrl ? row('Phone · mic + typing', httpsUrl) : '') +
      row(httpsUrl ? 'Phone · typing only' : 'Phone · typing', httpUrl) +
      '<p class="fine">' + (httpsUrl ? 'The https address shows a “not private” warning (self-signed certificate) — tap Advanced → Continue. Only that version allows the 🎤 microphone; both play Japanese audio. ' : '') +
      'Progress is saved per device — use Export / Import in Progress to move it between PC and phone.</p>' +
      '</div>';
    box.hidden = false;
  }

  function renderStart() {
    var grid = $('#mode-grid');
    if (!grid) return;
    var newBtn = $('#btn-new'); if (newBtn) newBtn.hidden = true;
    grid.innerHTML = MODE_ORDER.filter(function (id) { return id !== 'ai' || SRV.ai; }).map(function (id) {
      var m = MODES[id];
      var n = poolFor(id).length;
      var cardCls = 'mode-card' + (id === save.settings.mode ? ' primary' : '') + (id === 'ai' ? ' ai-card' : '');
      var note = n ? n + (n === 1 ? ' question' : ' questions') : 'none yet';
      if (id === 'review' && !n) note = 'answer a few first';
      if (id === 'ai') note = 'local · ' + (SRV.aiModel || 'Qwen3.5-4B');
      return '<button type="button" class="' + cardCls + '" data-mode="' + id + '" title="' + esc(m.jp + ' — ' + m.name) + '">' +
        '<div class="m-top"><span class="m-jp">' + esc(m.jp) + '</span><span class="m-num">' + esc(note) + '</span></div>' +
        '<div class="m-name">' + esc(m.name) + '</div>' +
        '<div class="m-sub">' + esc(m.sub) + '</div>' +
        '<div class="m-go">はじめる → start</div></button>';
    }).join('');
    renderOverview();
    syncSettings();
  }

  function renderOverview() {
    var box = $('#overview-card');
    if (!box) return;
    var practised = 0, strong = 0, answers = 0;
    D.questions.forEach(function (q) {
      var p = peek(q.id);
      if (p && p.n > 0) { practised++; answers += p.n; if (p.conf >= 5) strong++; }
    });
    var days = Object.keys(save.daily || {}).filter(function (d) { return save.daily[d].turns > 0; }).length;
    var bars = D.categories.map(function (c) {
      var done = D.questions.filter(function (q) { return q.cat === c.id && peek(q.id) && peek(q.id).n > 0; }).length;
      return '<div class="cat-bar"><span>' + esc(c.name) + '</span><div class="bar"><div class="fill" style="width:' + (done / 20 * 100) + '%"></div></div><span class="n">' + done + '/20</span></div>';
    }).join('');
    var st = streak();
    var plan = todayPlan();
    var nm = nextMilestone();
    box.innerHTML = '<h3>Your progress so far</h3>' +
      '<div class="ov-stats">' +
      '<div class="ov-stat"><b>' + practised + '<small style="font-size:.8rem;color:var(--muted)">/200</small></b><span>questions practised</span></div>' +
      '<div class="ov-stat"><b>' + answers + '</b><span>answers</span></div>' +
      '<div class="ov-stat"><b>' + strong + '</b><span>strong</span></div>' +
      '<div class="ov-stat"><b>' + (st.cur || days) + '</b><span>day streak</span></div>' +
      '</div>' +
      (st.cur >= 2 ? '<p class="streak-line">🔥 ' + st.cur + '-day streak' + (st.kept ? ' — keep it going today.' : ' — practise today to keep it.') + '</p>' : '') +
      '<div class="cat-bars">' + bars + '</div>' +
      '<div class="ref-group">Today</div>' +
      '<div class="plan-list">' + plan.map(function (p) {
        return '<button type="button" class="plan-item" data-mode="' + esc(p.mode) + '"><span class="jp">' + esc(p.jp) + '</span><span>' + esc(p.en) + '</span></button>';
      }).join('') + '</div>' +
      (nm ? '<p class="fine ms-line">次のゴール: ' + esc(nm.title) + ' — ' + esc(nm.detail) + '</p>' : '<p class="fine ms-line">🎉 All five goals complete — well done.</p>');
  }

  function syncSettings() {
    syncReminder();
    var rate = $('#set-rate'), auto = $('#set-autospeak'), ratio = $('#set-ratio');
    if (rate) { rate.value = save.settings.rate; $('#set-rate-out').textContent = '×' + Number(save.settings.rate).toFixed(2); }
    if (auto) auto.checked = !!save.settings.autoSpeak;
    if (ratio) { ratio.value = save.settings.reviewRatio; $('#set-ratio-out').textContent = Math.round(save.settings.reviewRatio * 100) + '% review'; }
    var scriptEl = $('#set-script');
    if (scriptEl) scriptEl.value = save.settings.script || 'kanji';
    var micEl = $('#set-mic');
    if (micEl) micEl.value = save.settings.micId || '';
    var thEl = $('#set-theme');
    if (thEl) thEl.value = save.settings.theme || 'light';
    var ttsEl = $('#set-tts');
    if (ttsEl) ttsEl.value = save.settings.tts || 'auto';
    var tsEl = $('#tts-status');
    if (tsEl) tsEl.textContent = ttsStatusText();
    var asEl = $('#ai-status');
    if (asEl) asEl.textContent = aiStatusText();
  }

  function applyTheme() {
    var t = save.settings.theme || 'light';
    if (t === 'auto') t = (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', t === 'dark' ? 'dark' : 'light');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'dark' ? '#14110d' : '#bf3b2b');
  }

  var dailyReturn = 'screen-start', dailyRun = null;
  function dailyItems() {
    save.extraDaily = save.extraDaily || {};
    var day = todayStr();
    if (!save.extraDaily[day]) save.extraDaily[day] = { listen: [], shadow: [], words: [] };
    return save.extraDaily[day];
  }
  function recordDailyItem(kind, id) {
    var items = dailyItems();
    if (!items[kind].includes(id)) items[kind].push(id);
    persist();
  }
  function dailyQuestions() {
    var history = listeningHistory(), today = dailyItems().listen;
    var qs = listeningOrder().filter(function(q) { return today.indexOf(q.id) < 0; });
    function priority(q) {
      var h = history[q.id];
      return !h ? 1 : h.due <= Date.now() ? 0 : 2;
    }
    return qs.sort(function(a,b) { return priority(a)-priority(b); }).slice(0,5);
  }
  function dailyWords() {
    save.wordRecall = save.wordRecall || {};
    var seen = {}, today = dailyItems().words;
    var words = (D.vocab || []).concat(D.directionVocab || []).filter(function(v) {
      if (!v.jap || seen[v.jap] || today.indexOf(v.jap) >= 0) return false;
      seen[v.jap] = true; return true;
    });
    function priority(v) {
      var h = save.wordRecall[v.jap];
      return !h ? 1 : h.due <= Date.now() ? 0 : 2;
    }
    return words.sort(function(a,b) { return priority(a)-priority(b); }).slice(0,5);
  }
  function openDaily() {
    var screen = $('#screen-daily');
    if (!screen.hidden) return;
    ['screen-start','screen-chat','screen-learn'].forEach(function(id) {
      if (!$('#'+id).hidden) dailyReturn = id;
      $('#'+id).hidden = true;
    });
    closeDrawer(); screen.hidden = false; document.body.classList.add('daily-open');
    dailyRun = null; renderDaily(); window.scrollTo(0,0);
  }
  window.__jtOpenDaily = openDaily;
  function closeDaily() {
    if (dailyRun) { dailyRun = null; renderDaily(); return; }
    $('#screen-daily').hidden = true; document.body.classList.remove('daily-open');
    $('#'+dailyReturn).hidden = false; window.scrollTo(0,0);
  }
  function renderDaily() {
    var body = $('#daily-body'), items = dailyItems();
    if (!dailyRun) {
      body.innerHTML = '<p class="lede">Three short exercises using your practice history. Aim for about ten minutes.</p>' +
        [['listen','Listen and understand','Hear a question and give its English meaning.'],
         ['shadow','Listen and repeat','Hear a sentence, then say it aloud at the same pace.'],
         ['words','Recall words','Hear a word, guess its meaning, then reveal it.']].map(function(row) {
          var n = items[row[0]].length;
          return '<div class="daily-card"><div><h3>'+row[1]+'</h3><p>'+row[2]+'</p><small>'+Math.min(n,5)+' / 5 today</small></div>' +
            '<button type="button" class="btn" data-daily-start="'+row[0]+'">'+(n>=5?'Practise more':'Start')+'</button></div>';
        }).join('') + '<p class="fine">Due reviews come first, followed by new material. You can practise more after finishing.</p>';
      return;
    }
    var run = dailyRun, item = run.items[run.index];
    if (!item) {
      body.innerHTML = '<div class="daily-card"><div><h3>Practice complete</h3><p>You finished '+run.index+' items.</p></div></div>' +
        '<button class="btn primary" type="button" data-daily-finish>Back to daily practice</button>';
      return;
    }
    var title = run.kind === 'shadow' ? 'Listen and repeat' : 'Recall words';
    var text = run.kind === 'shadow' ? item.jap : item.jap;
    var reading = item.reading || '';
    body.innerHTML = '<div class="daily-card daily-exercise"><div><small>'+title+' · '+(run.index+1)+' / '+run.items.length+'</small>' +
      '<h3>'+(run.kind === 'shadow' ? 'Listen, then repeat aloud' : 'What does this word mean?')+'</h3>' +
      '<button class="btn primary" type="button" data-daily-play>▶ Play audio</button> ' +
      '<button class="btn" type="button" data-daily-reveal>'+(run.revealed?'Answer shown':'Reveal answer')+'</button>' +
      (run.revealed ? '<div class="daily-reveal"><div lang="ja">'+esc(text)+'</div><small>'+esc(reading)+'</small><p>'+esc(item.english || item.meaning)+'</p></div>' +
        '<div class="meaning-rate-actions"><button type="button" data-daily-grade="got">'+(run.kind==='shadow'?'Repeated':'Got it')+'</button>' +
        '<button type="button" data-daily-grade="missed">Needs practice</button></div>' : '') + '</div></div>';
  }
  function handleDailyClick(e) {
    if (e.target.closest('[data-daily-back]')) { closeDaily(); return; }
    if (e.target.closest('[data-daily-finish]')) { dailyRun = null; renderDaily(); return; }
    var start = e.target.closest('[data-daily-start]');
    if (start) {
      var kind = start.getAttribute('data-daily-start');
      if (kind === 'listen') {
        var qs = dailyQuestions();
        if (!qs.length) qs = listeningOrder().slice(0,5);
        if (S && !S.ended && S.items.length && !window.confirm('End the current session and start daily listening?')) return;
        if (S && !S.ended) endSession(false);
        goStart(); startSession('listening', qs.map(function(q) { return q.id; })); return;
      }
      var list;
      if (kind === 'shadow') {
        var done = dailyItems(), recent = done.listen.filter(function(id) { return done.shadow.indexOf(id) < 0; });
        list = recent.map(function(id) { return E.QBYID[id]; }).filter(Boolean).concat(dailyQuestions()).slice(0,5);
      } else list = dailyWords();
      if (!list.length) list = kind === 'shadow' ? listeningOrder().slice(0,5) : (D.vocab || []).slice(0,5);
      dailyRun = { kind: kind, items: list, index: 0, revealed: false };
      renderDaily(); if (list[0]) speakText(list[0].jap); return;
    }
    if (!dailyRun) return;
    var run = dailyRun, item = run.items[run.index];
    if (!item) return;
    if (e.target.closest('[data-daily-play]')) { speakText(item.jap, 0.8); return; }
    if (e.target.closest('[data-daily-reveal]')) { run.revealed = true; renderDaily(); return; }
    var grade = e.target.closest('[data-daily-grade]');
    if (grade && run.revealed) {
      var got = grade.getAttribute('data-daily-grade') === 'got';
      if (run.kind === 'words') {
        save.wordRecall = save.wordRecall || {};
        save.wordRecall[item.jap] = { due: Date.now() + (got ? 7 : 1) * LISTEN_DAY };
      }
      recordDailyItem(run.kind, run.kind === 'shadow' ? item.id : item.jap);
      countDaily(); run.index++; run.revealed = false; renderDaily();
      if (run.items[run.index]) speakText(run.items[run.index].jap);
    }
  }
  function goStart() {
    $('#screen-daily').hidden = true; document.body.classList.remove('daily-open');
    var guide = $('#listening-guide'); if (guide) guide.hidden = true;
    S = null; cur = null; pendingAskBack = null;
    $('#screen-chat').hidden = true;
    $('#screen-start').hidden = false;
    closeDrawer();
    renderStart();
    updateHelperState();
  }

  function goHome() {
    var chat = $('#screen-chat');
    if (!chat.hidden) {
      chat.classList.remove('entering');
      chat.classList.add('leaving');
      setTimeout(function () { chat.classList.remove('leaving'); finishGoHome(); }, 200);
    } else {
      finishGoHome();
    }
  }
  function finishGoHome() {
    if (S && !S.ended) {
      S.ended = true; pendingAskBack = null; cur = null;
      renderChips();
      stopAudio();
      persist();
    }
    goStart();
    var st = $('#screen-start');
    if (st) { st.classList.remove('entering'); void st.offsetWidth; st.classList.add('entering'); }
  }

  /* ------------------------------------------------------------------ *
   * Settings handlers, drawer handlers, event wiring
   * ------------------------------------------------------------------ */
  function toast(text) {
    var t = $('#toast');
    if (!t) return;
    t.textContent = text; t.hidden = false;
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.hidden = true; }, 2200);
  }

  /* ------------------------------------------------------------------ *
   * Microphone settings (device list + level test)
   * ------------------------------------------------------------------ */
  function refreshMicList() {
    var sel = $('#set-mic');
    if (!sel || !navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    navigator.mediaDevices.enumerateDevices().then(function (devs) {
      var ins = devs.filter(function (d) { return d.kind === 'audioinput'; });
      var curVal = save.settings.micId || '';
      var html = '<option value="">System default</option>';
      ins.forEach(function (d, i) {
        var label = d.label || ('Microphone ' + (i + 1));
        html += '<option value="' + esc(d.deviceId) + '">' + esc(label) + '</option>';
      });
      sel.innerHTML = html;
      sel.value = curVal;
      if (sel.value !== curVal) sel.value = '';
    }).catch(function () { /* ignore */ });
  }

  var micStream = null, micTimer = null;
  function stopMicTest() {
    if (micTimer) { clearInterval(micTimer); micTimer = null; }
    if (micStream) {
      micStream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
      micStream = null;
    }
    var meter = $('#mic-meter');
    if (meter) meter.hidden = true;
    var level = $('#mic-level');
    if (level) level.style.width = '0%';
  }
  function testMic() {
    var out = $('#mic-test-out');
    var md = navigator.mediaDevices;
    if (!md || !md.getUserMedia) {
      if (out) out.textContent = 'Microphone testing needs https or localhost (the .exe is fine).';
      return;
    }
    stopMicTest();
    var id = save.settings.micId || '';
    var constraints = { audio: id ? { deviceId: { exact: id } } : true };
    if (out) out.textContent = 'Requesting microphone…';
    md.getUserMedia(constraints).then(function (stream) {
      micStream = stream;
      var AC = window.AudioContext || window.webkitAudioContext;
      var ctx = new AC();
      var src = ctx.createMediaStreamSource(stream);
      var an = ctx.createAnalyser();
      an.fftSize = 512; src.connect(an);
      var data = new Uint8Array(an.frequencyBinCount);
      var meter = $('#mic-meter'), levelEl = $('#mic-level');
      if (meter) meter.hidden = false;
      var track = stream.getAudioTracks()[0];
      var label = (track && track.label) || 'microphone';
      if (out) out.textContent = 'Testing: ' + label + ' — say 「あいうえお」';
      var startT = Date.now();
      micTimer = setInterval(function () {
        an.getByteTimeDomainData(data);
        var sum = 0;
        for (var i = 0; i < data.length; i++) { var x = (data[i] - 128) / 128; sum += x * x; }
        var rms = Math.sqrt(sum / data.length);
        if (levelEl) levelEl.style.width = Math.min(100, Math.round(rms * 400)) + '%';
        if (Date.now() - startT > 6000) {
          stopMicTest();
          try { ctx.close(); } catch (e) { /* ignore */ }
          if (out) out.textContent = 'Test finished (' + label + ').';
          refreshMicList();
        }
      }, 80);
    }).catch(function (err) {
      var nm = err && err.name ? err.name : String(err);
      if (out) out.textContent = nm === 'NotAllowedError' ? 'Microphone permission was blocked.' : ('Could not open the microphone: ' + nm);
    });
  }

  /* ------------------------------------------------------------------ *
   * Local AI conversation (llama.cpp + Qwen3.5-4B, proxied by serve.py)
   * ------------------------------------------------------------------ */
  var AI_SYSTEM = 'You are さくら (Sakura), a friendly Japanese conversation partner for a beginner (CEFR A1). Do not assume or comment on the learner’s age, school, gender, hobbies, or life details unless they tell you. ' +
    'Speak in simple, natural Japanese (です/ます), kana-friendly, with short sentences. Ask at most ONE short question. ' +
    'Never use romaji in Japanese text. Respond to the learner’s meaning first. If they say they understood one part but not another, explain the unclear part briefly in English and ask what they want explained; do not correct their Japanese in that turn. ' +
    'Only correct mistakes that change meaning or when the learner asks. Respect the learner’s chosen first-person words: 僕 (boku) is valid masculine style, not an error. Never praise someone for being an adult or claim their age makes them an adult. ' +
    'If the student writes in English, reply briefly in simple Japanese and show the Japanese sentence they could use. ' +
    'Always answer with a single JSON object, no markdown, with exactly these keys: ' +
    '{"reply_jp": "your Japanese reply", "reply_kana": "the same reply written only in hiragana/katakana (katakana stays katakana)", "reply_en": "English translation", ' +
    '"correction_you": "the student sentence if it has a real mistake, else empty string", "correction_better": "a natural corrected version, else empty string", "correction_why": "short English explanation of the fix, else empty string"}. ' +
    'Correct at most one important mistake per turn; if the sentence is fine, leave the three correction_* keys as empty strings (never the word None). ' +
    'Always end your reply with ONE short, easy question for the student. Keep the conversation going: react to what they said, add a tiny detail, then ask.';

  function startAiSession() {
    S.aiHist = [];
    var m = tutorReply([
      { jp: 'こんにちは！ わたしは さくらです。きょうは なにを はなしましょうか。まず、なまえを おしえてください。', reading: 'こんにちは！ わたしは さくらです。きょうは なにを はなしましょうか。まず、なまえを おしえてください。', english: 'Hi! I’m Sakura. What shall we talk about today? First, tell me your name.' }
    ], { showEnglish: true });
    cur = { q: null, msgId: m.id, helped: 0, assisted: false, attempts: 0, answered: false, ai: true };
    renderChat(); updateHelperState();
    if (save.settings.autoSpeak) speakText('こんにちは！ わたしは さくらです。なまえを おしえてください。');
  }

  function aiMessages(extraUser) {
    var msgs = [{ role: 'system', content: AI_SYSTEM }];
    (S.aiHist || []).forEach(function (h) { msgs.push({ role: h.role, content: h.content }); });
    if (extraUser) msgs.push({ role: 'user', content: extraUser });
    return msgs;
  }

  function aiRequest(messages) {
    return fetch('/api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: messages }) })
      .then(function (r) { return r.json(); })
      .then(function (d) { return d && d.ok && d.reply ? d.reply : null; })
      .catch(function () { return null; });
  }

  function handleAiAnswer(text) {
    if (!S || S.ended || S.aiBusy) return;
    S.aiBusy = true; S.turns++; S.sinceAsk++;
    countDaily(); updateTurnStat();
    if (!S.aiHist) S.aiHist = [];
    S.aiHist.push({ role: 'user', content: text });
    var typing = pushMsg({ role: 'typing', text: 'さくら が かんがえています' });
    renderChat();
    aiRequest(aiMessages()).then(function (data) {
      S.aiBusy = false;
      messages = messages.filter(function (m) { return m.id !== typing.id; });
      if (!data || !data.reply_jp) {
        pushMsg({ role: 'note', text: 'The local AI did not answer. Check that the model server is running (llama-server on port 8088), then try again — or pick another mode.' });
        renderChat(); updateHelperState();
        return;
      }
      S.aiHist.push({ role: 'assistant', content: data.reply_jp });
      if (data.correction_better && data.correction_you && data.correction_why) {
        pushMsg({ role: 'feedback', said: data.correction_you, natural: data.correction_better, why: data.correction_why });
      }
      tutorReply([{ jp: data.reply_jp, reading: (data.reply_kana && data.reply_kana !== data.reply_jp) ? data.reply_kana : null, english: data.reply_en || null }], { showEnglish: true });
      speakText(data.reply_jp);
      renderChat();
      updateHelperState();
    });
  }

  function aiSkip() {
    if (!S || S.aiBusy) return;
    S.aiBusy = true;
    var typing = pushMsg({ role: 'typing', text: 'さくら が かんがえています' });
    renderChat();
    aiRequest(aiMessages('（Please ask me a new, different question to keep practising.）')).then(function (data) {
      S.aiBusy = false;
      messages = messages.filter(function (m) { return m.id !== typing.id; });
      if (!data || !data.reply_jp) { pushMsg({ role: 'note', text: 'The local AI did not answer.' }); renderChat(); return; }
      S.aiHist.push({ role: 'assistant', content: data.reply_jp });
      tutorReply([{ jp: data.reply_jp, reading: (data.reply_kana && data.reply_kana !== data.reply_jp) ? data.reply_kana : null, english: data.reply_en || null }], { showEnglish: true });
      speakText(data.reply_jp);
      renderChat(); updateHelperState();
    });
  }

  function wire() {
    $('#btn-daily').addEventListener('click', openDaily);
    $('#screen-daily').addEventListener('click', handleDailyClick);
    // start screen: mode cards
    $('#mode-grid').addEventListener('click', function (e) {
      var b = e.target.closest('[data-mode]');
      if (!b) return;
      startSession(b.getAttribute('data-mode'));
    });
    // settings (the controls live in the Settings panel, so use delegation)
    document.addEventListener('input', function (e) {
      var id = e.target && e.target.id;
      if (id === 'set-rate') { save.settings.rate = parseFloat(e.target.value); persist(); syncSettings(); updateVoiceStatus(); }
      else if (id === 'set-ratio') { save.settings.reviewRatio = parseFloat(e.target.value); persist(); syncSettings(); }
    });
    document.addEventListener('change', function (e) {
      var id = e.target && e.target.id;
      if (id === 'set-reminder' || id === 'set-reminder-time') { configureReminder(); }
      else if (id === 'set-autospeak') { save.settings.autoSpeak = e.target.checked; persist(); }
      else if (id === 'set-script') { save.settings.script = e.target.value; persist(); }
      else if (id === 'set-mic') { save.settings.micId = e.target.value || ''; persist(); }
      else if (id === 'set-theme') { save.settings.theme = e.target.value; persist(); applyTheme(); }
      else if (id === 'set-tts') { save.settings.tts = e.target.value; persist(); updateVoiceStatus(); var ts = $('#tts-status'); if (ts) ts.textContent = ttsStatusText(); }
    });
    $('#overview-card').addEventListener('click', function (e) {
      var b = e.target.closest('[data-mode]');
      if (!b) return;
      if (S && !S.ended && S.items.length) { if (!window.confirm('End this session and start this one?')) return; endSession(false); }
      goStart();
      startSession(b.getAttribute('data-mode'));
    });

    // top buttons
    $('#btn-settings').addEventListener('click', function () { openDrawer('settings'); });
    $('#btn-progress').addEventListener('click', function () { openDrawer('progress'); });
    $('#btn-ref').addEventListener('click', openLearnPage);
    $('#btn-learn-back').addEventListener('click', closeLearnPage);
    $('#learn-tabs').addEventListener('click', function (e) { var t = e.target.closest('[data-tab]'); if (!t) return; drawerTab = t.getAttribute('data-tab'); renderLearnPage(); });
    $('#learn-body').addEventListener('click', function (e) { var f = e.target.closest('[data-kanji-filter]'); if (f) { kanjiFilter = f.getAttribute('data-kanji-filter'); renderLearnPage(); return; } var sp = e.target.closest('[data-speak]'); if (sp) speakText(sp.getAttribute('data-speak'), 0.82); var a = e.target.closest('[data-drawer]'); if (a) { var action = a.getAttribute('data-drawer'); closeLearnPage(); if (action === 'start-speaking') startSession('guided'); if (action === 'start-ai') startSession('ai'); } });
    $('#learn-body').addEventListener('change', function (e) { if (e.target && e.target.id === 'learn-romaji') { save.settings.showRomaji = e.target.checked; persist(); renderLearnPage(); return; } if (e.target && e.target.id === 'import-file' && e.target.files && e.target.files[0]) importProgress(e.target.files[0]); });
    $('#btn-new').addEventListener('click', function () {
      if (S && !S.ended && S.items.length) { if (!window.confirm('End this session and go back to the start screen?')) return; endSession(false); }
      goStart();
    });

    // drawer
    $('#drawer-close').addEventListener('click', closeDrawer);
    $('#scrim').addEventListener('click', closeDrawer);
    $('#drawer-tabs').addEventListener('click', function (e) {
      var t = e.target.closest('[data-tab]');
      if (!t) return;
      drawerTab = t.getAttribute('data-tab');
      renderDrawer();
    });
    $('#drawer-body').addEventListener('click', function (e) {
      var sp = e.target.closest('[data-speak]');
      if (sp) { speakText(sp.getAttribute('data-speak'), 0.82); return; }
      var act = e.target.closest('[data-drawer]');
      if (!act) return;
      var a = act.getAttribute('data-drawer');
      if (a === 'start-speaking') { closeDrawer(); startSession('guided'); return; }
      if (a === 'start-ai') { closeDrawer(); startSession('ai'); return; }
      if (a === 'export') exportProgress();
      if (a === 'import') { var f = $('#import-file'); if (f) f.click(); }
      if (a === 'reset') resetProgress();
      if (a === 'practise-weak') { closeDrawer(); startSession('review', weakIds(20)); }
    });
    $('#drawer-body').addEventListener('change', function (e) {
      if (e.target && e.target.id === 'import-file' && e.target.files && e.target.files[0]) importProgress(e.target.files[0]);
    });

    // chat (delegated)
    $('#chat').addEventListener('click', function (e) {
      var playWord = e.target.closest('[data-listen-play]');
      if (playWord) {
        var selected = playWord.closest('.listening-answer').querySelector('[data-listen-word][aria-expanded="true"]');
        if (selected) speakListeningWord(selected);
        return;
      }
      var word = e.target.closest('[data-listen-word]');
      if (word) {
        var card = word.closest('.listening-answer'), detail = card.querySelector('.listen-definition');
        card.querySelectorAll('[data-listen-word]').forEach(function(b) { b.setAttribute('aria-expanded', 'false'); });
        detail.hidden = false;
        word.setAttribute('aria-expanded', 'true');
        detail.querySelector('.listen-definition-text').textContent = word.textContent + ' · ' + word.getAttribute('data-reading') + ' · ' + word.getAttribute('data-meaning');
        speakListeningWord(word);
        return;
      }
      var fl = e.target.closest('[data-act="flip"]');
      if (fl) {
        save.settings.script = save.settings.script === 'kanji' ? 'kana' : 'kanji';
        persist(); syncSettings();
        messages.forEach(function (mm) { if (mm.qcard) mm.script = save.settings.script; });
        renderChat(); return;
      }
      var sp = e.target.closest('[data-act="replay"]');
      if (sp) {
        var card = sp.closest('[data-question-id]');
        var qid = card && card.getAttribute('data-question-id');
        var source = qid ? messages.find(function (mm) { return mm.qcard && mm.q && String(mm.q.id) === qid; }) : null;
        if (source && source.q) speakText(source.q.jap);
        else if (cur && cur.q) speakText(cur.q.jap);
        return;
      }
      var mark = e.target.closest('[data-review-mark]');
      if (mark) {
        var item = messages.find(function (mm) { return mm.role === 'feedback' && mm.kind === 'meaning' && mm.qid === mark.getAttribute('data-qid') && !mm.rated; });
        if (!item) return;
        var p = pg(item.qid), grade = mark.getAttribute('data-review-mark');
        p.n++; p.last = todayStr();
        if (grade === 'got') { p.ok++; p.conf = Math.min(5, p.conf + 1); item.ratingLabel = 'Got it'; }
        else if (grade === 'partial') { p.conf = Math.max(1, Math.min(3, p.conf)); item.ratingLabel = 'Partly understood'; }
        else { p.bad++; p.conf = Math.max(0, p.conf - 1); item.ratingLabel = 'Missed — added to review'; }
        item.rated = true;
        recordListening(item.qid, grade, true);
        save.recent.unshift(item.qid); save.recent = save.recent.filter(function (v, i, a) { return a.indexOf(v) === i; }).slice(0, 30);
        var sessionItem = S && S.items.find(function (it) { return it.qid === item.qid && it.note === 'meaning checked'; });
        if (sessionItem) { sessionItem.note = item.ratingLabel; sessionItem.quality = grade === 'got' ? 3 : (grade === 'partial' ? 2 : 0); }
        persist(); renderChat(); renderStart(); return;
      }
      var act = e.target.closest('[data-action]');
      if (!act) return;
      var a = act.getAttribute('data-action');
      if (a === 'again') goStart();
      if (a === 'review') { startSession('review'); }
    });

    // helper bar
    $('#helper').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-act]');
      if (!b || b.disabled) return;
      var act = b.getAttribute('data-act');
      var target = cur ? cur.msgId : (lastTutorMsg() ? lastTutorMsg().id : 0);
      if (act === 'replay') { if (cur && cur.q) speakText(cur.q.jap); else { var lt = lastTutorMsg(); if (lt && lt.blocks && lt.blocks[0]) speakText(lt.blocks[0].jp); } return; }
      if (act === 'slow') { if (cur && cur.q) speakText(cur.q.jap, 0.6); else { var lt2 = lastTutorMsg(); if (lt2 && lt2.blocks && lt2.blocks[0]) speakText(lt2.blocks[0].jp, 0.6); } return; }
      if (act === 'reading') {
        if (cur && !cur.answered) cur.assisted = true;
        setReveal(target, 'reading');
        return;
      }
      if (act === 'english') { setReveal(target, 'english'); return; }
      if (act === 'help') { pressHelp(); return; }
      if (act === 'dunno') { answerDunno(); return; }
      if (act === 'skip') { skipQuestion(); return; }
    });

    // chips (ask-back suggestions)
    $('#chips').addEventListener('click', function (e) {
      var b = e.target.closest('[data-chip]');
      if (!b || !pendingAskBack) return;
      submit(b.getAttribute('data-chip'), 'chip');
    });

    // composer
    $('#send').addEventListener('click', function () { submit($('#input').value, 'text'); });
    $('#input').addEventListener('input', function () {
      if (!recActive) return;
      recBase = $('#input').value || '';
      recFinal = ''; nativeFinal = '';
    });
    $('#input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); submit($('#input').value, 'text'); }
    });
    $('#mic').addEventListener('click', startMic);
    $('#btn-end').addEventListener('click', function () { endSession(false); });
    $('#btn-home').addEventListener('click', function () { try { this.blur(); } catch (e) {} goHome(); });
    var brandEl = $('.brand');
    if (brandEl) brandEl.addEventListener('click', function () { if (!$('#screen-chat').hidden) goHome(); });
    document.addEventListener('click', function (e) {
      if (e.target && e.target.id === 'mic-test') testMic();
    });
    refreshMicList();
    if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
      navigator.mediaDevices.addEventListener('devicechange', refreshMicList);
    }

    // keyboard shortcuts
    document.addEventListener('keydown', function (e) {
      if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
      if ($('#screen-chat').hidden) return;
      if (e.key === 'r') { var b = $('[data-act="reading"]'); if (b && !b.disabled) b.click(); }
      if (e.key === 'e') { var c = $('[data-act="english"]'); if (c && !c.disabled) c.click(); }
      if (e.key === 'Escape') closeDrawer();
    });

    if (synth) {
      try { synth.addEventListener('voiceschanged', refreshVoices); } catch (err) { synth.onvoiceschanged = refreshVoices; }
    }
  }

  /* ------------------------------------------------------------------ *
   * Init
   * ------------------------------------------------------------------ */
  function init() {
    // Desktop app window (JapaneseTutor.exe) is opened with ?app=1: tell the local server
    // when this page goes away so the app can shut its server down.
    if (/[?&]app=1/.test(location.search) && /^(127\.0\.0\.1|localhost)$/.test(location.hostname)) {
      document.documentElement.classList.add('app-mode');
      window.addEventListener('pagehide', function () {
        try { navigator.sendBeacon('/api/bye'); } catch (e) { /* ignore */ }
      });
    }
    load();
    applyTheme();
    wire();
    refreshVoices();
    setTimeout(refreshVoices, 400);
    setTimeout(refreshVoices, 1200);
    renderStart();
    loadServerInfo();
    updateHelperState();
    if (window.matchMedia) {
      try {
        window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () {
          if ((save.settings.theme || 'light') === 'auto') applyTheme();
        });
      } catch (e) { /* ignore */ }
    }
    if (location.hash === '#daily') openDaily();
    // Deep link: #mode=travel starts immediately
    var m = (location.hash || '').match(/mode=(\w+)/);
    if (m && MODES[m[1]]) startSession(m[1]);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  // expose for debugging / tests
  window.JTApp = {
    startSession: startSession, endSession: endSession, submit: submit, goStart: goStart,
    getSession: function () { return S; }, getCurrent: function () { return cur; },
    getMessages: function () { return messages; }, getSave: function () { return save; },
    openDrawer: openDrawer, pressHelp: pressHelp, skipQuestion: skipQuestion
  };
})();
