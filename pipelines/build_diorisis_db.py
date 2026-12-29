#!/usr/bin/env python3
"""
Extract attested Ancient Greek word forms from the Diorisis corpus zip
(Figshare XML, CC BY 4.0) and align Diorisis lemmas to Dumčius article IDs,
producing a self-contained SQLite morphological database and JSON report.
"""

from __future__ import annotations

import argparse
import gzip
import json
import re
import sqlite3
import sys
import time
import unicodedata
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).parent))

from betacode import beta_to_unicode  # noqa: E402
from binary_index import encode_diacritics, normalize_greek_plain  # noqa: E402

GREEK_WORD_RE = re.compile(r"^[\u0370-\u03FF\u1F00-\u1FFF]+$")
TAG_RE = re.compile(r"<[^>]+>")
VERB_HINT_RE = re.compile(r"(?:aor\.|fut\.|perf\.|imperf\.|praes\.|pass\.|dep\.|med\.-pass\.)")
NOUN_ARTICLE_RE = re.compile(r"(?:^|[\s,(])(ὁ|ἡ|τό|οἱ|αἱ|τά)(?:$|[\s,.;)])")
ADJ_HINT_RE = re.compile(r"(-α,\s*-ον|-η,\s*-ον|,\s*-ον|-ος,\s*-ον|adi\.)")
ADV_HINT_RE = re.compile(r"\badv\.")

# Trailing digits on Diorisis homonym lemmas (e.g. "ἐγώ2" or "τις1")
TRAILING_DIGITS_RE = re.compile(r"\d+$")


def strip_diaeresis(text: str) -> str:
    """Remove combining diaeresis (U+0308) while preserving other polytonic marks."""
    nfd = unicodedata.normalize("NFD", text)
    return unicodedata.normalize("NFC", nfd.replace("\u0308", ""))


def clean_lemma_text(entry: str) -> str:
    """Strip trailing homonym digits and trim whitespace from a Diorisis lemma."""
    return unicodedata.normalize("NFC", TRAILING_DIGITS_RE.sub("", entry.strip()))


def normalize_plain_case_sensitive(text: str) -> str:
    nfd = unicodedata.normalize("NFD", text.strip())
    stripped = "".join(ch for ch in nfd if not (0x0300 <= ord(ch) <= 0x036F))
    return unicodedata.normalize("NFC", stripped)


def infer_dumcius_pos_hint(word: dict[str, Any]) -> str:
    """Infer coarse POS hint from Dumčius entry grammar HTML for tie-breaking."""
    g_all = " ".join(e.get("grammar", "") for e in word.get("entries", []))
    g_txt = TAG_RE.sub(" ", g_all)
    if VERB_HINT_RE.search(g_txt):
        return "verb"
    if NOUN_ARTICLE_RE.search(g_txt):
        return "noun"
    if ADJ_HINT_RE.search(g_txt):
        return "adjective"
    if ADV_HINT_RE.search(g_txt):
        return "adverb"
    return "unknown"


def coarse_pos(pos: str) -> str:
    p = pos.strip().lower()
    if p in ("noun", "proper"):
        return "noun"
    if p == "verb":
        return "verb"
    if p in ("adjective", "adj", "participle"):
        return "adjective"
    if p == "adverb":
        return "adverb"
    return p


def build_dumcius_lookups(words: list[dict[str, Any]]) -> dict[str, Any]:
    by_exact: dict[str, list[int]] = defaultdict(list)
    by_exact_lower: dict[str, list[int]] = defaultdict(list)
    by_first_token: dict[str, list[int]] = defaultdict(list)
    by_first_token_lower: dict[str, list[int]] = defaultdict(list)
    by_form_exact: dict[str, list[int]] = defaultdict(list)
    by_plain: dict[str, list[int]] = defaultdict(list)
    pos_hints: list[str] = []

    for article_id, word in enumerate(words):
        hw = strip_diaeresis(TAG_RE.sub("", word["headword"]).strip())
        by_exact[hw].append(article_id)
        by_exact_lower[hw.lower()].append(article_id)

        # Multi-form headwords like "ὁ, ἡ, τό", "οὗτος, αὕτη, τοῦτο", "τις, τι"
        if "," in hw or " " in hw:
            first = re.split(r"[,;\s]+", hw, maxsplit=1)[0].strip()
            if first and first != hw:
                by_first_token[first].append(article_id)
                by_first_token_lower[first.lower()].append(article_id)

        # Precomputed principal parts / irregular forms (e.g. εἶπον -> λέγω, εἶδον -> ὁράω)
        for form in word.get("forms", []):
            f_clean = strip_diaeresis(form.strip())
            if f_clean and article_id not in by_form_exact[f_clean]:
                by_form_exact[f_clean].append(article_id)

        plain = normalize_greek_plain(hw)
        if plain:
            by_plain[plain].append(article_id)
        pos_hints.append(infer_dumcius_pos_hint(word))

    return {
        "by_exact": by_exact,
        "by_exact_lower": by_exact_lower,
        "by_first_token": by_first_token,
        "by_first_token_lower": by_first_token_lower,
        "by_form_exact": by_form_exact,
        "by_plain": by_plain,
        "pos_hints": pos_hints,
    }


def align_lemma(
    entry: str,
    diorisis_pos: str,
    lookups: dict[str, Any],
    overrides: dict[str, int | None] | None = None,
) -> tuple[int | None, str, str]:
    """Align a Diorisis lemma to a Dumčius article_id.

    Returns ``(article_id | None, method, note)``.
    """
    cleaned = strip_diaeresis(clean_lemma_text(entry))
    if not cleaned:
        return None, "unmatched", "empty lemma"

    if overrides and cleaned in overrides:
        target = overrides[cleaned]
        if target is None:
            return None, "excluded", "manual exclusion"
        return target, "override", "manual override"

    c_pos = coarse_pos(diorisis_pos)
    pos_hints: list[str] = lookups["pos_hints"]

    def pick(candidates: list[int], base_method: str) -> tuple[int | None, str, str]:
        if len(candidates) == 1:
            return candidates[0], base_method, ""
        # Try POS tie-break
        pos_matches = [cid for cid in candidates if pos_hints[cid] == c_pos and c_pos != "unknown"]
        if len(pos_matches) == 1:
            return pos_matches[0], f"{base_method}+pos", f"disambiguated from {len(candidates)} by POS={c_pos}"
        return None, "ambiguous", f"{base_method} matched {len(candidates)} candidates: {candidates[:5]}"

    # 1. Exact polytonic + capitalization (diaeresis-insensitive)
    exact = lookups["by_exact"].get(cleaned)
    if exact:
        return pick(exact, "exact")

    # 2. Exact polytonic case-insensitive
    exact_low = lookups["by_exact_lower"].get(cleaned.lower())
    if exact_low:
        return pick(exact_low, "exact_lower")

    # 3. First token of multi-form headwords (e.g. "ὁ" -> "ὁ, ἡ, τό")
    first = lookups["by_first_token"].get(cleaned)
    if first:
        return pick(first, "first_token")

    first_low = lookups["by_first_token_lower"].get(cleaned.lower())
    if first_low:
        return pick(first_low, "first_token_lower")

    # 4. Exact match on Dumčius precomputed principal parts / irregular forms (e.g. "εἶπον" -> "λέγω")
    form_hits = lookups["by_form_exact"].get(cleaned)
    if form_hits:
        return pick(form_hits, "via_form")

    # 5. Unambiguous plain (diacritic-stripped) match — only if unique or POS-disambiguated
    plain = normalize_greek_plain(cleaned)
    if plain:
        plain_hits = lookups["by_plain"].get(plain)
        if plain_hits:
            return pick(plain_hits, "plain")

    return None, "unmatched", ""


def init_sqlite(db_path: Path) -> sqlite3.Connection:
    if db_path.exists():
        db_path.unlink()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(db_path)
    conn.execute("PRAGMA journal_mode = OFF")
    conn.execute("PRAGMA synchronous = OFF")
    conn.executescript(
        """
        CREATE TABLE meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE dumcius_articles (
            article_id INTEGER PRIMARY KEY,
            headword TEXT NOT NULL,
            plain TEXT NOT NULL,
            pos_hint TEXT NOT NULL
        );

        CREATE TABLE diorisis_lemmas (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            diorisis_id TEXT NOT NULL,
            entry TEXT NOT NULL,
            entry_clean TEXT NOT NULL,
            entry_plain TEXT NOT NULL,
            pos TEXT NOT NULL,
            token_count INTEGER NOT NULL DEFAULT 0,
            article_id INTEGER REFERENCES dumcius_articles(article_id),
            align_method TEXT NOT NULL,
            align_note TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE forms (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            form_unicode TEXT NOT NULL UNIQUE,
            form_plain TEXT NOT NULL,
            breath INTEGER NOT NULL,
            accent INTEGER NOT NULL,
            iota INTEGER NOT NULL,
            overflow INTEGER NOT NULL
        );

        CREATE TABLE morph_tags (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            morph TEXT NOT NULL UNIQUE
        );

        CREATE TABLE form_lemmas (
            form_id INTEGER NOT NULL REFERENCES forms(id),
            diorisis_lemma_id INTEGER NOT NULL REFERENCES diorisis_lemmas(id),
            morph_id INTEGER NOT NULL REFERENCES morph_tags(id),
            token_count INTEGER NOT NULL,
            unambiguous_count INTEGER NOT NULL,
            PRIMARY KEY (form_id, diorisis_lemma_id, morph_id)
        );

        CREATE INDEX idx_diorisis_lemmas_article ON diorisis_lemmas(article_id);
        CREATE INDEX idx_diorisis_lemmas_method ON diorisis_lemmas(align_method);
        CREATE INDEX idx_forms_plain ON forms(form_plain);
        CREATE INDEX idx_form_lemmas_lemma ON form_lemmas(diorisis_lemma_id);

        CREATE VIEW aligned_postings AS
        SELECT
            f.form_unicode,
            f.form_plain,
            f.breath,
            f.accent,
            f.iota,
            f.overflow,
            dl.article_id,
            da.headword AS dumcius_headword,
            dl.entry AS diorisis_entry,
            dl.pos AS diorisis_pos,
            mt.morph,
            fl.token_count,
            fl.unambiguous_count,
            dl.align_method
        FROM form_lemmas fl
        JOIN forms f ON f.id = fl.form_id
        JOIN diorisis_lemmas dl ON dl.id = fl.diorisis_lemma_id
        JOIN dumcius_articles da ON da.article_id = dl.article_id
        JOIN morph_tags mt ON mt.id = fl.morph_id
        WHERE dl.article_id IS NOT NULL;
        """
    )
    return conn


def extract_diorisis(zip_path: Path, max_files: int | None = None) -> tuple[dict[str, Any], Counter[tuple[str, str, str, str, str, str]], Counter[tuple[str, str, str, str, str, str]], dict[str, int]]:
    # Key for postings: (form_unicode, diorisis_id, entry, pos, morph)
    total_counts: Counter[tuple[str, str, str, str, str]] = Counter()
    unambig_counts: Counter[tuple[str, str, str, str, str]] = Counter()
    stats = {
        "files_processed": 0,
        "words_total": 0,
        "words_skipped_non_greek": 0,
        "words_no_lemma": 0,
        "parse_errors": 0,
    }
    beta_cache: dict[str, str] = {}
    t0 = time.monotonic()

    with zipfile.ZipFile(zip_path) as zf:
        xml_names = sorted(n for n in zf.namelist() if n.endswith(".xml"))
        if max_files is not None:
            xml_names = xml_names[:max_files]

        for idx, name in enumerate(xml_names, 1):
            try:
                raw = zf.read(name)
                root = ET.fromstring(raw)
            except ET.ParseError:
                stats["parse_errors"] += 1
                continue

            stats["files_processed"] += 1
            for word_el in root.iter("word"):
                form_beta = word_el.get("form")
                if not form_beta:
                    continue
                stats["words_total"] += 1

                # Convert Beta Code -> Unicode NFC (grave -> acute for dictionary canonical form)
                form_uni = beta_cache.get(form_beta)
                if form_uni is None:
                    converted = beta_to_unicode(form_beta, grave_to_acute=True)
                    # Strip stray trailing elision apostrophe or punctuation
                    converted = converted.strip("'")
                    form_uni = converted
                    beta_cache[form_beta] = form_uni

                if not form_uni or not GREEK_WORD_RE.match(form_uni):
                    stats["words_skipped_non_greek"] += 1
                    continue

                lemmas = word_el.findall("lemma")
                if not lemmas:
                    stats["words_no_lemma"] += 1
                    continue

                is_unambiguous = len(lemmas) == 1
                for lemma_el in lemmas:
                    d_id = lemma_el.get("id") or ""
                    entry = lemma_el.get("entry") or ""
                    pos = lemma_el.get("POS") or ""
                    if not entry:
                        continue
                    analyses = lemma_el.findall("analysis")
                    if analyses:
                        for an_el in analyses:
                            morph = an_el.get("morph") or ""
                            key = (form_uni, d_id, entry, pos, morph)
                            total_counts[key] += 1
                            if is_unambiguous:
                                unambig_counts[key] += 1
                    else:
                        key = (form_uni, d_id, entry, pos, "")
                        total_counts[key] += 1
                        if is_unambiguous:
                            unambig_counts[key] += 1

            if idx % 200 == 0 or idx == len(xml_names):
                elapsed = time.monotonic() - t0
                print(
                    f"[{idx}/{len(xml_names)}] {elapsed:.1f}s | "
                    f"tokens={stats['words_total']:,} | unique_tuples={len(total_counts):,}",
                    flush=True,
                )

    return stats, total_counts, unambig_counts, {"unique_beta_forms": len(beta_cache)}


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Build Dumčius–Diorisis morphological SQLite database."
    )
    parser.add_argument(
        "--diorisis",
        type=Path,
        default=Path("pipelines/data/Diorisis.zip"),
        help="Path to Diorisis.zip from Figshare",
    )
    parser.add_argument(
        "--dict",
        type=Path,
        default=Path("public/data/ekalba_gr_lt_minimal.json.gz"),
        help="Path to ekalba_gr_lt_minimal.json(.gz)",
    )
    parser.add_argument(
        "--out-db",
        type=Path,
        default=Path("pipelines/data/diorisis_dumcius_morph.sqlite"),
        help="Output SQLite database path",
    )
    parser.add_argument(
        "--out-report",
        type=Path,
        default=Path("pipelines/data/diorisis_alignment_report.json"),
        help="Output JSON alignment report path",
    )
    parser.add_argument(
        "--overrides",
        type=Path,
        default=Path("pipelines/diorisis_overrides.json"),
        help="Optional JSON file mapping Diorisis lemma -> Dumčius article_id (or null to exclude)",
    )
    parser.add_argument(
        "--max-files",
        type=int,
        default=None,
        help="Optional limit on number of XML files (for quick smoke tests)",
    )
    args = parser.parse_args()

    t_start = time.monotonic()
    if args.dict.suffix == ".gz":
        with gzip.open(args.dict, "rt", encoding="utf-8") as f:
            words = json.load(f)
    else:
        with args.dict.open("r", encoding="utf-8") as f:
            words = json.load(f)

    overrides: dict[str, int] = {}
    if args.overrides and args.overrides.exists():
        overrides = json.loads(args.overrides.read_text(encoding="utf-8"))

    lookups = build_dumcius_lookups(words)
    stats, total_counts, unambig_counts, extra = extract_diorisis(
        args.diorisis, max_files=args.max_files
    )

    conn = init_sqlite(args.out_db)
    conn.executemany(
        "INSERT INTO dumcius_articles (article_id, headword, plain, pos_hint) VALUES (?, ?, ?, ?)",
        [
            (i, w["headword"], normalize_greek_plain(TAG_RE.sub("", w["headword"])), lookups["pos_hints"][i])
            for i, w in enumerate(words)
        ],
    )

    # Deduplicate lemmas by (diorisis_id, entry, pos)
    lemma_id_map: dict[tuple[str, str, str], int] = {}
    lemma_token_totals: Counter[tuple[str, str, str]] = Counter()
    for (_form, d_id, entry, pos, _morph), count in total_counts.items():
        lemma_token_totals[(d_id, entry, pos)] += count

    align_method_counts: Counter[str] = Counter()
    lemma_rows: list[tuple[Any, ...]] = []
    unmatched_lemmas: list[tuple[int, str, str]] = []
    ambiguous_lemmas: list[tuple[int, str, str, str]] = []

    for next_id, ((d_id, entry, pos), tok_total) in enumerate(lemma_token_totals.items(), 1):
        lemma_id_map[(d_id, entry, pos)] = next_id
        article_id, method, note = align_lemma(entry, pos, lookups, overrides)
        align_method_counts[method] += 1
        cleaned = clean_lemma_text(entry)
        plain = normalize_greek_plain(cleaned)
        lemma_rows.append(
            (next_id, d_id, entry, cleaned, plain, pos, tok_total, article_id, method, note)
        )
        if method == "unmatched":
            unmatched_lemmas.append((tok_total, entry, pos))
        elif method == "ambiguous":
            ambiguous_lemmas.append((tok_total, entry, pos, note))

    conn.executemany(
        """
        INSERT INTO diorisis_lemmas
            (id, diorisis_id, entry, entry_clean, entry_plain, pos, token_count, article_id, align_method, align_note)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        lemma_rows,
    )

    # Insert unique forms with encoded 3-u8 diacritic bytes
    form_id_map: dict[str, int] = {}
    form_rows: list[tuple[Any, ...]] = []
    for form_uni, _d_id, _entry, _pos, _morph in total_counts:
        if form_uni not in form_id_map:
            fid = len(form_id_map) + 1
            form_id_map[form_uni] = fid
            f_plain, f_dia = encode_diacritics(form_uni)
            form_rows.append(
                (fid, form_uni, f_plain, f_dia.breath, f_dia.accent, f_dia.iota, int(f_dia.overflow))
            )
    conn.executemany(
        """
        INSERT INTO forms (id, form_unicode, form_plain, breath, accent, iota, overflow)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        form_rows,
    )

    # Insert unique morph tags
    morph_id_map: dict[str, int] = {}
    morph_rows: list[tuple[int, str]] = []
    for _form, _d_id, _entry, _pos, morph in total_counts:
        if morph not in morph_id_map:
            mid = len(morph_id_map) + 1
            morph_id_map[morph] = mid
            morph_rows.append((mid, morph))
    conn.executemany("INSERT INTO morph_tags (id, morph) VALUES (?, ?)", morph_rows)

    # Insert form_lemmas postings
    posting_rows = [
        (
            form_id_map[form_uni],
            lemma_id_map[(d_id, entry, pos)],
            morph_id_map[morph],
            count,
            unambig_counts[(form_uni, d_id, entry, pos, morph)],
        )
        for (form_uni, d_id, entry, pos, morph), count in total_counts.items()
    ]
    conn.executemany(
        """
        INSERT INTO form_lemmas (form_id, diorisis_lemma_id, morph_id, token_count, unambiguous_count)
        VALUES (?, ?, ?, ?, ?)
        """,
        posting_rows,
    )

    # Coverage stats from SQLite
    aligned_articles = conn.execute(
        "SELECT COUNT(DISTINCT article_id) FROM diorisis_lemmas WHERE article_id IS NOT NULL"
    ).fetchone()[0]
    aligned_forms = conn.execute(
        "SELECT COUNT(DISTINCT form_id) FROM form_lemmas fl JOIN diorisis_lemmas dl ON dl.id = fl.diorisis_lemma_id WHERE dl.article_id IS NOT NULL"
    ).fetchone()[0]
    aligned_postings = conn.execute(
        "SELECT COUNT(*) FROM form_lemmas fl JOIN diorisis_lemmas dl ON dl.id = fl.diorisis_lemma_id WHERE dl.article_id IS NOT NULL"
    ).fetchone()[0]
    aligned_tokens = conn.execute(
        "SELECT COALESCE(SUM(fl.token_count), 0) FROM form_lemmas fl JOIN diorisis_lemmas dl ON dl.id = fl.diorisis_lemma_id WHERE dl.article_id IS NOT NULL"
    ).fetchone()[0]

    unmatched_lemmas.sort(reverse=True)
    ambiguous_lemmas.sort(reverse=True)

    report = {
        "source": "Diorisis Ancient Greek Corpus (Figshare doi:10.6084/m9.figshare.6187256, CC BY 4.0)",
        "elapsed_seconds": round(time.monotonic() - t_start, 2),
        "extraction": {**stats, **extra},
        "dumcius_articles_total": len(words),
        "dumcius_articles_with_diorisis_forms": aligned_articles,
        "dumcius_article_coverage_pct": round(100.0 * aligned_articles / max(1, len(words)), 2),
        "diorisis_unique_lemmas": len(lemma_id_map),
        "diorisis_unique_forms": len(form_id_map),
        "diorisis_unique_morph_tags": len(morph_id_map),
        "diorisis_unique_postings": len(posting_rows),
        "aligned_unique_forms": aligned_forms,
        "aligned_unique_postings": aligned_postings,
        "aligned_token_sum": aligned_tokens,
        "alignment_methods": dict(align_method_counts),
        "top_30_unmatched_lemmas": [
            {"token_count": c, "entry": e, "pos": p} for c, e, p in unmatched_lemmas[:30]
        ],
        "top_30_ambiguous_lemmas": [
            {"token_count": c, "entry": e, "pos": p, "note": n}
            for c, e, p, n in ambiguous_lemmas[:30]
        ],
    }

    conn.executemany(
        "INSERT INTO meta (key, value) VALUES (?, ?)",
        [
            ("source", report["source"]),
            ("dumcius_articles_total", str(len(words))),
            ("aligned_articles", str(aligned_articles)),
            ("aligned_unique_forms", str(aligned_forms)),
            ("aligned_unique_postings", str(aligned_postings)),
        ],
    )
    conn.commit()
    conn.close()

    args.out_report.parent.mkdir(parents=True, exist_ok=True)
    args.out_report.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

    db_mb = args.out_db.stat().st_size / (1024 * 1024)
    print(f"\nWrote SQLite DB: {args.out_db} ({db_mb:.1f} MiB)")
    print(f"Wrote report:    {args.out_report}")
    print(
        f"Dumčius coverage: {aligned_articles:,}/{len(words):,} articles "
        f"({report['dumcius_article_coverage_pct']}%)"
    )
    print(f"Aligned unique forms: {aligned_forms:,} | postings: {aligned_postings:,}")
    print("Alignment methods:", dict(align_method_counts))


if __name__ == "__main__":
    main()
