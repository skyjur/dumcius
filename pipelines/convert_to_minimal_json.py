#!/usr/bin/env python3
"""
Convert ekalba_gr_lt.sqlite into a minimal, homonym-aware JSON file with
base word, grammar forms, and Lithuanian description separated.
"""

import argparse
import html
import json
import re
import sqlite3
import unicodedata
import zipfile
from collections import OrderedDict
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple


ARTICLES: Set[str] = {
    "ὁ", "ἡ", "τό", "τὸ", "οἱ", "αἱ", "τά", "τὰ",
    "τοῦ", "τῆς", "τῶν", "τῷ", "τῇ", "τοῖς", "ταῖς",
    "τόν", "τὸν", "τήν", "τὴν", "τούς", "τοὺς", "τάς", "τὰς", "ὦ",
}

VERB_ACRONYMS: Set[str] = {
    "aor.", "fut.", "perf.", "aor. pass.", "perf. med.-pass.", "aor. II",
    "fut. dep.", "praes.", "aor. dep.", "imperf.", "aor. II pass.", "perf. II",
    "aor. med.", "perf. dep.", "fut. med.", "aor. rad.", "fut. pass.",
    "aor. II dep.", "plusquamperf.", "inf.", "part.", "imper.", "coni.", "opt.",
    "act.", "med.", "pass.", "dep.", "fut. II", "aor. I", "perf. I",
    "fut. perf.", "fut. III", "aor. mixt.", "imperf. iter.", "aor. iter.",
    "aor. II med.", "fut. II pass.", "plusquamperf. med.-pass.", "aor. rad. med.",
    "med-pass.", "aor", "fut", "perf", "ind.", "iter.",
    "1", "2", "3",
}

MODIFIER_ACRONYMS: Set[str] = {
    "t. p.", "Ion.", "Ιon.", "Dor.", "Aeol.", "Att.", "ep.", "ep", "poet.", "vėl.",
    "ret.", "contr.", "v. l.", "Boeot.", "Lacon.", "Hom.", "Hdt.",
    "Il.", "Od.", "trag.", "NT", "LXX", "dub.", "papr.", "epigr.", "Saph.",
    "tr.", "intr.", "vart.", "post.", "Hsch.", "dažn.", "Pi.", "A.", "Ar.",
    "Luc.", "S.", "Theoc.", "Pl.", "proz.",
}

CASE_DEGREE_ACRONYMS: Set[str] = {
    "gen.", "dat.", "acc.", "voc.", "nom.", "pl.", "dual.", "sg.",
    "fem.", "masc.", "neutr.", "comp.", "superl.",
}

VOWELS: Set[str] = set("αεηιουω")
BREATHINGS: Set[str] = {"\u0313", "\u0314"}
COMPOUND_ENDINGS: Set[str] = {"ποδος", "πουν", "τρος", "χειρος", "τριχος", "ρτος", "παιδος"}

GREEK_OPT_RE = re.compile(
    r"([\u0370-\u03FF\u1F00-\u1FFF]+)\(([\u0370-\u03FF\u1F00-\u1FFF]+)\)([\u0370-\u03FF\u1F00-\u1FFF]*)"
)
HYPHEN_GREEK_RE = re.compile(r"-?[\u0370-\u03FF\u1F00-\u1FFF]+-?")
ACR_TOKEN_RE = re.compile(r"<acronym[^>]*>([^<]*)</acronym>")


def strip_diacritics(text: str) -> str:
    nfd = unicodedata.normalize("NFD", text)
    return "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")


def has_leading_breathing(tok: str) -> bool:
    nfd = unicodedata.normalize("NFD", tok.lower())
    base_seen = 0
    for ch in nfd:
        if 0x0300 <= ord(ch) <= 0x036F:
            if ch in BREATHINGS and base_seen <= 2:
                return True
        else:
            base_seen += 1
            if base_seen > 2:
                break
    return False


def is_full_word_form(tok: str, hw_plain: str) -> bool:
    if len(tok) < 2 or tok in ARTICLES:
        return False
    pt = strip_diacritics(tok).lower()
    if not pt:
        return False
    if pt[0] in VOWELS:
        return has_leading_breathing(tok)
    if len(tok) < 3:
        return False
    if pt in COMPOUND_ENDINGS and len(hw_plain) > len(pt) + 1:
        return False
    if hw_plain and pt[0] == hw_plain[0]:
        return True
    if pt == "διος":
        return True
    return False


def extract_indexable_forms(grammar_html: str, base_hw: str) -> List[str]:
    if not grammar_html:
        return []
    hw_plain = strip_diacritics(base_hw).lower()

    # 1. Remove [...] etymology / vowel-quantity blocks
    s = re.sub(r"\[[^\]]*\]", " ", grammar_html)
    # 2. Expand optional-letter patterns like βορ(ρ)ῆς or ἀγάσ(σ)ομαι
    s = GREEK_OPT_RE.sub(
        lambda m: f"{m.group(1)}{m.group(3)} {m.group(1)}{m.group(2)}{m.group(3)}",
        s,
    )
    # 3. Remove parentheticals referencing other words (prox., sc., plg., nuo)
    def _clean_paren(m: re.Match) -> str:
        inner = m.group(0)
        if any(k in inner for k in (">prox.<", ">sc.<", ">plg.<", "<i>nuo</i>", " nuo ", "sc. ")):
            return " "
        return inner

    s = re.sub(r"\([^)]*\)", _clean_paren, s)

    forms: List[str] = []
    seen: Set[str] = set()

    def _add_form(tok: str) -> None:
        if tok.startswith("-") or tok.endswith("-"):
            return
        if len(tok) <= 1 or tok in ARTICLES:
            return
        if tok.lower() == base_hw.lower():
            return
        if tok not in seen:
            seen.add(tok)
            forms.append(tok)

    # Rule A: Bold alternative / dialectal forms <b>...</b> outside [...]
    for bm in re.findall(r"<b>(.*?)</b>", s):
        clean_b = re.sub(r"<[^>]+>", " ", bm)
        for tok in HYPHEN_GREEK_RE.findall(clean_b):
            _add_form(tok)

    # Rules B & C: Verb tense/mood/voice clauses & irregular/dialectal forms
    parts = re.split(r"(<acronym[^>]*>[^<]*</acronym>)", s)
    in_verb = False
    in_case_or_mod = False
    at_header = True

    for part in parts:
        m_acr = ACR_TOKEN_RE.fullmatch(part)
        if m_acr:
            at_header = False
            acr = m_acr.group(1).strip()
            if acr in ("prox.", "sc.", "plg."):
                in_verb = False
                in_case_or_mod = False
            elif acr in VERB_ACRONYMS:
                in_verb = True
                in_case_or_mod = False
            elif acr in CASE_DEGREE_ACRONYMS or acr in MODIFIER_ACRONYMS:
                in_case_or_mod = True
            else:
                in_verb = False
                in_case_or_mod = False
            continue

        chunk = part
        nuo_idx = chunk.find("<i>nuo</i>")
        if nuo_idx != -1:
            chunk = chunk[:nuo_idx]
        chunk_no_b = re.sub(r"<b>.*?</b>", " ", chunk)
        chunk_text = re.sub(r"<[^>]+>", " ", chunk_no_b)
        m_lt = re.search(r"\b[a-ząčęėįšųūžA-ZĄČĘĖĮŠŲŪŽ]{4,}\b", chunk_text)
        if m_lt:
            chunk_text = chunk_text[: m_lt.start()]

        if in_verb:
            for tok in HYPHEN_GREEK_RE.findall(chunk_text):
                if not tok.startswith("-") and not tok.endswith("-"):
                    _add_form(tok)
        elif in_case_or_mod or at_header:
            for tok in HYPHEN_GREEK_RE.findall(chunk_text):
                if not tok.startswith("-") and not tok.endswith("-") and is_full_word_form(tok, hw_plain):
                    _add_form(tok)

    return forms


def normalize_whitespace(s: str) -> str:
    s = re.sub(r'<span\s+class\s*=\s*"(r[12])"\s*>', r'<span class="\1">', s)
    return re.sub(r"\s+", " ", s).strip()


def strip_leading_headword(entry_html: str, base_hw: str) -> str:
    # Remove leading <b>headword</b> (when it doesn't add an asterisk like *λέγω)
    m = re.match(r"^<b>([^<]+)</b>\s*,?\s*", entry_html)
    if m and not m.group(1).startswith("*"):
        return entry_html[m.end():].strip()
    return entry_html


def split_grammar_and_description(
    entry_html: str, meanings: List[str], base_hw: str
) -> Tuple[str, str]:
    rest = strip_leading_headword(normalize_whitespace(entry_html), base_hw)

    # 1. Multi-sense entries: split at first <span class="r1">
    m_r1 = re.search(r'<span\s+class="r1"', rest)
    if m_r1:
        return rest[: m_r1.start()].strip(" ,;"), rest[m_r1.start():].strip()

    # 2. Explicit cross-reference with "=" or "žr."
    m_eq = re.search(r"(?:^|\s)(=)\s+", rest)
    if m_eq:
        # Only treat '=' as split if there are no Lithuanian words before it (outside tags/parens)
        before_eq = re.sub(r"<acronym[^>]*>.*?</acronym>", "", rest[: m_eq.start(1)])
        before_eq = re.sub(r"<[^>]+>", "", before_eq)
        if not re.search(r"[a-ząčęėįšųūžA-ZĄČĘĖĮŠŲŪŽ]{4,}", re.sub(r"\([^)]*\)|\[[^\]]*\]", "", before_eq)):
            return rest[: m_eq.start(1)].strip(" ,;"), rest[m_eq.start(1):].strip()

    m_zr = re.search(r'(?:<acronym[^>]*>žr\.</acronym>|\bžr\.)', rest)
    if m_zr:
        before_zr = re.sub(r"<acronym[^>]*>.*?</acronym>", "", rest[: m_zr.start()])
        before_zr = re.sub(r"<[^>]+>", "", before_zr)
        if not re.search(r"[a-ząčęėįšųūžA-ZĄČĘĖĮŠŲŪŽ]{4,}", re.sub(r"\([^)]*\)|\[[^\]]*\]", "", before_zr)):
            return rest[: m_zr.start()].strip(" ,;"), rest[m_zr.start():].strip()

    # 3. Single-sense entries: locate start of meanings[0] outside <acronym> tags
    if meanings and meanings[0] != "—":
        candidates = [
            meanings[0],
            meanings[0].split(",")[0].strip(),
            meanings[0].split("(")[0].strip(),
        ]
        # Mask <acronym>...</acronym> so we don't match inside title=""
        masked = re.sub(
            r"<acronym[^>]*>.*?</acronym>",
            lambda m: "\x00" * len(m.group(0)),
            rest,
        )
        for cand in candidates:
            if not cand or len(cand) < 2:
                continue
            idx = masked.find(cand)
            if idx != -1:
                # If preceded immediately by an opening <i> or <acronym> tag (like "<i>apie</i>"), include it
                prefix = rest[:idx]
                m_lead = re.search(r"(?:<i>|<acronym[^>]*>[^<]*</acronym>\s*)+$", prefix)
                split_at = m_lead.start() if m_lead else idx
                return rest[:split_at].strip(" ,;"), rest[split_at:].strip()

    # 4. Fallback scanner: skip Greek, <acronym>, (...), [...], punctuation, and Latin 'cum'/'et'
    pos = 0
    n = len(rest)
    while pos < n:
        if rest[pos].isspace() or rest[pos] in ",;:.":
            pos += 1
            continue
        if rest[pos] == "<":
            if rest.startswith("<acronym", pos):
                end = rest.find("</acronym>", pos)
                if end != -1:
                    pos = end + len("</acronym>")
                    continue
            if rest.startswith("<i>", pos):
                end = rest.find("</i>", pos)
                if end != -1:
                    inner = rest[pos + 3 : end].strip()
                    if inner in ("cum", "et", "ar", "ir", "t. y."):
                        pos = end + 4
                        continue
            end_tag = rest.find(">", pos)
            if end_tag != -1:
                pos = end_tag + 1
                continue
        if rest[pos] == "(":
            depth = 1
            j = pos + 1
            while j < n and depth > 0:
                if rest[j] == "(":
                    depth += 1
                elif rest[j] == ")":
                    depth -= 1
                j += 1
            pos = j
            continue
        if rest[pos] == "[":
            end = rest.find("]", pos)
            if end != -1:
                pos = end + 1
                continue
        # Greek character or symbol
        ch = rest[pos]
        if ("\u0370" <= ch <= "\u03ff") or ("\u1f00" <= ch <= "\u1fff") or ch in "-/":
            pos += 1
            continue
        # Otherwise we hit the Lithuanian description
        break

    return rest[:pos].strip(" ,;"), rest[pos:].strip()


def load_rows_from_db(db_path: Path) -> List[Tuple[str, str, List[str], str]]:
    conn = sqlite3.connect(db_path)
    raw_rows = conn.execute(
        """
        SELECT headword, sort_header, meanings_json, entry_html
        FROM entries
        ORDER BY sort_header, headword
        """
    ).fetchall()
    conn.close()
    return [
        (hw or "", sort_hdr or "", json.loads(mj) if mj else [], eh or "")
        for hw, sort_hdr, mj, eh in raw_rows
    ]


def load_rows_from_jsonl_zip(zip_path: Path) -> List[Tuple[str, str, List[str], str]]:
    rows: List[Tuple[str, str, List[str], str]] = []
    with zipfile.ZipFile(zip_path) as zf:
        name = zf.namelist()[0]
        with zf.open(name) as f:
            for line in f:
                obj = json.loads(line)
                rows.append((
                    obj.get("headword") or "",
                    obj.get("sort_header") or "",
                    obj.get("meanings") or [],
                    obj.get("entry_html") or "",
                ))
    rows.sort(key=lambda r: (r[1], r[0]))
    return rows


def convert(rows: List[Tuple[str, str, List[str], str]], out_path: Path) -> None:
    grouped: "OrderedDict[str, Dict[str, Any]]" = OrderedDict()

    for hw, _sort_hdr, meanings, eh in rows:
        base_hw = re.sub(r"\s+\d+\.?$", "", hw or "").strip(" ,")
        g_html, d_html = split_grammar_and_description(eh or "", meanings, base_hw)

        entry_obj: Dict[str, str] = {}
        if g_html:
            entry_obj["grammar"] = g_html
        if d_html:
            entry_obj["description"] = d_html

        if base_hw not in grouped:
            grouped[base_hw] = {
                "headword": base_hw,
                "plain": strip_diacritics(base_hw),
                "entries": [],
                "_form_seen": set(),
                "_forms": [],
            }
        word_obj = grouped[base_hw]
        word_obj["entries"].append(entry_obj)

        for form in extract_indexable_forms(g_html, base_hw):
            low = form.lower()
            if low not in word_obj["_form_seen"]:
                word_obj["_form_seen"].add(low)
                word_obj["_forms"].append(form)

    result: List[Dict[str, Any]] = []
    total_forms = 0
    words_with_forms = 0
    for item in grouped.values():
        forms = item.pop("_forms")
        item.pop("_form_seen")
        if forms:
            item["forms"] = forms
            words_with_forms += 1
            total_forms += len(forms)
        result.append(item)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, separators=(",", ":"))

    homonym_groups = sum(1 for item in result if len(item["entries"]) > 1)
    print(
        f"Converted {len(rows)} rows -> {len(result)} unique headwords "
        f"({homonym_groups} homonym groups, {words_with_forms} words with {total_forms} forms)"
    )
    print(f"Output: {out_path} ({out_path.stat().st_size / (1024*1024):.2f} MiB)")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", type=Path, default=Path("/home/antigravity/ekalba_gr_lt.sqlite"))
    parser.add_argument("--jsonl-zip", type=Path, default=Path("data/ekalba_gr_lt.jsonl.zip"))
    parser.add_argument("--out", type=Path, default=Path("/home/antigravity/ekalba_gr_lt_minimal.json"))
    args = parser.parse_args()

    if args.db.exists():
        rows = load_rows_from_db(args.db)
    elif args.jsonl_zip.exists():
        rows = load_rows_from_jsonl_zip(args.jsonl_zip)
    else:
        raise FileNotFoundError(f"Neither {args.db} nor {args.jsonl_zip} exists")

    convert(rows, args.out)


if __name__ == "__main__":
    main()
