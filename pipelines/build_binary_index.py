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
from collections import defaultdict
from pathlib import Path
from typing import Any

from binary_index import (
    FLAG_DERIVED,
    FLAG_HEADWORD,
    FLAG_OVERFLOW,
    SOURCES,
    Analysis,
    WordRecord,
    encode_diacritics,
    write_index,
)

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


def build_records(words: list[dict[str, Any]]) -> list[WordRecord]:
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
            # Deduplicate identical postings on the same plain key + article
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

    # Sort strictly by UTF-8 byte order; keep headword postings first per key
    records: list[WordRecord] = []
    for plain in sorted(buckets.keys(), key=lambda s: s.encode("utf-8")):
        postings = sorted(
            buckets[plain],
            key=lambda a: (0 if (a.flags & FLAG_HEADWORD) else 1, a.article_id),
        )
        records.append(WordRecord(word=plain, analyses=postings))
    return records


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
    records = build_records(words)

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
        f"{summary['checkpoints']} checkpoints) -> {args.out}: "
        f"{summary['bytes'] / 1024:.1f} KiB raw, {gz_bytes / 1024:.1f} KiB gz"
    )


if __name__ == "__main__":
    main()
