"""Prepare offline listening word explanations. Requires fugashi and unidic-lite."""
import json
import re
import sys
from pathlib import Path
from fugashi import Tagger

ROOT = Path(__file__).resolve().parents[1]
data = json.loads((ROOT / "data.js").read_text(encoding="utf-8").split("window.JT_DATA = ", 1)[1].strip().rstrip(";"))
tagger = Tagger()
# Dictionary forms, including common spellings used by the practice pack.
entries = """
何|what
何処|where
何方|which / where
為る|do
居る|be / exist (animate)
有る|exist / have
好き|like / fond of
日本|Japan
今|now
此れ|this
此処|here
其れ|that
此の|this (before a noun)
何の|what kind of
どう|how
どんな|what kind of
学校|school
友達|friend
良い|good
勉強|study
家族|family
今日|today
食べる|eat
住む|live / reside
話す|speak
良く|often / well
時|time / hour
来る|come
食べ物|food
言う|say
名前|name
英語|English language
日|day
貰う|receive
ペット|pet
授業|class / lesson
ゲーム|game
アニメ|anime
見る|see / watch
料理|cooking / dish
駅|station
歳|years old
一緒|together
写真|photograph
毎日|every day
映画|movie
買う|buy
会う|meet
簡単|easy / simple
週末|weekend
近く|nearby
遣る|do
教科|school subject
宿題|homework
昼御飯|lunch
先生|teacher
休み|rest / day off
音楽|music
本|book
読む|read
スポーツ|sports
起きる|get up / wake up
朝御飯|breakfast
朝|morning
忙しい|busy
夜|night
明日|tomorrow
昨日|yesterday
終わる|finish
掛かる|take (time) / cost
苦手|not good at
多い|many
制服|uniform
着る|wear
クラブ|club
部|club / section
活動|activity
優しい|kind / gentle
趣味|hobby
聞く|listen / ask
歌手|singer
チェス|chess
絵|picture
描く|draw
毎朝|every morning
何時|what time
毎晩|every evening
寝る|sleep / go to bed
何曜|what day of the week
天気|weather
屋|shop
家|home / house
飲み物|drink
辛い|spicy
寿司|sushi
ラーメン|ramen
晩御飯|dinner
得意|good at
水|water
コーヒー|coffee
茶|tea
レストラン|restaurant
一番|most / number one
犬|dog
猫|cat
夏|summer
冬|winter
大きい|big
小さい|small
人|person
楽しい|fun
面白い|interesting
つく|arrive / be attached
思う|think
親友|close friend
一人|one person / alone
時間|time / hours
一寸|a little
私|I / me
又|again
トウキョウ|Tokyo
トイレ|toilet / bathroom
コンビニ|convenience store
バス|bus
電車|train
道|road / way
合う|match / fit
右|right
左|left
真っ直ぐ|straight
下りる|get off / descend
場所|place
カード|card
使う|use
分かる|understand
一|one
度|time / occasion
少し|a little
ゆっくり|slowly
意味|meaning
正しい|correct
座る|sit
ページ|page
開く|open
持つ|hold / carry
置く|put
呼ぶ|call
出身|hometown / origin
何語|what language
事|thing / matter
初めて|for the first time
誕生|birth
月|month
生まれ|birth / born
学生|student
高校|high school
自己|self
紹介|introduction
兄弟|siblings
兄|older brother
姉|older sister
弟|younger brother
妹|younger sister
両親|parents
父|father
母|mother
爺|grandfather
婆|grandmother
見せる|show
通う|attend / commute
年|year
始まる|start
部活|club activities
何|what
語|language
質問|question
切符|ticket
曲がる|turn
何処|where
行く|go
会う|meet
飲む|drink
注文|order
勧める|recommend
幾ら|how much
物|thing
町|town
難しい|difficult
取る|take
持つ|hold
物|thing
開く|open
""".strip()
gloss = dict(line.split("|", 1) for line in entries.splitlines())
gloss.update({"御": "polite prefix", "さん": "polite name suffix", "ニュージーランド": "New Zealand",
              "嫌い": "dislike", "返る": "return / go home", "生": "student (suffix)"})
particles = {
    "は": "topic marker", "が": "subject marker", "を": "object marker",
    "に": "to / at / in", "で": "at / by / using", "の": "of / possessive marker",
    "と": "and / with / quotation marker", "も": "also / too", "へ": "toward",
    "から": "from / because", "まで": "until / as far as", "か": "question marker",
    "ね": "seeking agreement", "よ": "emphasis", "や": "and (non-exhaustive)",
    "て": "connects actions", "ば": "if", "より": "than / from",
    "だけ": "only", "しか": "only (with a negative)", "って": "quotation marker"
}
aux = {
    "です": "polite is / am / are", "だ": "is / am / are",
    "ます": "polite verb ending", "た": "past ending", "ない": "negative ending",
    "ぬ": "negative ending", "ん": "negative ending", "れる": "passive / potential ending",
    "られる": "passive / potential ending", "たい": "want to", "う": "volitional ending",
    "よう": "volitional ending", "そう": "seems / looks"
}
# Use the pack's vocabulary for entries not covered above.
vocab = data.get("vocab", []) + data.get("directionVocab", [])
for item in vocab:
    if item.get("jap") and item.get("meaning"):
        gloss.setdefault(item["jap"], item["meaning"])

def hira(kana):
    return "".join(chr(ord(c)-0x60) if "\u30a1" <= c <= "\u30f6" else c for c in (kana or ""))

def explain(word):
    f = word.feature
    surface = word.surface
    lemma = (f.lemma or surface).split("-")[0]
    if f.pos1 == "助詞":
        return particles.get(surface, particles.get(lemma, "particle"))
    if f.pos1 == "助動詞":
        if lemma == "ます" and surface in ("ませ", "ませ "): return "polite verb ending"
        if lemma == "です" and surface == "でし": return "polite is (past follows)"
        return aux.get(lemma, aux.get(surface, "grammar ending"))
    if surface == "い" and lemma in ("居る", "いる"): return "be doing (ongoing action)"
    return gloss.get(surface) or gloss.get(lemma) or "See sentence translation"

questions = {}
missing = set()
for q in data["questions"]:
    parts = []
    words = list(tagger(q["jap"]))
    i = 0
    while i < len(words):
        word = words[i]
        if word.feature.pos1 in ("補助記号", "記号", "空白"):
            parts.append({"t": word.surface})
            i += 1
            continue
        meaning = explain(word)
        if meaning == "See sentence translation":
            missing.add((word.surface, word.feature.lemma))
        surface = word.surface
        reading = hira(word.feature.kana) or word.surface
        i += 1
        if word.feature.pos1 == "動詞":
            # Keep inflections together so a tap plays a complete verb.
            while i < len(words):
                nxt = words[i]
                if nxt.feature.pos1 == "助動詞":
                    pass
                elif nxt.surface in ("て", "で") and (nxt.feature.lemma or "") == "て":
                    pass
                elif surface.endswith(("て", "で")) and nxt.surface in ("い", "いる", "おり"):
                    pass
                else:
                    break
                surface += nxt.surface
                reading += hira(nxt.feature.kana) or nxt.surface
                i += 1
        parts.append({"t": surface, "r": reading, "m": meaning})
    questions[q["id"]] = parts
p = ROOT / "app.js"
text = p.read_text(encoding="utf-8")
start = "  // Prepared word explanations for listening questions.\n"
end = "  // End prepared listening word explanations.\n"
if start in text:
    before, rest = text.split(start, 1)
    _, after = rest.split(end, 1)
    text = before + after
marker = "  function wordBreakdown(j) {"
assert marker in text
literal = start + "  var listeningWords = " + json.dumps(questions, ensure_ascii=False, separators=(",", ":")) + ";\n" + end
text = text.replace(marker, literal + marker, 1)
p.write_text(text, encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8")
print("Prepared", len(questions), "questions. Unmapped words:", sorted(missing))
