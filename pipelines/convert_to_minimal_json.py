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
from collections import OrderedDict
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


def strip_diacritics(text: str) -> str:
    nfd = unicodedata.normalize("NFD", text)
    return "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")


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


def convert(db_path: Path, out_path: Path) -> None:
    conn = sqlite3.connect(db_path)
    rows = conn.execute(
        """
        SELECT headword, sort_header, meanings_json, entry_html
        FROM entries
        ORDER BY sort_header, headword
        """
    ).fetchall()
    conn.close()

    grouped: "OrderedDict[str, Dict[str, Any]]" = OrderedDict()

    for hw, _sort_hdr, mj, eh in rows:
        base_hw = re.sub(r"\s+\d+\.?$", "", hw or "").strip()
        meanings = json.loads(mj) if mj else []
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
            }
        grouped[base_hw]["entries"].append(entry_obj)

    result = list(grouped.values())
    with out_path.open("w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, separators=(",", ":"))

    homonym_groups = sum(1 for item in result if len(item["entries"]) > 1)
    print(f"Converted {len(rows)} rows -> {len(result)} unique headwords ({homonym_groups} homonym groups)")
    print(f"Output: {out_path} ({out_path.stat().st_size / (1024*1024):.2f} MiB)")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", type=Path, default=Path("/home/antigravity/ekalba_gr_lt.sqlite"))
    parser.add_argument("--out", type=Path, default=Path("/home/antigravity/ekalba_gr_lt_minimal.json"))
    args = parser.parse_args()
    convert(args.db, args.out)


if __name__ == "__main__":
    main()
