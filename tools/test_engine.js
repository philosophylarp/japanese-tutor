// Node test harness for the offline tutor engine. Run: node tools/test_engine.js
globalThis.window = globalThis;
require('../data.js');
require('../engine.js');
const E = globalThis.JTE, D = globalThis.JT_DATA;
const Q = E.QBYID;
let pass = 0, fail = 0;
function eq(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++; else { fail++; console.log('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want)); }
}
function check(name, cond, extra) { if (cond) pass++; else { fail++; console.log('FAIL', name, extra || ''); } }
function ok(name, cond, extra) { if (cond) pass++; else { fail++; console.log('FAIL', name, extra || ''); } }

// classification spot checks
const C = id => E.classify(Q[id]);
eq('001', [C('001').type, C('001').wh], ['wh', 'name']);
eq('003', [C('003').type, C('003').wh], ['wh', 'age']);
eq('004', [C('004').type, C('004').wh], ['wh', 'origin']);
eq('006', [C('006').type, C('006').wh], ['wh', 'place']);
eq('011', [C('011').type, C('011').wh], ['wh', 'duration']);
eq('016', [C('016').type, C('016').wh], ['wh', 'time']);
eq('021', [C('021').type, C('021').wh], ['wh', 'count']);
eq('044', [C('044').type, C('044').wh], ['wh', 'clock']);
eq('092', [C('092').type, C('092').wh], ['wh', 'weekday']);
eq('120', [C('120').type, C('120').wh], ['wh', 'price']);
eq('061', [C('061').type, C('061').wh], ['wh', 'what']);
eq('064', [C('064').type, C('064').wh], ['wh', 'kind']);
eq('065', [C('065').type, C('065').wh], ['wh', 'which']);
eq('115', [C('115').type, C('115').wh, C('115').options], ['wh', 'choice', [{jap:'こーひー',reading:'こーひー'},{jap:'お茶',reading:'おちゃ'}]]);
eq('124', [C('124').type, C('124').wh, C('124').options], ['wh', 'choice', [{jap:'犬',reading:'いぬ'},{jap:'猫',reading:'ねこ'}]]);
eq('152', C('152').type, 'invite');
eq('179', C('179').type, 'permission');
eq('020', C('020').type, 'request');
eq('185', C('185').type, 'yesno');
eq('048', C('048').type, 'yesno');
eq('200', [C('200').type, C('200').wh], ['wh', 'how']);
check('all 200 classify without throwing', D.questions.every(q => E.classify(q).type));

// grammar rules
const R = t => E.applyRules(t);
eq('desu after masen', R('日本語はわかりませんです').text, '日本語がわかりません');
check('desu after masen why', R('日本語はわかりませんです').whys.length === 2, R('日本語はわかりませんです').whys);
eq('wa -> ga wakaru', R('日本語はわかりません').text, '日本語がわかりません');
eq('wo -> ga wakaru', R('日本語をわかります').text, '日本語がわかります');
eq('wo suki -> ga', R('チェスを好きです').text, 'チェスが好きです');
eq('hanaseru', R('日本語が話せます').text, '日本語を話せます');
eq('wait', R('ちょっと待ってお願いします').text, 'ちょっと待ってください');
eq('english de', R('英語はお願いします').text, '英語でお願いします');
eq('dict+masu', R('毎日学校に行くます').text, '毎日学校に行きます');
eq('dict+tai', R('日本に行くたいです').text, '日本に行きたいです');
eq('casual verb', R('毎日勉強する').text, '毎日勉強します');
eq('casual kana verb', R('まいにちべんきょうする').text, 'まいにちべんきょうします');
eq('casual da', R('学生だ').text, '学生です');
eq('casual adj', R('チェスが好き').text, 'チェスが好きです');
eq('watashi wa namae wa', R('私は名前はケンです').text, '名前はケンです');
eq('clean sentence untouched', R('ニュージーランドから来ました').whys.length, 0);

// analysis
let a = E.analyze(Q['004'], 'ニュージーランドから来ました。');
eq('good answer quality', [a.kind, a.quality, a.corrections.length], ['japanese', 3, 0]);
check('nz topic', a.topics.some(t => t.tag === 'nz'), a.topics.map(t => t.tag));

a = E.analyze(Q['003'], 'はい');
eq('mismatch', [a.quality, !!a.mismatch], [1, true]);

a = E.analyze(Q['012'], 'はい、好きです');
eq('yesno good', [a.quality, a.polarity], [3, true]);

a = E.analyze(Q['012'], 'いいえ、好きじゃないです');
eq('yesno no', a.polarity, false);

a = E.analyze(Q['061'], 'チェスが好きです');
eq('hobby', [a.quality, a.topics[0].tag], [3, 'chess']);

a = E.analyze(Q['061'], 'I like chess');
eq('english answer', [a.kind, a.quality], ['english', 0]);

a = E.analyze(Q['003'], '16');
eq('number answer', a.kind, 'number');

a = E.analyze(Q['003'], '16歳です');
eq('age good', [a.quality, a.corrections.length], [3, 0]);

a = E.analyze(Q['003'], '16歳');
eq('age with desu', a.quality, 3);

a = E.analyze(Q['004'], '日本から来ました');
eq('origin no から? has からきました', a.quality, 3);

a = E.analyze(Q['115'], 'コーヒーが好きです');
eq('choice ok', a.quality, 3);

a = E.analyze(Q['012'], '日本語はわかりませんです');
eq('corrected answer', [a.corrections.length, a.quality], [1, 2]);
console.log('  sample correction:', a.corrections[0]);

a = E.analyze(Q['061'], 'あ');
check('too short flagged', a.quality <= 2);

// intro
const intro = E.analyze({ id: 'INTRO', jap: 'かんたんに じこしょうかいを してください。', english: 'Introduce yourself.' },
  'はじめまして。ケンです。16歳です。ニュージーランドから来ました。高校に通っています。家族は3人です。趣味はチェスが好きです。日本語を勉強しています。よろしくお願いします。');
check('intro full', intro.intro && intro.intro.missing.length === 0, intro.intro && intro.intro.missing.map(x => x.key));
eq('intro quality', intro.quality, 3);

// model answers never throw
check('model answers exist', D.questions.every(q => { const m = E.modelAnswer(q); return m && m.jap; }));

// followups
const f1 = E.pickFollowup(Q['061'], a, { asked: {}, recent: {}, allowed: () => true, usedProbes: {}, rng: () => 0 });
check('followup from chess topic or probe', !!f1, f1);
console.log('  followup after 好きです:', f1);

const a2 = E.analyze(Q['061'], 'アニメが好きです');
const f2 = E.pickFollowup(Q['061'], a2, { asked: { '066': 1, '067': 1, '068': 1 }, recent: {}, allowed: () => true, usedProbes: {}, rng: () => 0 });
check('probe fallback', !!f2 && !!f2.probe, f2);

// persona + ask back
check('persona for all suggestions', E.askBackSuggestions(E.TOPICS, 'hobbies_entertainment', []).every(q => E.personaAnswer(q)), '');
check('suggestions length 3', E.askBackSuggestions([], 'first_meetings', []).length === 3);

// match question
const m1 = E.matchQuestion('趣味は何ですか');
eq('match jp q', m1 && m1.id, '061');
const m2 = E.matchQuestion('しゅみはなんですか');
eq('match kana q', m2 && m2.id, '061');
const m3 = E.matchQuestion('What are your hobbies?');
eq('match en q', m3 && m3.id, '061');
const m4 = E.matchQuestion('qqqq zzzz');
eq('no match', m4, null);
console.log('  match(好きな食べ物は？):', (E.matchQuestion('好きな食べ物は？') || {}).id);
console.log('  match(日本語をどのくらい勉強していますか):', (E.matchQuestion('日本語をどのくらい勉強していますか') || {}).id);

// extra regression checks
a = E.analyze(Q['068'], 'はい、すきです。');
eq('bare yes/no to wh', [a.quality, !!a.mismatch, a.tips.length > 0], [1, true, true]);
a = E.analyze(Q['068'], 'ジブリが好きです。');
eq('real wh answer', [a.quality, !!a.mismatch], [3, false]);
a = E.analyze(Q['124'], '犬が好きです。');
eq('choice with kanji', a.quality, 3);
a = E.analyze(Q['004'], 'I am from New Zealand');
eq('english detected', [a.kind, a.quality], ['english', 0]);
a = E.analyze(Q['010'], 'はい、日本語を勉強するます');
eq('dict+masu fixed once', [a.corrections.length, a.corrections[0].natural], [1, 'はい、日本語を勉強します。']);
check('persona answers >= 100', Object.keys(E.PERSONA).length >= 100, Object.keys(E.PERSONA).length);
check('all persona ids exist in bank', Object.keys(E.PERSONA).every(id => !!E.QBYID[id]));
check('followup candidate ids exist', E.TOPICS.every(t => t.next.every(id => !!E.QBYID[id]) && (t.ask || []).every(id => !!E.QBYID[id])), 'bad topic id');
check('ask suggestions all answerable', E.askBackSuggestions(E.TOPICS, 'travel_places_directions', []).every(q => !!E.personaAnswer(q)));
var aa = E.analyze({ id: 'INTRO', jap: 'かんたんに じこしょうかいを してください。', english: 'Introduce yourself.' }, 'ケンです。');
check('short intro missing items', aa.intro.missing.length >= 5 && aa.quality <= 2, aa.intro);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
