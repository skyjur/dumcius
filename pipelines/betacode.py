#!/usr/bin/env python3
"""Minimal, stdlib-only TLG/Perseus Beta Code to Unicode NFC Greek converter."""

from __future__ import annotations

import unicodedata

BETA_TO_GREEK: dict[str, str] = {
    "a": "α",
    "b": "β",
    "g": "γ",
    "d": "δ",
    "e": "ε",
    "z": "ζ",
    "h": "η",
    "q": "θ",
    "i": "ι",
    "k": "κ",
    "l": "λ",
    "m": "μ",
    "n": "ν",
    "c": "ξ",
    "o": "ο",
    "p": "π",
    "r": "ρ",
    "s": "σ",
    "t": "τ",
    "u": "υ",
    "f": "φ",
    "x": "χ",
    "y": "ψ",
    "w": "ω",
    "v": "ϝ",  # digamma
}

BETA_MARKS: dict[str, str] = {
    ")": "\u0313",  # smooth breathing
    "(": "\u0314",  # rough breathing
    "/": "\u0301",  # acute
    "\\": "\u0300",  # grave
    "=": "\u0342",  # circumflex
    "+": "\u0308",  # diaeresis
    "|": "\u0345",  # iota subscript
}

# Standard Unicode ordering of combining marks after a Greek vowel:
# diaeresis -> breathing -> accent -> iota subscript
MARK_ORDER: dict[str, int] = {
    "\u0308": 0,
    "\u0313": 1,
    "\u0314": 1,
    "\u0301": 2,
    "\u0300": 2,
    "\u0342": 2,
    "\u0345": 3,
}


def beta_to_unicode(beta: str, *, grave_to_acute: bool = False) -> str:
    """Convert Perseus/Diorisis Beta Code Greek string to Unicode NFC.

    Handles leading capitalization markers (``*a`` or ``*)/a`` -> ``Ἄ``),
    final sigma (``σ`` -> ``ς`` at word end unless medial ``s1``), and
    normalizes combining mark order to NFC.
    """
    if not beta:
        return ""

    out: list[tuple[str, list[str]]] = []
    i = 0
    n = len(beta)

    while i < n:
        ch = beta[i]
        if ch == "*":
            # Capital letter: marks may appear between '*' and the letter
            i += 1
            pending_marks: list[str] = []
            while i < n and beta[i] in BETA_MARKS:
                mark = BETA_MARKS[beta[i]]
                if grave_to_acute and mark == "\u0300":
                    mark = "\u0301"
                pending_marks.append(mark)
                i += 1
            if i < n:
                low = beta[i].lower()
                if low in BETA_TO_GREEK:
                    out.append((BETA_TO_GREEK[low].upper(), pending_marks))
                else:
                    out.append((beta[i], pending_marks))
                i += 1
            continue

        if ch in BETA_MARKS:
            mark = BETA_MARKS[ch]
            if grave_to_acute and mark == "\u0300":
                mark = "\u0301"
            if out:
                out[-1][1].append(mark)
            i += 1
            continue

        low = ch.lower()
        if low == "s":
            # Handle numeric sigma disambiguators in Beta Code (s1=medial, s2=final, s3=lunate)
            if i + 1 < n and beta[i + 1] in ("1", "2", "3"):
                code = beta[i + 1]
                out.append(("ς" if code == "2" else ("ϲ" if code == "3" else "σ"), []))
                i += 2
            else:
                out.append(("σ", []))
                i += 1
            continue

        if low in BETA_TO_GREEK:
            out.append((BETA_TO_GREEK[low], []))
        elif ch == "'":
            # Elision apostrophe
            out.append(("'", []))
        elif ch in ("_", "^"):
            # Macron/breve length markers in Beta Code: skip for dictionary search
            pass
        else:
            out.append((ch, []))
        i += 1

    # Convert word-final medial sigma to final sigma
    for idx, (base, _marks) in enumerate(out):
        if base == "σ":
            if idx == len(out) - 1:
                out[idx] = ("ς", _marks)
            else:
                next_base = out[idx + 1][0]
                if next_base in ("'", "-", " "):
                    out[idx] = ("ς", _marks)

    parts: list[str] = []
    for base, marks in out:
        if marks:
            marks_sorted = sorted(set(marks), key=lambda m: MARK_ORDER.get(m, 9))
            parts.append(base + "".join(marks_sorted))
        else:
            parts.append(base)
    return unicodedata.normalize("NFC", "".join(parts))
