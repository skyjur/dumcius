#!/usr/bin/env python3
"""Unit tests for DMIX v1 binary prefix index encoder."""

import io
import struct
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

from binary_index import (  # noqa: E402
    ANALYSIS,
    FLAG_DERIVED,
    FLAG_HEADWORD,
    FLAG_OVERFLOW,
    HEADER,
    HEADER_SIZE,
    MAGIC,
    SOURCES,
    VERSION,
    WORD_HEADER,
    Analysis,
    WordRecord,
    encode_diacritics,
    write_index,
)


class TestBinaryIndex(unittest.TestCase):
    def test_encode_diacritics_slots(self) -> None:
        # ᾔδεσμαι: η at pos 1 has smooth breath (0), acute (0), iota subscript
        plain, dia = encode_diacritics("ᾔδεσμαι")
        self.assertEqual(plain, "ηδεσμαι")
        self.assertEqual(dia.breath, 1 | (0 << 5))
        self.assertEqual(dia.accent, 1 | (0 << 5))
        self.assertEqual(dia.iota, 1)
        self.assertFalse(dia.overflow)

        # ῲ: ω at pos 1 has no breathing, grave (1), iota subscript
        plain2, dia2 = encode_diacritics("ῲ")
        self.assertEqual(plain2, "ω")
        self.assertEqual(dia2.breath, 0)
        self.assertEqual(dia2.accent, 1 | (1 << 5))
        self.assertEqual(dia2.iota, 1)
        self.assertFalse(dia2.overflow)

        # ᾥ: ω at pos 1 has rough breath (1), acute (0), iota subscript
        plain2b, dia2b = encode_diacritics("ᾥ")
        self.assertEqual(plain2b, "ω")
        self.assertEqual(dia2b.breath, 1 | (1 << 5))
        self.assertEqual(dia2b.accent, 1 | (0 << 5))
        self.assertEqual(dia2b.iota, 1)
        self.assertFalse(dia2b.overflow)

        # λῦσαι: υ at pos 2 has circumflex (2)
        plain3, dia3 = encode_diacritics("λῦσαι")
        self.assertEqual(plain3, "λυσαι")
        self.assertEqual(dia3.breath, 0)
        self.assertEqual(dia3.accent, 2 | (2 << 5))
        self.assertEqual(dia3.iota, 0)
        self.assertFalse(dia3.overflow)

        # Diaeresis is ignored for search and does not trigger overflow
        plain4, dia4 = encode_diacritics("ἐδάϊξα")
        self.assertEqual(plain4, "εδαϊξα".replace("ϊ", "ι"))
        self.assertEqual(dia4.breath, 1 | (0 << 5))
        self.assertEqual(dia4.accent, 3 | (0 << 5))
        self.assertEqual(dia4.iota, 0)
        self.assertFalse(dia4.overflow)

        # Multiple accents trigger overflow
        _, dia5 = encode_diacritics("οἶκόνδε")
        self.assertTrue(dia5.overflow)

    def test_write_index_roundtrip(self) -> None:
        p1, d1 = encode_diacritics("λέγω")
        p2, d2 = encode_diacritics("λόγος")
        records = sorted(
            [
                WordRecord(
                    p1,
                    [
                        Analysis(
                            0,
                            {"pos": "VERB", "tense": "present", "mood": "indicative"},
                            SOURCES["ekalba"],
                            FLAG_HEADWORD,
                            d1.breath,
                            d1.accent,
                            d1.iota,
                        )
                    ],
                ),
                WordRecord(
                    p2,
                    [
                        Analysis(
                            1,
                            {"pos": "NOUN", "case": "nominative", "number": "singular", "gender": "masculine"},
                            SOURCES["ekalba"],
                            FLAG_HEADWORD,
                            d2.breath,
                            d2.accent,
                            d2.iota,
                        ),
                        Analysis(
                            0,
                            {},
                            SOURCES["ekalba"],
                            FLAG_DERIVED | FLAG_OVERFLOW,
                            0,
                            0,
                            0,
                        ),
                    ],
                ),
            ],
            key=lambda r: r.word.encode("utf-8"),
        )

        buf = io.BytesIO()
        summary = write_index(records, buf, article_count=2, checkpoint_stride=1)
        data = buf.getvalue()

        (
            magic,
            version,
            header_size,
            file_size,
            article_count,
            word_count,
            analysis_count,
            grammar_count,
            stride,
            cp_count,
            cp_off,
            words_off,
            grammar_off,
            identity,
            res0,
            res1,
        ) = HEADER.unpack_from(data, 0)

        self.assertEqual(magic, MAGIC)
        self.assertEqual(version, VERSION)
        self.assertEqual(header_size, HEADER_SIZE)
        self.assertEqual(file_size, len(data))
        self.assertEqual(article_count, 2)
        self.assertEqual(word_count, 2)
        self.assertEqual(analysis_count, 3)
        self.assertEqual(grammar_count, 3)  # row 0 = empty + 2 distinct grammars
        self.assertEqual(stride, 1)
        self.assertEqual(cp_count, 2)
        self.assertEqual(cp_off, HEADER_SIZE)
        self.assertEqual(identity, bytes(32))
        self.assertEqual((res0, res1), (0, 0))
        self.assertEqual(summary["bytes"], len(data))

        # Check first checkpoint word record
        first_off = struct.unpack_from("<I", data, cp_off)[0]
        self.assertEqual(first_off, words_off)
        key_len, count = WORD_HEADER.unpack_from(data, first_off)
        key = data[first_off + WORD_HEADER.size : first_off + WORD_HEADER.size + key_len].decode("utf-8")
        self.assertEqual(key, "λεγω")
        self.assertEqual(count, 1)
        article_id, grammar_id, source, flags, breath, accent, iota = ANALYSIS.unpack_from(
            data, first_off + WORD_HEADER.size + key_len
        )
        self.assertEqual((article_id, grammar_id, source, flags), (0, 1, SOURCES["ekalba"], FLAG_HEADWORD))
        self.assertEqual((breath, accent, iota), (0, 2 | (0 << 5), 0))
        self.assertLess(first_off, grammar_off)

    def test_rejects_unsorted_or_duplicate_words(self) -> None:
        r = WordRecord("λεγω", [Analysis(0, {}, SOURCES["ekalba"], FLAG_HEADWORD)])
        with self.assertRaises(ValueError):
            write_index([r, r], io.BytesIO(), article_count=1)


if __name__ == "__main__":
    unittest.main()
