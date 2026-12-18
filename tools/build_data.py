#!/usr/bin/env python3
"""Build data.js for the Japanese A1 Conversation Tutor from the practice pack markdown.

Usage: python build_data.py <path-to-pack.md> <out-data.js>

Everything is parsed straight from the pack so IDs, Japanese text and readings
stay byte-identical to the source document.
"""
import json
import re
import sys
from pathlib import Path

CATEGORIES = {
    "A": ("first_meetings", "First meetings & background", "はじめまして"),
    "B": ("family_home", "Family & home", "かぞく"),
    "C": ("school_studying", "School & studying", "がっこう"),
    "D": ("hobbies_entertainment", "Hobbies & entertainment", "しゅみ"),
    "E": ("daily_life_time", "Daily life & time", "まいにち"),
    "F": ("food_drink", "Food & drink", "たべもの"),
    "G": ("likes_opinions", "Likes, choices & opinions", "このみ"),
    "H": ("friends_social", "Friends & social", "ともだち"),
    "I": ("travel_places_directions", "Travel, places & directions", "りょこう"),
    "J": ("clarifying_classroom", "Clarifying & classroom", "かくにん"),
}

# Questions whose grammar goes beyond strict first-day A1 (documented as "A1_stretch").
STRETCH_RE = re.compile(
    r"もらえますか|いただけ|ことがありますか|ばいいですか|てから|のがすき|のが好き|"
    r"について|どのくらい|どうやって|てもいいですか|ませんか|会えますか|"
    r"呼べば|見せて|自己紹介して|住んでいますか.*どこ|何語|何月生まれ"
)

TRAVEL_WORDS = re.compile(r"駅|店|レストラン|いくら|ください|コンビニ|バス|電車|切符|注文|買え|道|まっすぐ|曲がり|降ります|場所")
CLARIFY_WORDS = re.compile(r"もう一度|ゆっくり|意味|何と言いますか|どう読みますか|わかりますか|正しいですか|言いましたか|質問がありますか|どうすれば")


def rows(lines):
    """Yield cells for markdown table rows, skipping header/separator rows."""
    for ln in lines:
        ln = ln.strip()
        if not ln.startswith("|"):
            continue
        cells = [c.strip() for c in ln.strip("|").split("|")]
        if all(re.fullmatch(r":?-{2,}:?", c or "-") for c in cells):
            continue
        yield cells


def section(text, start_marker, end_marker):
    i = text.index(start_marker) + len(start_marker)
    j = text.index(end_marker, i)
    return text[i:j]


def clean_md(s):
    """Strip markdown emphasis / inline code, keep the words."""
    s = s.replace("**", "").replace("`", "")
    s = re.sub(r"\*([^*]+)\*", r"\1", s)
    return s.strip()


def parse(path: Path):
    text = path.read_text(encoding="utf-8")
    lines = text.splitlines()
    out = {}

    # ---- §3 phrases table -------------------------------------------------
    sec3 = section(text, "## 3. Important corrections and essential phrases", "### Grammar points to remember")
    phrases = []
    for cells in rows(sec3.splitlines()):
        if len(cells) < 4 or cells[0] == "Intended meaning":
            continue
        phrases.append({"meaning": clean_md(cells[0]), "jap": clean_md(cells[1]),
                        "reading": clean_md(cells[2]), "note": clean_md(cells[3])})

    # ---- §3 grammar bullets ----------------------------------------------
    sec3g = section(text, "### Grammar points to remember", "## 4. Self-introduction template")
    grammar = [clean_md(l.strip()[2:]) for l in sec3g.splitlines() if l.strip().startswith("- ")]

    # ---- §4 self-introduction --------------------------------------------
    sec4 = section(text, "## 4. Self-introduction template", "Reading support:")
    intro_full = [l.strip() for l in sec4.splitlines()
                  if l.strip() and not l.startswith("#") and not l.startswith("Use the parts") and not l.startswith("A shorter")]
    sec4r = section(text, "Reading support:", "A shorter version")
    intro_reading = [l.strip() for l in sec4r.splitlines() if l.strip()]
    out["intro"] = {"full": intro_full, "reading": intro_reading,
                    "example": ["はじめまして。", "［なまえ］です。", "［とし］歳です。",
                                "ニュージーランドから来ました。", "［まち］に住んでいます。",
                                "［がっこう］に通っています。", "趣味は［しゅみ］です。",
                                "日本語を勉強しています。よろしくお願いします。"]}

    # ---- §6 strategies ----------------------------------------------------
    sec6 = section(text, "## 6. Conversation strategies", "A good conversation pattern is:")
    strategies = []
    for cells in rows(sec6.splitlines()):
        if len(cells) < 3 or cells[0] == "Japanese":
            continue
        strategies.append({"jap": clean_md(cells[0]), "reading": clean_md(cells[1]), "meaning": clean_md(cells[2])})

    # ---- §7 vocabulary ----------------------------------------------------
    sec7 = section(text, "## 7. Core beginner vocabulary", "## 8. Question bank")
    vocab = []
    direction_vocab = []
    direction_phrases = []
    group = ""
    group_lines = []
    cur = []

    def flush():
        nonlocal cur
        for cells in rows(cur):
            if len(cells) < 3 or cells[0] in ("Japanese", "Particles and connectors"):
                continue
            if group == "Simple direction phrases (supplemental)":
                direction_phrases.append({"meaning": clean_md(cells[0]), "jap": clean_md(cells[1]), "reading": clean_md(cells[2]), "note": "Direction phrase"})
            else:
                item = {"jap": clean_md(cells[0]), "reading": clean_md(cells[1]),
                        "meaning": clean_md(cells[2]), "group": group}
                (direction_vocab if group == "Directions vocabulary (supplemental)" else vocab).append(item)
        cur = []

    for ln in sec7.splitlines():
        s = ln.strip()
        if s.startswith("### "):
            flush()
            group = s[4:].strip()
        elif s.startswith("#### "):
            flush()
            group = s[5:].strip()
        elif s.startswith("|"):
            cur.append(s)
        else:
            # a paragraph or heading inside the section ends nothing; table rows are contiguous
            pass
    flush()

    # ---- §8 questions -----------------------------------------------------
    sec8 = text[text.index("## 8. Question bank"):text.index("## 9. Essential answer-building patterns")]
    q_re = re.compile(r"^(\d{3})\.\s+\*\*(.+?)\*\*\s*—\s*(.+?)\s*—\s*(.+?)\s*$")
    cat_re = re.compile(r"^###\s+([A-J])\.\s+(.+?)\s*\(")
    questions = []
    cat_code = None
    for ln in sec8.splitlines():
        s = ln.strip()
        m = cat_re.match(s)
        if m:
            cat_code = m.group(1)
            continue
        m = q_re.match(s)
        if m:
            qid, jap, reading, english = m.groups()
            jap, reading, english = clean_md(jap), clean_md(reading), clean_md(english)
            code, cat_name, _ = CATEGORIES[cat_code]
            skills = ["listening", "speaking", cat_name]
            if TRAVEL_WORDS.search(jap):
                skills.append("travel")
            if CLARIFY_WORDS.search(jap):
                skills.append("clarification")
            questions.append({
                "id": qid, "cat": code, "jap": jap, "reading": reading, "english": english,
                "level": "A1_stretch" if STRETCH_RE.search(jap) else "A1",
                "skills": skills,
            })

    # ---- §9 patterns & verbs ---------------------------------------------
    sec9 = text[text.index("## 9. Essential answer-building patterns"):text.index("## 10. Suggested progression")]
    pat_part = sec9.split("### Recognise verb forms")[0]
    patterns = []
    for cells in rows(pat_part.splitlines()):
        if len(cells) < 3 or cells[0] == "Pattern":
            continue
        pat = clean_md(cells[0])
        meaning = clean_md(cells[1])
        ex = clean_md(cells[2])
        # "学生です。 — I'm a student." -> split
        if " — " in ex:
            ex_jp, ex_en = ex.split(" — ", 1)
        elif "—" in ex:
            ex_jp, ex_en = ex.split("—", 1)
        else:
            ex_jp, ex_en = ex, ""
        patterns.append({"pattern": pat, "meaning": meaning, "example": ex_jp.strip(), "exampleMeaning": ex_en.strip()})

    verb_part = sec9.split("### Recognise verb forms")[1].split("Also begin recognising")[0]
    verbs = []
    for cells in rows(verb_part.splitlines()):
        if len(cells) < 5 or cells[0] == "Dictionary form":
            continue
        verbs.append({"dict": clean_md(cells[0]), "polite": clean_md(cells[1]),
                      "negative": clean_md(cells[2]), "past": clean_md(cells[3]),
                      "meaning": clean_md(cells[4])})
    endings = []
    for ln in sec9.splitlines():
        s = ln.strip()
        m = re.match(r"^-\s+\*\*(.+?)\*\*:\s*(.+)$", s)
        if m:
            endings.append({"ending": clean_md(m.group(1)), "meaning": clean_md(m.group(2))})

    # ---- §12 milestones ---------------------------------------------------
    sec12 = text[text.index("## 12. Practical milestones"):text.index("## 13. A note about A1")]
    milestones = []
    for ln in sec12.splitlines():
        s = ln.strip()
        if s.startswith("### Milestone"):
            milestones.append({"title": s[4:].strip(), "text": "", "items": []})
        elif not s or not milestones:
            continue
        elif s.startswith("- "):
            milestones[-1]["items"].append(clean_md(s[2:]))
        elif not milestones[-1]["text"]:
            milestones[-1]["text"] = clean_md(s)

    out.update({
        "categories": [{"code": c, "id": v[0], "name": v[1], "jap": v[2]} for c, v in CATEGORIES.items()],
        "questions": questions,
        "phrases": phrases,
        "grammar": grammar,
        "strategies": strategies,
        "vocab": vocab,
        "directionVocab": direction_vocab,
        "directionPhrases": direction_phrases,
        "patterns": patterns,
        "verbs": verbs,
        "endings": endings,
        "milestones": milestones,
    })
    return out


def main():
    src = Path(sys.argv[1])
    dst = Path(sys.argv[2])
    data = parse(src)
    # sanity checks against the pack's own counts
    assert len(data["questions"]) == 200, len(data["questions"])
    assert [q["id"] for q in data["questions"]] == [f"{i:03d}" for i in range(1, 201)]
    assert len(data["vocab"]) == 100, len(data["vocab"])
    assert len(data["strategies"]) == 12, len(data["strategies"])
    assert len(data["patterns"]) == 14, len(data["patterns"])
    assert len(data["verbs"]) == 7, len(data["verbs"])
    assert len(data["grammar"]) == 5, len(data["grammar"])
    assert len(data["endings"]) == 7, len(data["endings"])
    assert len(data["phrases"]) == 22, len(data["phrases"])
    cats = {}
    for q in data["questions"]:
        cats[q["cat"]] = cats.get(q["cat"], 0) + 1
    assert all(v == 20 for v in cats.values()) and len(cats) == 10, cats
    body = ("// Generated by tools/build_data.py from japanese_a1_conversation_practice_pack.md\n"
            "// Do not edit by hand; edit the pack and re-run the build script.\n"
            "window.JT_DATA = " + json.dumps(data, ensure_ascii=False, indent=1) + ";\n")
    dst.write_text(body, encoding="utf-8")
    stretch = sum(1 for q in data["questions"] if q["level"] == "A1_stretch")
    print(f"wrote {dst} questions={len(data['questions'])} stretch={stretch} vocab={len(data['vocab'])} "
          f"phrases={len(data['phrases'])} patterns={len(data['patterns'])} verbs={len(data['verbs'])} endings={len(data['endings'])}")


if __name__ == "__main__":
    main()
