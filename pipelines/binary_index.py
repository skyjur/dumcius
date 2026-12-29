#!/usr/bin/env python3
"""
DMIX v1 binary prefix index encoder for Ancient Greek (Dumčius).

Inspired by kuzavinis's KZIX v2 format: a single immutable, little-endian
binary file with a sparse checkpoint table, UTF-8 sorted word stream,
9-byte analysis records (including three separate uint8 diacritic slots:
breath, accent, iota), and an interned Ancient Greek grammar bitmask table.

Stdlib-only; safe to import from any offline morphology pipeline.
"""

from __future__ import annotations

import shutil
import struct
import tempfile
import unicodedata
from dataclasses import dataclass
from typing import BinaryIO, Iterable, Mapping, Sequence

MAGIC = b"DMIX"
VERSION = 1
CHECKPOINT_STRIDE = 32

# Header: magic(4), version(H), header_size(H),
#         file_size(I), article_count(I), word_count(I), analysis_count(I),
#         grammar_count(I), checkpoint_stride(I), checkpoint_count(I),
#         checkpoint_offset(I), words_offset(I), grammar_offset(I),
#         article_identity(32s), reserved0(I), reserved1(I)
HEADER = struct.Struct("<4sHHIIIIIIIIII32sII")
HEADER_SIZE = HEADER.size  # 88 bytes

WORD_HEADER = struct.Struct("<BH")      # key_len(u8), analysis_count(u16)
ANALYSIS = struct.Struct("<HHBBBBB")    # article_id(u16), grammar_id(u16), source(u8), flags(u8), breath(u8), accent(u8), iota(u8)
GRAMMAR = struct.Struct("<HHBBBBBBBBBB")  # 14 bytes: 2 x u16 + 10 x u8

SOURCES: dict[str, int] = {
    "ekalba": 1 << 0,
    "wiktextract": 1 << 1,
    "morpheus": 1 << 2,
    "unimorph": 1 << 3,
    "corpus": 1 << 4,
}
SOURCE_MASK = sum(SOURCES.values())

FLAG_HEADWORD = 1 << 0
FLAG_DERIVED = 1 << 1
FLAG_EXTERNAL = 1 << 2
FLAG_ALIAS = 1 << 3
FLAG_OVERFLOW = 1 << 4
FLAG_MASK = FLAG_HEADWORD | FLAG_DERIVED | FLAG_EXTERNAL | FLAG_ALIAS | FLAG_OVERFLOW

# Combining marks encoded in the three u8 diacritic slots
SMOOTH_BREATH = "\u0313"
ROUGH_BREATH = "\u0314"
ACUTE = "\u0301"
GRAVE = "\u0300"
CIRCUMFLEX = "\u0342"
IOTA_SUB = "\u0345"

POS = (
    "NOUN", "PROPN", "VERB", "AUX", "PARTICIPLE", "ADJ", "ADV", "PRON",
    "NUM", "ADP", "CONJ", "CCONJ", "SCONJ", "INTJ", "PART", "DET",
)

GRAMMAR_FIELDS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("pos", POS),
    ("surface_pos", POS),
    ("case", ("nominative", "genitive", "dative", "accusative", "vocative")),
    ("number", ("singular", "dual", "plural")),
    ("gender", ("masculine", "feminine", "neuter")),
    ("person", ("1", "2", "3")),
    ("tense", ("present", "imperfect", "future", "aorist", "perfect", "pluperfect", "future_perfect")),
    ("mood", ("indicative", "subjunctive", "optative", "imperative")),
    ("voice", ("active", "middle", "passive", "mediopassive")),
    ("verb_form", ("finite", "infinitive", "participle", "verbal_adjective")),
    ("degree", ("positive", "comparative", "superlative")),
    ("dialect", ("attic", "ionic", "doric", "aeolic", "epic", "koine")),
)

Grammar = Mapping[str, str | Sequence[str]]


@dataclass(frozen=True)
class Diacritics:
    """Three separate uint8 diacritic slots (1-based pos, 0 = absent)."""

    breath: int = 0
    accent: int = 0
    iota: int = 0
    overflow: bool = False


@dataclass(frozen=True)
class Analysis:
    article_id: int
    grammar: Grammar = None  # type: ignore[assignment]
    source_mask: int = 0
    flags: int = 0
    breath: int = 0
    accent: int = 0
    iota: int = 0


@dataclass(frozen=True)
class WordRecord:
    word: str
    analyses: Sequence[Analysis]


def normalize_greek_plain(text: str) -> str:
    """Strip combining diacritics (U+0300-U+036F), lowercase, NFC, trim."""
    nfd = unicodedata.normalize("NFD", text.strip())
    stripped = "".join(ch for ch in nfd if not (0x0300 <= ord(ch) <= 0x036F))
    return unicodedata.normalize("NFC", stripped).lower()


def encode_diacritics(text: str) -> tuple[str, Diacritics]:
    """Extract normalized plain Greek key and 3 u8 diacritic bytes.

    Each u8 uses 0 to represent absence and 1..31 for 1-based base character
    position:
      - breath: (pos & 0x1F) | (type << 5), type 0=smooth, 1=rough
      - accent: (pos & 0x1F) | (type << 5), type 0=acute, 1=grave, 2=circumflex
      - iota:   pos (1..31)

    Diaeresis (U+0308) and other combining marks are ignored for search.
    If a word has >1 breath/accent/iota or position >31, overflow=True.
    """
    nfd = unicodedata.normalize("NFD", text.strip().lower())
    plain_chars: list[str] = []
    breath = 0
    accent = 0
    iota = 0
    overflow = False

    for ch in nfd:
        code = ord(ch)
        if 0x0300 <= code <= 0x036F:
            if not plain_chars:
                continue
            pos = len(plain_chars)  # 1-based
            if ch == SMOOTH_BREATH or ch == ROUGH_BREATH:
                if pos > 31 or breath != 0:
                    overflow = True
                else:
                    btype = 1 if ch == ROUGH_BREATH else 0
                    breath = pos | (btype << 5)
            elif ch == ACUTE or ch == GRAVE or ch == CIRCUMFLEX:
                if pos > 31 or accent != 0:
                    overflow = True
                else:
                    atype = 2 if ch == CIRCUMFLEX else (1 if ch == GRAVE else 0)
                    accent = pos | (atype << 5)
            elif ch == IOTA_SUB:
                if pos > 31 or iota != 0:
                    overflow = True
                else:
                    iota = pos
        else:
            plain_chars.append(ch)

    plain = unicodedata.normalize("NFC", "".join(plain_chars))
    return plain, Diacritics(breath=breath, accent=accent, iota=iota, overflow=overflow)


def require_uint(value: int, bits: int, label: str) -> int:
    if type(value) is not int or not (0 <= value < (1 << bits)):
        raise ValueError(f"{label} does not fit uint{bits}: {value!r}")
    return value


def grammar_bytes(grammar: Grammar | None) -> bytes:
    if not grammar:
        return bytes(GRAMMAR.size)
    allowed = {key for key, _ in GRAMMAR_FIELDS}
    extra = set(grammar) - allowed
    if extra:
        raise ValueError(f"Unknown grammar fields: {extra}")
    values: list[int] = []
    for key, options in GRAMMAR_FIELDS:
        raw = grammar.get(key, ())
        choices = (raw,) if isinstance(raw, str) else raw
        mask = 0
        for choice in choices:
            if choice not in options:
                raise ValueError(f"Unknown {key}: {choice!r}")
            mask |= 1 << options.index(choice)
        values.append(mask)
    return GRAMMAR.pack(*values)


def word_bytes(word: str) -> bytes:
    raw = word.encode("utf-8")
    if not raw or len(raw) > 255:
        raise ValueError(f"Word UTF-8 length must be 1..255 bytes: {word!r}")
    return raw


def table_id(table: dict[bytes, int], record: bytes, limit: int, label: str) -> int:
    if record not in table:
        if len(table) >= limit:
            raise ValueError(f"Too many {label} records")
        table[record] = len(table)
    return table[record]


def encode_analysis(
    analysis: Analysis,
    article_count: int,
    grammars: dict[bytes, int],
) -> bytes:
    article_id = require_uint(analysis.article_id, 16, "article ID")
    if article_id >= article_count:
        raise ValueError(f"Unknown article ID {article_id}")
    source_mask = require_uint(analysis.source_mask, 8, "source mask")
    flags = require_uint(analysis.flags, 8, "flags")
    if source_mask & ~SOURCE_MASK:
        raise ValueError(f"Unknown source bits: {source_mask:#x}")
    if flags & ~FLAG_MASK:
        raise ValueError(f"Unknown flag bits: {flags:#x}")
    breath = require_uint(analysis.breath, 8, "breath")
    accent = require_uint(analysis.accent, 8, "accent")
    iota = require_uint(analysis.iota, 8, "iota")
    if breath & 0xC0:
        raise ValueError(f"Reserved breath bits set: {breath:#x}")
    if (accent & 0x80) or ((accent >> 5) == 3):
        raise ValueError(f"Reserved accent bits set: {accent:#x}")
    if iota & 0xE0:
        raise ValueError(f"Reserved iota bits set: {iota:#x}")
    grammar_id = table_id(grammars, grammar_bytes(analysis.grammar), 65536, "grammar")
    return ANALYSIS.pack(article_id, grammar_id, source_mask, flags, breath, accent, iota)


def write_index(
    records: Iterable[WordRecord],
    output: BinaryIO,
    *,
    article_count: int,
    article_identity: bytes = bytes(32),
    checkpoint_stride: int = CHECKPOINT_STRIDE,
) -> dict[str, int]:
    """Compile sorted WordRecord items into a DMIX v1 binary stream."""
    if type(article_count) is not int or not (0 <= article_count <= 65536):
        raise ValueError("Article count exceeds uint16 ID space")
    if len(article_identity) != 32:
        raise ValueError("Article identity must be 32 bytes")
    require_uint(checkpoint_stride, 32, "checkpoint stride")
    if checkpoint_stride == 0:
        raise ValueError("Checkpoint stride must be positive")

    grammars: dict[bytes, int] = {bytes(GRAMMAR.size): 0}
    checkpoints: list[int] = []
    previous = b""
    words = 0
    analyses = 0

    with tempfile.SpooledTemporaryFile(max_size=8 * 1024 * 1024) as stream:
        for record in records:
            key = word_bytes(record.word)
            if key <= previous:
                raise ValueError(f"Words must be unique and strictly UTF-8 sorted: {record.word!r}")
            count = require_uint(len(record.analyses), 16, "analysis count per word")
            if count == 0:
                raise ValueError(f"Word has no analyses: {record.word!r}")
            if words % checkpoint_stride == 0:
                checkpoints.append(stream.tell())
            stream.write(WORD_HEADER.pack(len(key), count))
            stream.write(key)
            for analysis in record.analyses:
                stream.write(encode_analysis(analysis, article_count, grammars))
            previous = key
            words += 1
            analyses += count

        checkpoint_offset = HEADER_SIZE
        words_offset = checkpoint_offset + 4 * len(checkpoints)
        grammar_offset = words_offset + stream.tell()
        file_size = grammar_offset + GRAMMAR.size * len(grammars)

        header_fields = (
            file_size,
            article_count,
            words,
            analyses,
            len(grammars),
            checkpoint_stride,
            len(checkpoints),
            checkpoint_offset,
            words_offset,
            grammar_offset,
        )
        for value in header_fields:
            require_uint(value, 32, "header field")

        output.write(HEADER.pack(MAGIC, VERSION, HEADER_SIZE, *header_fields, article_identity, 0, 0))
        for rel_offset in checkpoints:
            output.write(struct.pack("<I", words_offset + rel_offset))
        stream.seek(0)
        shutil.copyfileobj(stream, output)
        for row in grammars:
            output.write(row)

    return {
        "bytes": file_size,
        "articles": article_count,
        "words": words,
        "analyses": analyses,
        "grammar_entries": len(grammars),
        "checkpoints": len(checkpoints),
    }
