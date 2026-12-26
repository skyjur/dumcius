#!/usr/bin/env python3
"""
Precompile the Greek Trie and diacritic bitmask search index from
ekalba_gr_lt_minimal.json(.gz) into ekalba_gr_lt_index.json(.gz)
so the PWA does zero index construction at startup.
"""

import argparse
import gzip
import json
import re
import unicodedata
from pathlib import Path
from typing import Any, Dict, List, Set, Tuple

ARTICLES: Set[str] = {'ὁ', 'ἡ', 'τό', 'οἱ', 'αἱ', 'τά', 'τοῦ', 'τῆς', 'τῶν'}

MARK_TO_BIT: Dict[str, int] = {
    '\u0313': 1 << 0,
    '\u0314': 1 << 1,
    '\u0301': 1 << 2,
    '\u0300': 1 << 3,
    '\u0342': 1 << 4,
    '\u0345': 1 << 5,
    '\u0308': 1 << 6,
}

ACRONYM_RE = re.compile(r'<acronym[^>]*>.*?</acronym>', re.IGNORECASE)
TAG_RE = re.compile(r'<[^>]+>')
GREEK_TOKEN_RE = re.compile(r'[\u0370-\u03FF\u1F00-\u1FFF]+')


def extract_grammar_forms(grammar_html: str) -> List[str]:
    if not grammar_html:
        return []
    without_acronyms = ACRONYM_RE.sub(' ', grammar_html)
    without_tags = TAG_RE.sub(' ', without_acronyms)
    seen: Set[str] = set()
    forms: List[str] = []
    for token in GREEK_TOKEN_RE.findall(without_tags):
        if token in ARTICLES:
            continue
        if token not in seen:
            seen.add(token)
            forms.append(token)
    return forms


def parse_plain_and_marks(text_lower: str) -> Tuple[str, List[int]]:
    nfd = unicodedata.normalize('NFD', text_lower)
    plain_chars: List[str] = []
    marks: List[int] = []
    for ch in nfd:
        code = ord(ch)
        if 0x0300 <= code <= 0x036F:
            if marks:
                marks[-1] |= MARK_TO_BIT.get(ch, 0)
        else:
            plain_chars.append(ch)
            marks.append(0)
    return ''.join(plain_chars), marks


class TrieNode:
    __slots__ = ('children', 'char_marks_mask', 'headword_item_ids', 'form_refs_flat')

    def __init__(self) -> None:
        self.children: Dict[str, TrieNode] = {}
        self.char_marks_mask: int = 0
        self.headword_item_ids: List[int] = []
        self.form_refs_flat: List[int] = []

    def to_compact(self) -> List[Any]:
        return [
            self.char_marks_mask,
            self.headword_item_ids,
            self.form_refs_flat,
            {ch: child.to_compact() for ch, child in self.children.items()},
        ]


def build_precompiled_index(words: List[Dict[str, Any]]) -> Dict[str, Any]:
    root = TrieNode()
    items: List[List[Any]] = []
    has_precomputed_forms = any('forms' in w for w in words)

    for item_id, word in enumerate(words):
        headword_lower = word['headword'].lower()
        parsed_plain, headword_marks = parse_plain_and_marks(headword_lower)
        plain_lower = word['plain'].lower() if word.get('plain') else parsed_plain

        form_set: Set[str] = set()
        forms_lower: List[str] = []
        forms_plain_lower: List[str] = []
        forms_marks: List[List[int]] = []

        if has_precomputed_forms:
            raw_forms = word.get('forms', [])
        else:
            raw_forms = [
                form
                for entry in word.get('entries', [])
                if entry.get('grammar')
                for form in extract_grammar_forms(entry['grammar'])
            ]

        for form in raw_forms:
            lower = form.lower()
            if lower not in form_set:
                form_set.add(lower)
                f_plain, f_marks = parse_plain_and_marks(lower)
                forms_lower.append(lower)
                forms_plain_lower.append(f_plain)
                forms_marks.append(f_marks)

        items.append([
            plain_lower,
            headword_marks,
            forms_lower,
            forms_plain_lower,
            forms_marks,
        ])

        node = root
        for i, ch in enumerate(plain_lower):
            child = node.children.get(ch)
            if child is None:
                child = TrieNode()
                node.children[ch] = child
            node = child
            if i < len(headword_marks):
                node.char_marks_mask |= headword_marks[i]
            node.headword_item_ids.append(item_id)

        for form_idx, form_plain in enumerate(forms_plain_lower):
            form_marks = forms_marks[form_idx]
            f_node = root
            for i, ch in enumerate(form_plain):
                child = f_node.children.get(ch)
                if child is None:
                    child = TrieNode()
                    f_node.children[ch] = child
                f_node = child
                if i < len(form_marks):
                    f_node.char_marks_mask |= form_marks[i]
                f_node.form_refs_flat.append(item_id)
                f_node.form_refs_flat.append(form_idx)

    return {
        'items': items,
        'trie': root.to_compact(),
    }


def main() -> None:
    parser = argparse.ArgumentParser(
        description='Precompile Greek search Trie and diacritic bitmask index.'
    )
    parser.add_argument(
        '--input',
        type=Path,
        default=Path('public/data/ekalba_gr_lt_minimal.json.gz'),
        help='Input minimal dictionary JSON or .json.gz',
    )
    parser.add_argument(
        '--out',
        type=Path,
        default=Path('public/data/ekalba_gr_lt_index.json.gz'),
        help='Output precompiled index JSON or .json.gz',
    )
    args = parser.parse_args()

    if args.input.suffix == '.gz':
        with gzip.open(args.input, 'rt', encoding='utf-8') as f:
            words = json.load(f)
    else:
        with args.input.open('r', encoding='utf-8') as f:
            words = json.load(f)

    precompiled = build_precompiled_index(words)
    payload = json.dumps(precompiled, ensure_ascii=False, separators=(',', ':'))

    args.out.parent.mkdir(parents=True, exist_ok=True)
    if args.out.suffix == '.gz':
        with gzip.open(args.out, 'wt', encoding='utf-8', compresslevel=9) as f:
            f.write(payload)
    else:
        args.out.write_text(payload, encoding='utf-8')

    size_kb = args.out.stat().st_size / 1024
    print(f'Wrote {len(words)} items to {args.out} ({size_kb:.1f} KiB)')


if __name__ == '__main__':
    main()
