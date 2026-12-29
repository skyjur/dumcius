#!/usr/bin/env python3
"""
Parse Diorisis POS and morphological tag strings into DMIX v1 grammar
bitmask dicts (matching pipelines/binary_index.py GRAMMAR_FIELDS).
"""

from __future__ import annotations

import re
from typing import Mapping, Sequence

POS_MAP: dict[str, str] = {
    "noun": "NOUN",
    "proper": "PROPN",
    "verb": "VERB",
    "adjective": "ADJ",
    "adj": "ADJ",
    "participle": "PARTICIPLE",
    "adverb": "ADV",
    "pronoun": "PRON",
    "numeral": "NUM",
    "preposition": "ADP",
    "conjunction": "CONJ",
    "interjection": "INTJ",
    "particle": "PART",
    "article": "DET",
}

CASE_MAP: dict[str, str] = {
    "nom": "nominative",
    "gen": "genitive",
    "dat": "dative",
    "acc": "accusative",
    "voc": "vocative",
}

NUMBER_MAP: dict[str, str] = {
    "sg": "singular",
    "dual": "dual",
    "pl": "plural",
}

GENDER_MAP: dict[str, str] = {
    "masc": "masculine",
    "fem": "feminine",
    "neut": "neuter",
}

PERSON_MAP: dict[str, str] = {
    "1st": "1",
    "2nd": "2",
    "3rd": "3",
}

TENSE_MAP: dict[str, str] = {
    "pres": "present",
    "imperf": "imperfect",
    "fut": "future",
    "aor": "aorist",
    "perf": "perfect",
    "plup": "pluperfect",
    "futperf": "future_perfect",
}

MOOD_MAP: dict[str, str] = {
    "ind": "indicative",
    "subj": "subjunctive",
    "opt": "optative",
    "imperat": "imperative",
}

VOICE_MAP: dict[str, str] = {
    "act": "active",
    "mid": "middle",
    "pass": "passive",
    "mp": "mediopassive",
}

DIALECT_SET: set[str] = {"attic", "ionic", "doric", "aeolic", "epic", "koine"}

PARENS_RE = re.compile(r"\(([^)]*)\)")


def _add(target: dict[str, set[str]], field: str, value: str) -> None:
    target.setdefault(field, set()).add(value)


def parse_diorisis_morph(diorisis_pos: str, morph: str) -> dict[str, list[str]]:
    """Parse a Diorisis ``(pos, morph)`` pair into a DMIX grammar dict."""
    out: dict[str, set[str]] = {}

    pos_norm = POS_MAP.get(diorisis_pos.strip().lower())
    if pos_norm:
        _add(out, "pos", pos_norm)

    if not morph:
        return {k: sorted(v) for k, v in out.items()}

    # Extract dialects from parenthesized groups, e.g. "(attic epic ionic)"
    for group in PARENS_RE.findall(morph):
        for tok in re.split(r"[\s,/]+", group.strip().lower()):
            if tok in DIALECT_SET:
                _add(out, "dialect", tok)

    # Remove parenthesized notes before reading morph tokens
    core = PARENS_RE.sub(" ", morph).lower()

    for raw_tok in core.split():
        # Split slash-joined syncretic values like "nom/voc/acc" or "masc/neut"
        subtokens = [t for t in raw_tok.split("/") if t]
        for tok in subtokens:
            if tok in CASE_MAP:
                _add(out, "case", CASE_MAP[tok])
            elif tok in NUMBER_MAP:
                _add(out, "number", NUMBER_MAP[tok])
            elif tok in GENDER_MAP:
                _add(out, "gender", GENDER_MAP[tok])
            elif tok in PERSON_MAP:
                _add(out, "person", PERSON_MAP[tok])
                _add(out, "verb_form", "finite")
            elif tok in TENSE_MAP:
                _add(out, "tense", TENSE_MAP[tok])
            elif tok in MOOD_MAP:
                _add(out, "mood", MOOD_MAP[tok])
                _add(out, "verb_form", "finite")
            elif tok == "inf":
                _add(out, "verb_form", "infinitive")
            elif tok == "part":
                _add(out, "verb_form", "participle")
            elif tok == "verbal_adj":
                _add(out, "verb_form", "verbal_adjective")
            elif tok in VOICE_MAP:
                _add(out, "voice", VOICE_MAP[tok])
            elif tok == "comp":
                _add(out, "degree", "comparative")
            elif tok == "superl":
                _add(out, "degree", "superlative")

    return {k: sorted(v) for k, v in out.items()}


def merge_grammars(
    grammars: Sequence[Mapping[str, Sequence[str]]],
) -> dict[str, list[str]]:
    """Union multiple DMIX grammar dicts into a single bitmask dict."""
    merged: dict[str, set[str]] = {}
    for g in grammars:
        for field, values in g.items():
            for v in values:
                merged.setdefault(field, set()).add(v)
    return {k: sorted(v) for k, v in merged.items()}
