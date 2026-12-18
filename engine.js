/* engine.js — offline tutor brain for the Japanese A1 Conversation Tutor.
 * Pure functions only (no DOM). Loaded in the browser as a classic script and
 * also require()-able from Node for tests. Depends on window.JT_DATA (data.js).
 */
(function (global) {
  'use strict';

  var D = global.JT_DATA;
  var QBYID = {};
  D.questions.forEach(function (q) { QBYID[q.id] = q; });

  /* ------------------------------------------------------------------ *
   * Text helpers
   * ------------------------------------------------------------------ */

  function toHira(s) {
    return String(s).replace(/[\u30a1-\u30f6]/g, function (c) {
      return String.fromCharCode(c.charCodeAt(0) - 0x60);
    });
  }

  // Folded form used for matching: NFKC, katakana -> hiragana, lowercase, no punctuation/space.
  function fold(s) {
    if (!s) return '';
    var t = String(s).normalize('NFKC');
    t = toHira(t).toLowerCase();
    return t.replace(/[\s\u3000。、，．,.!！?？「」『』（）()【】\[\]～~"'’“”…:;・・]/g, '');
  }

  function stripEnd(s) {
    return String(s || '').trim().replace(/[\s\u3000。、，．,.!！?？]+$/g, '');
  }

  function countJapanese(s) {
    var m = String(s || '').match(/[\u3040-\u30ff\u4e00-\u9fff々]/g);
    return m ? m.length : 0;
  }

  function hasJapanese(s) {
    return /[\u3040-\u30ff\u4e00-\u9fff々]/.test(String(s || ''));
  }

  /* ------------------------------------------------------------------ *
   * Question classification
   * ------------------------------------------------------------------ */

  var WH_RULES = [
    { key: 'age', re: /なんさい|いくつ(?!か)/ },
    { key: 'month', re: /なんがつ/ },
    { key: 'weekday', re: /なんようび/ },
    { key: 'clock', re: /なんじ/ },
    { key: 'year', re: /なんねん|なんねんせい/ },
    { key: 'count', re: /なんにん|なんまい|なんぼん|なんさつ|なんだい|なんびき/ },
    { key: 'price', re: /いくら/ },
    { key: 'duration', re: /どのくらい|どれくらい|なんじかん/ },
    { key: 'language', re: /なにご/ },
    { key: 'name', re: /なまえ|だれ|どなた|なんとよべば/ },
    { key: 'origin', re: /どこからきました|しゅっしん/ },
    { key: 'choice', re: /どちら|どっち/ },
    { key: 'place', re: /どこ/ },
    { key: 'which', re: /どれ|どの/ },
    { key: 'kind', re: /どんな/ },
    { key: 'time', re: /いつ/ },
    { key: 'why', re: /どうして|なぜ/ },
    { key: 'howthink', re: /どうおもいます|どうですか/ },
    { key: 'how', re: /どうやって|どう/ },
    { key: 'what', re: /なに|なん/ }
  ];

  var EXPECT = {
    age: /さい|才|歳|ねんれい/,
    month: /がつ|月/,
    weekday: /ようび|曜日/,
    clock: /じ|時|ふん|ぷん|はん|半/,
    year: /ねん|年|せい|生/,
    count: /にん|人|まい|枚|こ|個|さつ|冊|だい|台|ひき|匹|ぼん|本|はい|杯|かい|回|つ|めい|名/,
    price: /えん|円|ドル|どる|\d/,
    duration: /じかん|時間|ふん|分|にち|日|しゅうかん|週間|かげつ|か月|ねん|年|くらい|ぐらい|えん|円|きろ|キロ|めーとる|メートル/,
    language: /ご|語|にほんご|えいご|日本語|英語/,
    clockdst: /\d/
  };

  var EXPECT_TIP = {
    age: 'For age, add 歳（さい）: 16歳です。',
    month: 'For months, add 月（がつ）: 5月です。',
    weekday: 'For days, add 曜日（ようび）: 月曜日です。',
    clock: 'For clock time, add 時（じ）: 7時です。',
    count: 'For a count of people, add 人（にん）: 3人です。',
    price: 'For a price, add 円（えん）: 500円です。',
    duration: 'For a length of time, add 時間（じかん） or 分（ふん）: 30分です。',
    name: 'Names take です: ［なまえ］です。'
  };

  function classify(q) {
    if (q.id === 'INTRO') {
      return { type: 'intro', wh: null, options: [], j: fold(q.jap) };
    }
    // Readings are pure kana, so pattern matching runs on the reading.
    var j = fold(q.reading || q.jap);
    var wh = null;
    for (var i = 0; i < WH_RULES.length; i++) {
      if (WH_RULES[i].re.test(j)) { wh = WH_RULES[i].key; break; }
    }
    var type = 'yesno';
    if (/ませんか/.test(j)) type = 'invite';
    else if (/てもいいですか/.test(j)) type = 'permission';
    else if (/もらえますか|ください/.test(j)) type = 'request';
    else if (wh) type = 'wh';

    // Choice questions: keep both the Japanese and kana form of each option.
    var options = [];
    var m = j.match(/^(.+?)と(.+?)、?(?:どちら|どっち)が/);
    if (m) {
      var mj = fold(q.jap).match(/^(.+?)と(.+?)、?(?:どちら|どっち)が/);
      options = [
        { jap: mj ? mj[1] : m[1], reading: m[1] },
        { jap: mj ? mj[2] : m[2], reading: m[2] }
      ];
      wh = 'choice';
    }
    return { type: type, wh: wh, options: options, j: j };
  }

  /* ------------------------------------------------------------------ *
   * Grammar checks — every rule is sourced from the pack's own notes
   * ------------------------------------------------------------------ */

  // Dictionary form -> polite forms, used to catch 行くます / 食べるます / 行くたい / casual endings.
  var VERBS = [
    ['行く', 'いく', '行きます', '行き', 'いきます'], ['来る', 'くる', '来ます', '来', 'きます'],
    ['帰る', 'かえる', '帰ります', '帰り', 'かえります'], ['食べる', 'たべる', '食べます', '食べ', 'たべます'],
    ['飲む', 'のむ', '飲みます', '飲み', 'のみます'], ['見る', 'みる', '見ます', '見', 'みます'],
    ['聞く', 'きく', '聞きます', '聞き', 'ききます'], ['話す', 'はなす', '話します', '話し', 'はなします'],
    ['言う', 'いう', '言います', '言い', 'いいます'], ['読む', 'よむ', '読みます', '読み', 'よみます'],
    ['買う', 'かう', '買います', '買い', 'かいます'], ['分かる', 'わかる', 'わかります', 'わかり', 'わかります'],
    ['知る', 'しる', '知ります', '知り', 'しります'], ['思う', 'おもう', '思います', '思い', 'おもいます'],
    ['待つ', 'まつ', '待ちます', '待ち', 'まちます'], ['使う', 'つかう', '使います', '使い', 'つかいます'],
    ['住む', 'すむ', '住みます', '住み', 'すみます'], ['通う', 'かよう', '通います', '通い', 'かよいます'],
    ['勉強する', 'べんきょうする', '勉強します', '勉強し', 'べんきょうします'], ['着る', 'きる', '着ます', '着', 'きます'],
    ['起きる', 'おきる', '起きます', '起き', 'おきます'], ['寝る', 'ねる', '寝ます', '寝', 'ねます'],
    ['遊ぶ', 'あそぶ', '遊びます', '遊び', 'あそびます'], ['作る', 'つくる', '作ります', '作り', 'つくります'],
    ['歩く', 'あるく', '歩きます', '歩き', 'あるきます'], ['泳ぐ', 'およぐ', '泳ぎます', '泳ぎ', 'およぎます'],
    ['休む', 'やすむ', '休みます', '休み', 'やすみます'], ['会う', 'あう', '会います', '会い', 'あいます'],
    ['撮る', 'とる', '撮ります', '撮り', 'とります'], ['描く', 'かく', '描きます', '描き', 'かきます'],
    ['注文する', 'ちゅうもんする', '注文します', '注文し', 'ちゅうもんします'], ['持つ', 'もつ', '持ちます', '持ち', 'もちます'],
    ['座る', 'すわる', '座ります', '座り', 'すわります'], ['曲がる', 'まがる', '曲がります', '曲がり', 'まがります'],
    ['降りる', 'おりる', '降ります', '降り', 'おります'], ['開ける', 'あける', '開きます', '開け', 'あけます']
  ];

  var PLAIN_ADJ = ['いい', 'わるい', 'おおきい', 'ちいさい', 'あたらしい', 'たかい', 'やすい',
    'おいしい', 'たのしい', 'むずかしい', 'やさしい', 'いそがしい', 'おおい', 'ちかい', 'とおい',
    'ながい', 'みじかい', 'はやい', 'おそい', 'すき', 'きらい', 'じょうず', 'とくい', 'にがて'];
  var PLAIN_ADJ_KANJI = ['いい', '悪い', '大きい', '小さい', '新しい', '高い', '安い', 'おいしい', '楽しい',
    '難しい', '易しい', '優しい', '忙しい', '多い', '近い', '遠い', '長い', '短い', '早い', '速い', '遅い',
    '好き', '嫌い', '上手', '得意', '苦手'];

  function startsWithAny(s, forms) {
    return forms.some(function (f) { return s.indexOf(f) === 0; });
  }

  var RULES = [
    {
      id: 'desu_after_masen',
      // わかりませんです -> わかりません (also ませんでしたです)
      apply: function (t) {
        if (!/ません(でした)?です|ましたです/.test(t)) return null;
        return { text: t.replace(/(ませんでした|ません|ました)です/g, '$1'),
          why: 'わかりません is already a polite negative verb — don\'t add です after it.' };
      }
    },
    {
      id: 'wakaru_particle',
      // 日本語はわかりません -> 日本語がわかりません ; 日本語をわかります -> が
      apply: function (t) {
        var m = t.match(/(日本語|にほんご|英語|えいご|言葉|ことば|意味|いみ|漢字|かんじ)(は|を)(わかり|わかる|分かり|分かる)/);
        if (!m) return null;
        return { text: t.replace(m[0], m[1] + 'が' + m[3]),
          why: 'わかる commonly takes が for the thing understood: 日本語がわかります／わかりません。' };
      }
    },
    {
      id: 'hanaseru_particle',
      // 日本語が話せます -> 日本語を話せます
      apply: function (t) {
        var m = t.match(/(日本語|にほんご|英語|えいご)(が)(話せ|はなせ|話せる|はなせる)/);
        if (!m) return null;
        return { text: t.replace(m[0], m[1] + 'を' + m[3]),
          why: '話せます takes を for the language: 日本語を少し話せます。' };
      }
    },
    {
      id: 'wo_suki',
      // チェスを好きです -> チェスが好きです
      apply: function (t) {
        var m = t.match(/([^\s]を)((?:大)?好き|(?:大)?すき|嫌い|きらい|大好き|だいすき|苦手|にがて)/);
        if (!m) return null;
        return { text: t.replace(m[0], m[1].slice(0, -1) + 'が' + m[2]),
          why: 'The thing you like takes が: チェスが好きです。' };
      }
    },
    {
      id: 'wait_onegai',
      apply: function (t) {
        if (!/(待って|まって)(お願いします|おねがいします)/.test(t)) return null;
        return { text: t.replace(/(待って|まって)(お願いします|おねがいします)/, '$1ください'),
          why: 'じゃあ「ちょっと待ってください」が しぜんです。Use 待ってください, not 待ってお願いします.' };
      }
    },
    {
      id: 'english_de',
      apply: function (t) {
        var m = t.match(/(英語|えいご)(は|を)(お願いします|おねがいします|ください)/);
        if (!m) return null;
        return { text: t.replace(m[0], m[1] + 'で' + m[3]),
          why: 'で marks the language or method: 英語でお願いします。' };
      }
    },
    {
      id: 'watashi_wa_name_wa',
      apply: function (t) {
        if (!/(わたし|私)は(名前|なまえ)は/.test(t)) return null;
        return { text: t.replace(/(わたし|私)は(名前|なまえ)は/, '$2は'),
          why: 'One topic is enough: 名前は〇〇です (not 私は名前は…).' };
      }
    },
    {
      id: 'dict_plus_masu',
      apply: function (t) {
        for (var i = 0; i < VERBS.length; i++) {
          var v = VERBS[i];
          var forms = [v[0], v[1]];
          for (var f = 0; f < forms.length; f++) {
            var re = new RegExp('^(.*)' + forms[f] + '(ます|ました|ません|ませんでした)');
            var m = t.match(re);
            if (m && m[0] !== '') {
              var suf = m[2];
              var polite = f === 1 ? v[4] : v[2];
              return { text: m[1] + polite.replace(/ます$/, '') + suf,
                why: 'Use the ます stem with polite endings: ' + polite + ' (not ' + forms[f] + suf + ').' };
            }
          }
        }
        return null;
      }
    },
    {
      id: 'dict_tai',
      apply: function (t) {
        for (var i = 0; i < VERBS.length; i++) {
          var v = VERBS[i];
          var forms = [v[0], v[1]];
          for (var f = 0; f < forms.length; f++) {
            var re = new RegExp('^(.*)' + forms[f] + 'たい');
            var m = t.match(re);
            if (m && m[0] !== '') {
              var stem = f === 1 ? v[4].replace(/ます$/, '') : v[3];
              return { text: m[1] + stem + 'たい' + t.slice(m[0].length),
                why: 'For "want to", use the ます stem + たい: ' + stem + 'たいです。' };
            }
          }
        }
        return null;
      }
    },
    {
      id: 'casual_da',
      apply: function (t) {
        if (!/だ$/.test(t) || /んだ$/.test(t) || /です$/.test(t)) return null;
        return { text: t.replace(/だ$/, 'です'),
          why: 'In polite conversation, finish with です rather than だ.' };
      }
    },
    {
      id: 'casual_adj',
      apply: function (t) {
        if (/(です|ます|ください|ね|よ|か)$/.test(t)) return null;
        for (var i = 0; i < PLAIN_ADJ.length; i++) {
          if (t === PLAIN_ADJ[i] || t === PLAIN_ADJ_KANJI[i] || t.slice(-PLAIN_ADJ[i].length) === PLAIN_ADJ[i] ||
              t.slice(-PLAIN_ADJ_KANJI[i].length) === PLAIN_ADJ_KANJI[i]) {
            return { text: t + 'です',
              why: 'Finish a plain adjective with です in polite speech: ' + t + 'です。' };
          }
        }
        return null;
      }
    },
    {
      id: 'casual_verb',
      apply: function (t) {
        if (/(です|ます|ません|ました|ください|ね|よ|か|の|だ)$/.test(t)) return null;
        for (var i = 0; i < VERBS.length; i++) {
          var v = VERBS[i];
          var forms = [v[0], v[1]];
          for (var f = 0; f < forms.length; f++) {
            var form = forms[f];
            if (form.length > 1 && t.length >= form.length && t.slice(-form.length) === form) {
              var p2 = f === 1 ? v[4] : v[2];
              return { text: t.slice(0, t.length - form.length) + p2,
                why: 'Use the polite ます form by default: ' + p2 + '。' };
            }
          }
        }
        return null;
      }
    }
  ];

  function applyRules(text) {
    var cur = stripEnd(text);
    var whys = [];
    var ids = [];
    for (var i = 0; i < RULES.length && whys.length < 2; i++) {
      var out = RULES[i].apply(cur);
      if (out && out.text !== cur) {
        cur = out.text;
        ids.push(RULES[i].id);
        whys.push(out.why);
      }
    }
    return { text: cur, whys: whys, ids: ids };
  }

  /* ------------------------------------------------------------------ *
   * Topics and follow-ups
   * ------------------------------------------------------------------ */

  var TOPICS = [
    { tag: 'chess', re: /チェス|ちぇす/, activity: true, like: true, next: ['061', '064'], ask: ['078'] },
    { tag: 'anime', re: /アニメ|あにめ/, like: true, next: ['068', '067', '066'], ask: ['068', '066'] },
    { tag: 'game', re: /ゲーム|げーむ/, activity: true, like: true, next: ['064', '065', '063'], ask: ['063'] },
    { tag: 'music', re: /音楽|おんがく|歌|うた/, like: true, next: ['072', '073', '071'], ask: ['072'] },
    { tag: 'sport', re: /スポーツ|すぽーつ|サッカー|テニス|バスケ|水泳|野球|運動/, activity: true, like: true, next: ['077', '076'], ask: ['077'] },
    { tag: 'book', re: /読書|どくしょ|小説|本を|ほんを|漫画|マンガ/, like: true, next: ['075', '074'], ask: ['075'] },
    { tag: 'movie', re: /映画|えいが/, like: true, next: ['070', '069'], ask: ['069'] },
    { tag: 'cook', re: /料理|りょうり/, activity: true, like: true, next: ['113', '112', '084'], ask: ['112'] },
    { tag: 'ramen', re: /ラーメン|らーめん/, like: true, next: ['107', '105'], ask: ['106'] },
    { tag: 'sushi', re: /すし|寿司|スシ/, like: true, next: ['106', '105'], ask: ['106'] },
    { tag: 'food', re: /食べ物|たべもの|ご飯|ごはん|パン|カレー|おいしい|おいしかった/, like: true, next: ['101', '110', '111'], ask: ['101'] },
    { tag: 'drink', re: /飲み物|のみもの|お茶|おちゃ|コーヒー|コーラ|ジュース|水を/, like: true, next: ['102', '115'], ask: ['102', '115'] },
    { tag: 'school', re: /学校|がっこう|高校|こうこう|授業|じゅぎょう|生徒|学生/, next: ['043', '049', '050'], ask: ['048', '044'] },
    { tag: 'family', re: /家族|かぞく|母|父|はは|ちち|おかあさん|おとうさん|兄弟|きょうだい|姉|妹|兄|弟|祖母|祖父/, next: ['021', '023', '036'], ask: ['023'] },
    { tag: 'nz', re: /ニュージーランド|にゅーじーらんど|オークランド|ウェリントン|クライストチャーチ/, next: ['006', '005'], ask: ['014'] },
    { tag: 'japan', re: /日本|にほん|にっぽん|東京|とうきょう|京都|きょうと|大阪/, next: ['014', '161'], ask: ['161'] },
    { tag: 'cat', re: /猫|ねこ|ネコ/, like: true, next: ['033', '034', '035'], ask: ['033', '034'] },
    { tag: 'dog', re: /犬|いぬ|イヌ/, like: true, next: ['033', '034', '035'], ask: ['033'] },
    { tag: 'pet', re: /ペット|ぺっと/, like: true, next: ['033', '034', '035'], ask: ['033'] },
    { tag: 'study', re: /日本語|にほんご|勉強|べんきょう|単語|たんご/, next: ['011', '013', '090'], ask: ['012'] },
    { tag: 'travel', re: /駅|えき|電車|でんしゃ|バス|コンビニ|旅行|りょこう|切符|きっぷ/, next: ['168', '170', '172'], ask: ['161'] },
    { tag: 'friend', re: /友達|ともだち|親友/, next: ['143', '144', '145'], ask: ['141'] }
  ];

  var PROBES = {
    why: { key: 'why', jap: 'どうしてですか。', reading: 'どうしてですか。', english: 'Why?' },
    whenfrom: { key: 'whenfrom', jap: 'いつからですか。', reading: 'いつからですか。', english: 'Since when?' },
    more: { key: 'more', jap: 'もっと おしえてください。', reading: 'もっと おしえてください。', english: 'Tell me more.' },
    howoften: { key: 'howoften', jap: 'よく しますか。', reading: 'よく しますか。', english: 'Do you do it often?' },
    withwho: { key: 'withwho', jap: 'だれと しますか。', reading: 'だれと しますか。', english: 'Who do you do it with?' },
    where: { key: 'where', jap: 'どこで しますか。', reading: 'どこで しますか。', english: 'Where do you do it?' }
  };

  function topicsOf(folded) {
    var out = [];
    for (var i = 0; i < TOPICS.length; i++) {
      if (TOPICS[i].re.test(folded)) out.push(TOPICS[i]);
    }
    return out;
  }

  /* ------------------------------------------------------------------ *
   * Answer analysis
   * ------------------------------------------------------------------ */

  var NO_RE = /いいえ|いや|ううん|いえ、|ぜんぜん|全然|あまり|べつに|別に|^いや/;
  var NEG_RE = /ません|ない|じゃない|ではない|きらい|嫌い|にがて|苦手|へた|下手|こわい|怖い/;
  var POS_RE = /すき|好き|だいすき|大好き|できます|できる|あります|います|たべます|飲みます|のみます|見ます|みます|行きます|いきます|来ます|きます|します|話します|はなします|勉強します|べんきょうします|起きます|おきます|寝ます|ねます|帰ります|かえります|買います|かいます|読みます|よみます|おいしい|おいしいです|たのしい|楽しい|むずかしい|難しい|やさしい|優しい|いいです|おおきい|大きい|ちいさい|小さい|じょうず|上手|とくい|得意|いそがしい|忙しい|おおい|多い|ちかい|近い/;

  function analyze(q, raw) {
    var text = String(raw == null ? '' : raw).trim();
    var cls = q._cls || (q._cls = classify(q));
    var res = {
      text: text, kind: 'japanese', corrections: [], tips: [], notes: [], topics: [],
      quality: 3, polarity: null, tooShort: false, hasJapanese: false, ruleIds: [], cls: cls
    };
    if (!text) { res.kind = 'empty'; res.quality = 0; return res; }

    res.hasJapanese = hasJapanese(text);
    var folded = fold(text);
    res.topics = topicsOf(folded);

    if (!res.hasJapanese) {
      if (/^[\d\s０-９]+$/.test(text)) {
        res.kind = 'number';
        res.quality = 1;
      } else {
        res.kind = 'english';
        res.quality = 0;
      }
      return res;
    }

    // 1. grammar corrections (max 2)
    var fixed = applyRules(text);
    if (fixed.whys.length) {
      res.corrections.push({
        said: text,
        natural: fixed.text + (/[。！？!?]$/.test(fixed.text) ? '' : '。'),
        why: fixed.whys.join(' ')
      });
      res.ruleIds = fixed.ids;
    }
    var corrected = fixed.whys.length > 0;
    res.tooShort = stripEnd(text).length < 3;

    // 2. type-specific checks
    if (cls.type === 'intro') {
      res.intro = checkIntro(text);
      res.quality = res.intro.score >= 4 ? 3 : (res.intro.score >= 2 ? 2 : 1);
      if (corrected) res.quality = Math.min(res.quality, 2);
      return res;
    }

    if (cls.type === 'wh') {
      var tt = res.topics;
      if (cls.wh === 'choice') {
        var chosen = cls.options.filter(function (o) {
          return folded.indexOf(o.reading) >= 0 || folded.indexOf(fold(o.jap)) >= 0;
        });
        if (!chosen.length && !corrected) {
          res.tips.push('Pick one of the two: ' + cls.options.map(function (o) { return o.jap; }).join(' / ') + ' が好きです。');
          res.quality = Math.min(res.quality, 2);
        }
      }
      var bareYesNo = /^(はい|ええ|うん|いいえ|いや|ううん)(そうです|そう|すきです|すき|だいすきです|きらいです|きらい|あります|います|できます|します|たべます|のみます|いきます|きます|みます|はなします|べんきょうします|すんでいます)?$/.test(folded);
      if ((res.tooShort || bareYesNo) && !corrected && cls.wh !== 'choice') {
        res.notes.push('That is a yes/no answer, but this question asks for information (' + q.english + '). Try a full sentence.');
        res.tips.push('For example: ' + modelAnswer(q).jap);
        res.quality = 1;
        res.mismatch = true;
      } else {
        if (EXPECT[cls.wh] && !EXPECT[cls.wh].test(folded) && !corrected && !res.mismatch) {
          var tip = EXPECT_TIP[cls.wh];
          res.tips.push(tip || 'Try answering with a full sentence, e.g. add です or ます.');
          res.quality = Math.min(res.quality, 2);
        }
        if (res.tooShort) {
          res.tips.push('A little short — add です or a verb to make a full sentence.');
          res.quality = 1;
        }
      }
      if (corrected) res.quality = Math.min(res.quality, 2);
      return res;
    }

    if (cls.type === 'yesno' || cls.type === 'invite' || cls.type === 'permission') {
      var pol = null;
      if (/はい|ええ|うん|そう|もちろん|いいです|おねがいします|お願いします|ぜひ|だいじょうぶ|大丈夫/.test(folded) && !/そうじゃ|そうでは/.test(folded)) pol = true;
      if (NO_RE.test(folded)) pol = false;
      if (pol === null) {
        if (NEG_RE.test(folded)) pol = false;
        else if (POS_RE.test(folded)) pol = true;
      }
      res.polarity = pol;
      if (/^(はい|いいえ|ええ|うん|いや)$/.test(folded)) {
        res.tips.push('Good. Now add one small detail: はい、［＿＿］です。 or いいえ、［＿＿］ません。');
        res.quality = 2;
      } else if (pol === null && !corrected) {
        res.notes.push('Start with はい or いいえ, then add one detail — that makes your answer easy to follow.');
        res.quality = 1;
      }
      if (corrected) res.quality = Math.min(res.quality, 2);
      return res;
    }

    // request type ("could you …?") — a friendly はい / いいですよ / doing the action is fine
    res.polarity = /はい|いいです|おねがいします|お願いします|どうぞ|もちろん/.test(folded) ? true :
      (NO_RE.test(folded) ? false : null);
    if (corrected) res.quality = Math.min(res.quality, 2);
    return res;
  }

  function checkIntro(text) {
    var f = fold(text);
    var items = [
      { key: 'greeting', label: 'Greeting', hint: 'はじめまして。', re: /はじめまして|こんにちは/, weight: 1 },
      { key: 'name', label: 'Name', hint: '［なまえ］です。', re: /です|といいます|もうします|よんでください/, weight: 2 },
      { key: 'age', label: 'Age', hint: '［とし］歳です。', re: /\d+さい|\d+才|\d+歳|[０-９]+さい/, weight: 1 },
      { key: 'country', label: 'From New Zealand', hint: 'ニュージーランドから来ました。', re: /にゅーじーらんど|ニュージーランド|からきました|から来ました|しゅっしん|出身/, weight: 2 },
      { key: 'school', label: 'School', hint: '［がっこう］に通っています。', re: /がっこう|学校|こうこう|高校|だいがく|大学|に通って|にかよって|通っています/, weight: 1 },
      { key: 'hobbies', label: 'Hobbies', hint: '趣味は［しゅみ］です。', re: /しゅみ|趣味|すき|好き/, weight: 2 },
      { key: 'family', label: 'Family', hint: '家族は［にん］人です。', re: /かぞく|家族|あに|兄|あね|姉|おとうと|弟|いもうと|妹|はは|母|ちち|父|りょうしん|両親/, weight: 1 },
      { key: 'study', label: 'Studying Japanese', hint: '日本語を勉強しています。', re: /にほんご|日本語|べんきょう|勉強/, weight: 1 },
      { key: 'closing', label: 'Closing', hint: 'よろしくお願いします。', re: /よろしく/, weight: 1 }
    ];
    var found = [], missing = [], score = 0;
    items.forEach(function (it) {
      if (it.re.test(f) || it.re.test(text)) { found.push(it); score += it.weight; }
      else missing.push(it);
    });
    return { found: found, missing: missing, score: score };
  }

  /* ------------------------------------------------------------------ *
   * Model answers and help ladder
   * ------------------------------------------------------------------ */

  function modelAnswer(q) {
    var cls = classify(q);
    var j = cls.j;
    if (cls.type === 'intro') {
      return { jap: 'はじめまして。［なまえ］です。［とし］歳です。ニュージーランドから来ました。趣味は［しゅみ］です。日本語を勉強しています。よろしくお願いします。' };
    }
    if (cls.type === 'invite') return { jap: 'はい、いいですよ。［ばしょ］に行きましょう。' };
    if (cls.type === 'yesno') {
      if (/高校生|高校/.test(q.jap)) return { jap: 'はい、高校生です。高校に通っています。' };
      if (/学生|がくせい/.test(q.jap)) return { jap: 'はい、学生です。' };
      var mv = q.jap.match(/(着ます|食べます|飲みます|見ます|聞きます|行きます|来ます|勉強します|話します|買います|読みます|起きます|寝ます|帰ります|あります|います|できます|します|使います|住んでいます|通っています)か/);
      if (mv) return { jap: 'はい、' + mv[1] + '。' };
      if (/すき|好き/.test(q.jap)) return { jap: 'はい、好きです。／いいえ、あまり好きじゃないです。' };
      if (/きらい|嫌い/.test(q.jap)) return { jap: 'いいえ、好きです。' };
      if (/いそがしい|忙しい/.test(q.jap)) return { jap: 'はい、ちょっと忙しいです。' };
      if (/じょうず|得意|とくい/.test(q.jap)) return { jap: 'はい、少しできます。' };
    }
    if (cls.type === 'permission') return { jap: 'はい、いいですよ。どうぞ。' };
    if (cls.type === 'request') return { jap: 'はい、いいですよ。ちょっと待ってください。' };
    switch (cls.wh) {
      case 'name':
        if (/なまえ|名前/.test(j)) return { jap: '［なまえ］です。' };
        if (/よべば/.test(j)) return { jap: '［なまえ］と よんでください。' };
        return { jap: '［なまえ］です。' };
      case 'age': return { jap: '［とし］歳です。' };
      case 'origin': return { jap: 'ニュージーランドから来ました。' };
      case 'place':
        if (/すんで|住んで/.test(j)) return { jap: '［まち］に住んでいます。' };
        if (/いきたい|行きたい/.test(j)) return { jap: '［ばしょ］に行きたいです。' };
        if (/いきます|行きます|いく|行く/.test(j)) return { jap: '［ばしょ］に行きます。' };
        return { jap: '［ばしょ］です。' };
      case 'time': return { jap: '［じかん］です。' };
      case 'clock': return { jap: '［すうじ］時です。' };
      case 'weekday': return { jap: '［ようび］曜日です。' };
      case 'month': return { jap: '［すうじ］月です。' };
      case 'price': return { jap: '［すうじ］円です。' };
      case 'count': return { jap: '［すうじ］人です。' };
      case 'duration': return { jap: '［すうじ］分くらいです。' };
      case 'language': return { jap: '英語と 少し 日本語を話します。' };
      case 'choice':
        return { jap: cls.options[0].jap + (/むずかしい|難しい/.test(j) ? 'が難しいです。' : 'が好きです。') };
      case 'which': return { jap: '［〇〇］が好きです。' };
      case 'kind': return { jap: '［〇〇］が好きです。' };
      case 'why': return { jap: '日本のアニメが好きですから。' };
      case 'howthink': return { jap: 'いいと思います。' };
      case 'how': return { jap: '［ばしょ］まで 電車で行きます。' };
      default:
        if (/すき|好き/.test(j)) return { jap: '［〇〇］が好きです。' };
        if (/きらい|嫌い/.test(j)) return { jap: 'いいえ、［〇〇］は あまり 好きじゃないです。' };
        if (/たべます|食べます/.test(j)) return { jap: '［〇〇］を食べます。' };
        if (/のみます|飲みます/.test(j)) return { jap: '［〇〇］を飲みます。' };
        if (/します/.test(j)) return { jap: '［〇〇］をします。' };
        if (/いきます|行きます/.test(j)) return { jap: '［ばしょ］に行きます。' };
        if (/あります/.test(j)) return { jap: 'はい、［〇〇］があります。' };
        if (/います/.test(j)) return { jap: 'はい、［〇〇］がいます。' };
        return { jap: 'はい、［〇〇］です。' };
    }
  }

  /* ------------------------------------------------------------------ *
   * Persona ("ask me a question") — the tutor as a Japanese person
   * ------------------------------------------------------------------ */

  var PERSONA = {
    '001': 'さくらです。', '002': 'さくらと よんでください。', '003': '25歳です。',
    '004': '日本から来ました。', '005': '東京に住んでいます。', '006': '東京の 近くに住んでいます。',
    '007': '東京です。', '008': '日本語と 少し 英語を話します。', '009': 'はい、少し話せます。',
    '010': 'いいえ、日本語の先生です。', '012': 'はい、大好きです。', '014': 'はい、住んでいます。',
    '015': 'いいえ、日本で生まれました。', '016': '5月5日です。', '017': '5月です。',
    '018': 'いいえ、先生です。', '019': 'いいえ。', '020': 'はじめまして。さくらです。日本から来ました。日本語の先生です。よろしくお願いします。',
    '021': '3人です。', '022': '父と母と妹です。', '023': 'はい、妹がいます。',
    '024': 'いいえ、いません。', '025': 'いいえ、いません。', '026': 'いいえ、いません。',
    '027': 'はい、妹がいます。', '028': 'はい、東京に住んでいます。', '029': '父は会社員です。',
    '030': '母は先生です。', '031': 'いいえ、一人で住んでいます。', '032': 'はい、猫がいます。',
    '033': 'モモです。', '034': '2歳です。', '035': '魚が好きです。',
    '036': '家族と一緒に ご飯を食べます。', '037': 'はい、よく話します。', '038': '父は スポーツが好きです。',
    '044': '9時です。', '045': '3時です。', '046': '電車で行きます。',
    '047': '30分くらいです。', '048': 'はい、好きです。', '049': '日本語です。',
    '050': '数学は 少し 難しいです。', '053': 'はい、あります。', '056': '学校で食べます。',
    '060': 'はい、とても 優しいです。', '061': '趣味は 料理と 読書と 旅行です。',
    '062': '本を読みます。', '063': 'はい、少しします。', '064': 'パズルゲームが好きです。',
    '066': 'はい、よく見ます。', '067': '日本のアニメが好きです。', '068': 'ジブリの アニメが好きです。',
    '069': 'はい、見ます。', '070': '日本の 映画が好きです。', '071': 'はい、聞きます。',
    '072': '日本の 音楽が好きです。', '074': 'はい、読みます。', '075': '小説が好きです。',
    '076': 'はい、します。', '077': 'テニスが好きです。', '078': 'いいえ、しません。',
    '079': 'はい、大好きです。', '080': 'いいえ、あまり。', '083': 'はい、食べます。',
    '084': 'パンを食べます。', '087': '本を読みます。', '088': 'はい、毎日勉強します。',
    '090': '夜 勉強します。', '091': '家で勉強します。', '100': '7時です。',
    '101': 'すしが好きです。', '102': 'お茶が好きです。', '103': 'はい、辛い食べ物は 苦手です。',
    '104': 'いいえ、苦手です。', '105': 'はい、大好きです。', '106': 'はい、好きです。',
    '107': 'はい、好きです。', '108': 'すしを食べたいです。', '109': 'お茶を飲みたいです。',
    '110': 'パンを食べます。', '111': 'カレーを食べます。', '112': 'はい、よく料理をします。',
    '113': 'はい、得意です。', '114': 'はい、よく飲みます。', '115': 'お茶が好きです。',
    '121': '料理が好きです。', '122': '料理が一番好きです。', '123': '辛い食べ物が きらいです。',
    '124': '猫が好きです。', '125': '夏が好きです。', '126': '朝が好きです。',
    '127': '小さい町が好きです。', '128': '日本語が難しいです。', '131': '京都に行きたいです。',
    '132': '京都に行きたいです。', '141': 'はい、たくさんいます。', '143': '一緒に ご飯を食べます。',
    '144': 'レストランに行きます。', '154': 'はい、あります。', '161': '京都に行きたいです。',
    '162': 'はい、行きたいです。', '180': '京都が おすすめです。', '184': 'はい、少し話せます。',
    '185': 'はい、わかります。', '191': 'すみません、もう一度 お願いします。'
  };

  var ASK_DEFAULT = ['001', '003', '004', '061', '101', '032', '131', '012', '078', '105', '180', '161', '066', '102', '125', '049', '044'];

  function personaAnswer(q) {
    if (PERSONA[q.id]) return { jap: PERSONA[q.id], reading: null, id: q.id };
    return null;
  }

  function askBackSuggestions(topics, cat, excludeIds) {
    var out = [];
    var seen = {};
    (topics || []).forEach(function (t) {
      (t.ask || []).forEach(function (id) {
        if (!seen[id] && excludeIds.indexOf(id) < 0 && out.length < 2) { seen[id] = 1; out.push(id); }
      });
    });
    // one question related to the category, then defaults
    D.questions.forEach(function (q) {
      if (out.length >= 3) return;
      if (q.cat === cat && PERSONA[q.id] && !seen[q.id] && excludeIds.indexOf(q.id) < 0) { seen[q.id] = 1; out.push(q.id); }
    });
    var i = 0;
    while (out.length < 3 && i < ASK_DEFAULT.length) {
      var id = ASK_DEFAULT[i++];
      if (!seen[id] && excludeIds.indexOf(id) < 0) { seen[id] = 1; out.push(id); }
    }
    return out.map(function (id) { return QBYID[id]; });
  }

  function bigrams(s) {
    var out = [];
    for (var i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2));
    return out;
  }

  function dice(a, b) {
    if (!a.length || !b.length) return 0;
    var pool = b.slice(), hit = 0;
    for (var i = 0; i < a.length; i++) {
      var k = pool.indexOf(a[i]);
      if (k >= 0) { hit++; pool.splice(k, 1); }
    }
    return (2 * hit) / (a.length + b.length);
  }

  // Match something the learner typed back (Japanese or English) to a bank question.
  function matchQuestion(text) {
    var u = fold(text);
    if (!u || u.length < 2) return null;
    var uWords = String(text).toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
    var best = null, bestScore = 0;
    D.questions.forEach(function (q) {
      var r = fold(q.reading);
      var score = 0;
      if (u.length >= 4 && (r.indexOf(u) >= 0 || u.indexOf(r) >= 0)) score = 0.98;
      else score = Math.max(dice(bigrams(u), bigrams(r)), dice(bigrams(u), bigrams(fold(q.jap))));
      if (uWords.length >= 2) {
        var en = q.english.toLowerCase();
        var hits = uWords.filter(function (w) { return w.length > 2 && en.indexOf(w) >= 0; }).length;
        var enScore = hits / Math.max(uWords.length, 1);
        if (enScore > score) score = enScore * 0.9;
      }
      if (score > bestScore) { bestScore = score; best = q; }
    });
    return bestScore >= 0.52 ? best : null;
  }

  /* ------------------------------------------------------------------ *
   * Follow-up selection
   * ------------------------------------------------------------------ */

  function pickFollowup(q, analysis, opts) {
    opts = opts || {};
    var asked = opts.asked || {};
    var recent = opts.recent || {};
    var allowed = opts.allowed || function () { return true; };
    var usedProbes = opts.usedProbes || {};
    var topics = analysis.topics || [];

    function ok(qq) {
      return qq.id !== q.id && !asked[qq.id] && !recent[qq.id] && allowed(qq);
    }

    // 1. topic-linked bank questions
    for (var i = 0; i < topics.length; i++) {
      var t = topics[i];
      var cands = t.next.map(function (id) { return QBYID[id]; }).filter(ok);
      if (cands.length) {
        var a1 = cands.filter(function (c) { return c.level === 'A1'; });
        var pick = (a1.length ? a1 : cands);
        return { q: pick[Math.floor((opts.rng ? opts.rng() : Math.random()) * pick.length)] };
      }
    }

    // 2. a controlled probe attached to the topic the learner just mentioned
    if (topics.length) {
      var t0 = topics[0];
      var keys = [];
      if (t0.activity) keys = ['howoften', 'withwho', 'where', 'why', 'whenfrom'];
      else if (t0.like) keys = ['why', 'whenfrom', 'more'];
      else keys = ['more', 'why'];
      var order = keys.filter(function (k) { return !usedProbes[k]; });
      if (order.length) return { probe: PROBES[order[0]] };
    }

    // 3. another question from the same category
    var same = D.questions.filter(function (qq) { return qq.cat === q.cat && ok(qq); });
    if (same.length) {
      var a1s = same.filter(function (c) { return c.level === 'A1'; });
      var pool = a1s.length ? a1s : same;
      return { q: pool[Math.floor((opts.rng ? opts.rng() : Math.random()) * pool.length)] };
    }
    return null;
  }

  global.JTE = {
    fold: fold, toHira: toHira, stripEnd: stripEnd, hasJapanese: hasJapanese, countJapanese: countJapanese,
    classify: classify, analyze: analyze, applyRules: applyRules, checkIntro: checkIntro,
    modelAnswer: modelAnswer, personaAnswer: personaAnswer, askBackSuggestions: askBackSuggestions,
    matchQuestion: matchQuestion, pickFollowup: pickFollowup, topicsOf: topicsOf,
    QBYID: QBYID, PERSONA: PERSONA, PROBES: PROBES, TOPICS: TOPICS, VERBS: VERBS
  };
})(typeof window !== 'undefined' ? window : globalThis);
