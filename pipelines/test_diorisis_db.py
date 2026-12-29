#!/usr/bin/env python3
"""Unit tests for Beta Code conversion and Diorisis -> Dumčius alignment."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

from betacode import beta_to_unicode  # noqa: E402
from build_diorisis_db import align_lemma, build_dumcius_lookups  # noqa: E402


class TestBetaCode(unittest.TestCase):
    def test_basic_words_and_marks(self) -> None:
        self.assertEqual(beta_to_unicode("*sidw\\n", grave_to_acute=True), "Σιδών")
        self.assertEqual(beta_to_unicode("e)pi\\", grave_to_acute=True), "ἐπί")
        self.assertEqual(beta_to_unicode("qala/tth|"), "θαλάττῃ")
        self.assertEqual(beta_to_unicode("po/lis"), "πόλις")
        self.assertEqual(beta_to_unicode("*)assuri/wn"), "Ἀσσυρίων")
        self.assertEqual(beta_to_unicode("h("), "ἡ")
        self.assertEqual(beta_to_unicode("lu=sai"), "λῦσαι")
        self.assertEqual(beta_to_unicode("e)da/i+ca"), "ἐδάϊξα")


class TestAlignLemma(unittest.TestCase):
    def test_cascade_exact_lower_plain_pos_and_ambiguous(self) -> None:
        words = [
            {"headword": "Αἰών", "entries": [{"grammar": "ῶνος, ὁ"}]},
            {"headword": "αἰών", "entries": [{"grammar": "ῶνος, ὁ"}]},
            {"headword": "λέγω", "entries": [{"grammar": "fut. λέξω"}]},
            {"headword": "λέγος", "entries": [{"grammar": "ου, ὁ"}]},
        ]
        lookups = build_dumcius_lookups(words)

        # Exact polytonic + capitalization distinguishes Αἰών vs αἰών
        self.assertEqual(align_lemma("Αἰών", "proper", lookups)[0], 0)
        self.assertEqual(align_lemma("αἰών", "noun", lookups)[0], 1)

        # Trailing digits on Diorisis homonyms are stripped
        self.assertEqual(align_lemma("λέγω2", "verb", lookups)[0], 2)

        # Plain collision resolved by POS hint
        words_pos = [
            {"headword": "αἶρος", "entries": [{"grammar": "ου, ὁ"}]},
            {"headword": "αἵρος", "entries": [{"grammar": "aor. ἧρα"}]},
        ]
        lookups_pos = build_dumcius_lookups(words_pos)
        aid, method, _ = align_lemma("αιρος", "verb", lookups_pos)
        self.assertEqual(aid, 1)
        self.assertEqual(method, "plain+pos")

        # Unresolvable plain collision is flagged ambiguous rather than guessed
        aid2, method2, _ = align_lemma("αιρος", "other", lookups_pos)
        self.assertIsNone(aid2)
        self.assertEqual(method2, "ambiguous")

    def test_polish_rules(self) -> None:
        words = [
            {"headword": "ὁ, ἡ, τό", "entries": [{"grammar": ""}]},
            {"headword": "λέγω", "forms": ["εἶπον"], "entries": [{"grammar": "aor. εἶπον"}]},
            {"headword": "ἠϊών", "entries": [{"grammar": "όνος, ἡ"}]},
            {"headword": "ἔ", "entries": [{"grammar": ""}]},
        ]
        lookups = build_dumcius_lookups(words)

        # Multi-form headword first token
        aid, method, _ = align_lemma("ὁ", "article", lookups)
        self.assertEqual((aid, method), (0, "first_token"))

        # Suppletive principal part via word.forms
        aid2, method2, _ = align_lemma("εἶπον", "verb", lookups)
        self.assertEqual((aid2, method2), (1, "via_form"))

        # Diaeresis-insensitive exact match
        aid3, method3, _ = align_lemma("ἠιών", "noun", lookups)
        self.assertEqual((aid3, method3), (2, "exact"))

        # Explicit null exclusion in overrides
        aid4, method4, _ = align_lemma("ἕ", "pronoun", lookups, {"ἕ": None})
        self.assertEqual((aid4, method4), (None, "excluded"))


if __name__ == "__main__":
    unittest.main()
