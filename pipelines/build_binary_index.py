#!/usr/bin/env python3
"""
Compile ekalba_gr_lt_minimal.json(.gz) into the compact DMIX v1 binary
prefix index (public/data/ekalba_gr_lt_index.bin.gz).
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import re
import sqlite3
from collections import defaultdict
from pathlib import Path
from typing import Any

from binary_index import (
    FLAG_DERIVED,
    FLAG_EXTERNAL,
    FLAG_HEADWORD,
    FLAG_OVERFLOW,
    SOURCES,
    Analysis,
    WordRecord,
    encode_diacritics,
    write_index,
)
from diorisis_morph import merge_grammars, parse_diorisis_morph

ARTICLES = {"ὁ", "ἡ", "τό", "οἱ", "αἱ", "τά", "τοῦ", "τῆς", "τῶν"}
ACRONYM_RE = re.compile(r"<acronym[^>]*>.*?</acronym>", re.IGNORECASE)
TAG_RE = re.compile(r"<[^>]+>")
GREEK_TOKEN_RE = re.compile(r"[\u0370-\u03FF\u1F00-\u1FFF]+")


def extract_grammar_forms(grammar_html: str) -> list[str]:
    if not grammar_html:
        return []
    without_acronyms = ACRONYM_RE.sub(" ", grammar_html)
    without_tags = TAG_RE.sub(" ", without_acronyms)
    seen: set[str] = set()
    forms: list[str] = []
    for token in GREEK_TOKEN_RE.findall(without_tags):
        if token in ARTICLES:
            continue
        if token not in seen:
            seen.add(token)
            forms.append(token)
    return forms


def build_records(
    words: list[dict[str, Any]],
    morph_db: Path | None = None,
    min_tokens: int = 1,
) -> list[WordRecord]:
    buckets: dict[str, list[Analysis]] = defaultdict(list)
    seen_postings: dict[str, set[tuple[int, int, int, int, int, int]]] = defaultdict(set)
    has_precomputed_forms = any("forms" in w for w in words)
    source = SOURCES["ekalba"]

    for item_id, word in enumerate(words):
        headword = word["headword"]
        hw_plain, hw_dia = encode_diacritics(headword)
        if hw_plain and len(hw_plain.encode("utf-8")) <= 255:
            hw_flags = FLAG_HEADWORD | (FLAG_OVERFLOW if hw_dia.overflow else 0)
            key = (item_id, hw_flags, hw_dia.breath, hw_dia.accent, hw_dia.iota, 0)
            if key not in seen_postings[hw_plain]:
                seen_postings[hw_plain].add(key)
                buckets[hw_plain].append(
                    Analysis(
                        article_id=item_id,
                        grammar={},
                        source_mask=source,
                        flags=hw_flags,
                        breath=hw_dia.breath,
                        accent=hw_dia.accent,
                        iota=hw_dia.iota,
                    )
                )

        if has_precomputed_forms:
            raw_forms = word.get("forms", [])
        else:
            raw_forms = [
                form
                for entry in word.get("entries", [])
                if entry.get("grammar")
                for form in extract_grammar_forms(entry["grammar"])
            ]

        for form in raw_forms:
            f_plain, f_dia = encode_diacritics(form)
            if not f_plain or len(f_plain.encode("utf-8")) > 255:
                continue
            f_flags = FLAG_DERIVED | (FLAG_OVERFLOW if f_dia.overflow else 0)
            key = (item_id, f_flags, f_dia.breath, f_dia.accent, f_dia.iota, 1)
            if key in seen_postings[f_plain]:
                continue
            seen_postings[f_plain].add(key)
            buckets[f_plain].append(
                Analysis(
                    article_id=item_id,
                    grammar={},
                    source_mask=source,
                    flags=f_flags,
                    breath=f_dia.breath,
                    accent=f_dia.accent,
                    iota=f_dia.iota,
                )
            )

    if morph_db is not None and morph_db.exists():
        _merge_diorisis_db(words, morph_db, buckets, min_tokens=min_tokens)

    # Sort strictly by UTF-8 byte order; keep headword postings first per key
    records: list[WordRecord] = []
    for plain in sorted(buckets.keys(), key=lambda s: s.encode("utf-8")):
        postings = sorted(
            buckets[plain],
            key=lambda a: (0 if (a.flags & FLAG_HEADWORD) else 1, a.article_id),
        )
        records.append(WordRecord(word=plain, analyses=postings))
    return records


VERB_HINT_RE = re.compile(r"(?:aor\.|fut\.|perf\.|imperf\.|praes\.|pass\.|dep\.|med\.-pass\.)")
NOUN_ARTICLE_RE = re.compile(r"(?:^|[\s,(])(ὁ|ἡ|τό|οἱ|αἱ|τά)(?:$|[\s,.;)])")
ADJ_HINT_RE = re.compile(r"(-α,\s*-ον|-η,\s*-ον|,\s*-ον|-ος,\s*-ον|\b[αᾱη],?\s+ον\b|adi\.)")


def is_pure_noun(word: dict[str, Any]) -> bool:
    """Return True if Dumčius marks this word with a noun article and no adjective endings."""
    entries = word.get("entries", [])
    if not entries:
        return False
    has_noun_article = False
    for e in entries:
        g_txt = TAG_RE.sub(" ", e.get("grammar", ""))
        if ADJ_HINT_RE.search(g_txt):
            return False
        if NOUN_ARTICLE_RE.search(g_txt):
            has_noun_article = True
    return has_noun_article


def _merge_diorisis_db(
    words: list[dict[str, Any]],
    morph_db: Path,
    buckets: dict[str, list[Analysis]],
    *,
    min_tokens: int = 1,
) -> None:
    """Merge aligned Diorisis postings (with parsed grammar bitmasks) into buckets."""
    conn = sqlite3.connect(morph_db)

    # Precompute which Diorisis lemma_ids have single-gender or masc/fem-only forms
    # (safe to relabel Diorisis's mislabeled POS="adjective" -> "noun" when Dumčius is a pure noun).
    pure_noun_cache: dict[int, bool] = {}
    lemma_genders: dict[int, set[str]] = defaultdict(set)
    for lid, morph in conn.execute(
        """
        SELECT DISTINCT fl.diorisis_lemma_id, mt.morph
        FROM form_lemmas fl
        JOIN diorisis_lemmas dl ON dl.id = fl.diorisis_lemma_id
        JOIN morph_tags mt ON mt.id = fl.morph_id
        WHERE dl.article_id IS NOT NULL AND dl.pos = 'adjective'
        """
    ):
        for g in ("masc", "fem", "neut"):
            if g in morph:
                lemma_genders[lid].add(g)

    def should_relabel_to_noun(lid: int, aid: int, pos: str) -> bool:
        if pos != "adjective":
            return False
        pn = pure_noun_cache.get(lid)
        if pn is not None:
            return pn
        genders = lemma_genders.get(lid, set())
        # Never relabel if neuter appears together with masc/fem (likely a 3-gender adjective)
        gender_ok = bool(genders) and (
            genders <= {"masc", "fem"} or genders == {"neut"}
        )
        ok = gender_ok and aid < len(words) and is_pure_noun(words[aid])
        pure_noun_cache[lid] = ok
        return ok

    # Track total occurrences and per-morph grammar dicts for each (plain, aid, breath, accent, iota, overflow)
    grouped: dict[tuple[str, int, int, int, int, int], list[tuple[int, dict[str, list[str]]]]] = defaultdict(list)
    totals: dict[tuple[str, int, int, int, int, int], int] = defaultdict(int)
    morph_cache: dict[tuple[str, str], dict[str, list[str]]] = {}
    relabeled_lemmas: set[int] = set()

    cur = conn.execute(
        """
        SELECT f.form_plain, dl.article_id, f.breath, f.accent, f.iota, f.overflow,
               dl.id, dl.pos, mt.morph, SUM(fl.token_count) AS tc
        FROM form_lemmas fl
        JOIN forms f ON f.id = fl.form_id
        JOIN diorisis_lemmas dl ON dl.id = fl.diorisis_lemma_id
        JOIN morph_tags mt ON mt.id = fl.morph_id
        WHERE dl.article_id IS NOT NULL
        GROUP BY f.form_plain, dl.article_id, f.breath, f.accent, f.iota, f.overflow, dl.id, dl.pos, mt.morph
        """
    )
    for f_plain, aid, breath, accent, iota, overflow, lid, pos, morph, tc in cur:
        if not f_plain or len(f_plain.encode("utf-8")) > 255:
            continue
        effective_pos = "noun" if should_relabel_to_noun(lid, aid, pos) else pos
        if effective_pos != pos:
            relabeled_lemmas.add(lid)
        cache_key = (effective_pos, morph)
        g = morph_cache.get(cache_key)
        if g is None:
            g = parse_diorisis_morph(effective_pos, morph)
            morph_cache[cache_key] = g
        group_key = (f_plain, aid, breath, accent, iota, overflow)
        grouped[group_key].append((tc, g))
        totals[group_key] += tc
    conn.close()
    if relabeled_lemmas:
        print(f"Relabeled {len(relabeled_lemmas)} pure-noun Diorisis lemmas from adjective -> noun")

    corpus_source = SOURCES["corpus"]

    # Map existing postings by (plain, article_id, breath, accent, iota) so we enrich them with grammar instead of duplicating
    existing_idx: dict[tuple[str, int, int, int, int], int] = {}
    for plain, postings in buckets.items():
        for i, a in enumerate(postings):
            existing_idx[(plain, a.article_id, a.breath, a.accent, a.iota)] = i

    for group_key, items in grouped.items():
        f_plain, aid, breath, accent, iota, overflow = group_key
        total_tc = totals[group_key]
        if total_tc < min_tokens:
            continue

        # Keep dominant analyses (>= 5% of total occurrences for this form+lemma, or top 1)
        # so ultra-rare dialect syncretisms (e.g. Doric sg. on τῶν ×6 vs pl. ×304,000) don't clutter UI
        items.sort(key=lambda x: x[0], reverse=True)
        kept_grammars = [g for tc, g in items if tc * 20 >= total_tc] or [items[0][1]]
        merged_grammar = merge_grammars(kept_grammars)

        ek = (f_plain, aid, breath, accent, iota)
        if ek in existing_idx:
            pos_i = existing_idx[ek]
            old = buckets[f_plain][pos_i]
            buckets[f_plain][pos_i] = Analysis(
                article_id=old.article_id,
                grammar=merged_grammar,
                source_mask=old.source_mask | corpus_source,
                flags=old.flags,
                breath=old.breath,
                accent=old.accent,
                iota=old.iota,
            )
        else:
            flags = FLAG_EXTERNAL | (FLAG_OVERFLOW if overflow else 0)
            existing_idx[ek] = len(buckets[f_plain])
            buckets[f_plain].append(
                Analysis(
                    article_id=aid,
                    grammar=merged_grammar,
                    source_mask=corpus_source,
                    flags=flags,
                    breath=breath,
                    accent=accent,
                    iota=iota,
                )
            )


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Compile Dumčius dictionary into a DMIX v1 binary prefix index."
    )
    parser.add_argument(
        "--input",
        type=Path,
        default=Path("public/data/ekalba_gr_lt_minimal.json.gz"),
        help="Input minimal dictionary JSON or .json.gz",
    )
    parser.add_argument(
        "--morph-db",
        type=Path,
        default=None,
        help="Optional SQLite morphology DB from build_diorisis_db.py",
    )
    parser.add_argument(
        "--min-tokens",
        type=int,
        default=1,
        help="Minimum corpus token count to include a Diorisis form (default: 1)",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=Path("public/data/ekalba_gr_lt_index.bin.gz"),
        help="Output DMIX binary index .bin or .bin.gz",
    )
    args = parser.parse_args()

    if args.input.suffix == ".gz":
        with gzip.open(args.input, "rb") as f:
            raw_json = f.read()
    else:
        raw_json = args.input.read_bytes()

    identity = hashlib.sha256(raw_json).digest()
    words = json.loads(raw_json.decode("utf-8"))
    records = build_records(words, morph_db=args.morph_db, min_tokens=args.min_tokens)

    args.out.parent.mkdir(parents=True, exist_ok=True)
    if args.out.suffix == ".gz":
        with gzip.open(args.out, "wb", compresslevel=9) as f:
            summary = write_index(
                records,
                f,
                article_count=len(words),
                article_identity=identity,
            )
    else:
        with args.out.open("wb") as f:
            summary = write_index(
                records,
                f,
                article_count=len(words),
                article_identity=identity,
            )

    gz_bytes = args.out.stat().st_size
    print(
        f"DMIX v1 wrote {summary['words']} unique keys / "
        f"{summary['analyses']} postings ({summary['articles']} articles, "
        f"{summary['grammar_entries']} grammar rows, "
        f"{summary['checkpoints']} checkpoints) -> {args.out}: "
        f"{summary['bytes'] / 1024:.1f} KiB raw, {gz_bytes / 1024:.1f} KiB gz"
    )


if __name__ == "__main__":
    main()
