import sys
import unittest
from datetime import date
from decimal import Decimal
from pathlib import Path


SCRIPTS_DIR = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

from parsers import common
from parsers.base import Evidence, ParserError, StatementCandidate


class ParserContractTest(unittest.TestCase):
    def test_unique_value_rejects_multiple_distinct_candidates(self):
        with self.assertRaises(ParserError) as raised:
            common.require_unique("amount_due", [Decimal("10"), Decimal("11")])
        self.assertEqual(raised.exception.code, "AMOUNT_DUE_AMBIGUOUS")

    def test_unique_value_rejects_no_candidates(self):
        with self.assertRaises(ParserError) as raised:
            common.require_unique("statement_date", [None, None])
        self.assertEqual(raised.exception.code, "STATEMENT_DATE_MISSING")

    def test_evidence_masks_long_digit_sequences(self):
        evidence = common.make_evidence(
            1, 4, 4, "信用卡號", "信用卡號 1234567890123456"
        )
        self.assertNotIn("1234567890123456", evidence.snippet)
        self.assertIn("************3456", evidence.snippet)

    def test_evidence_masks_spaced_and_hyphenated_identifiers(self):
        for identifier in ("1234 5678 9012 3456", "1234-5678-9012-3456"):
            with self.subTest(identifier=identifier):
                evidence = common.make_evidence(
                    1, 4, 4, "信用卡號", f"信用卡號 {identifier}"
                )
                self.assertEqual(evidence.snippet, "信用卡號 ************3456")

    def test_evidence_masks_every_long_run_and_caps_snippet(self):
        evidence = common.make_evidence(
            2, 3, 5, "label", "12345 987654321 " + ("x" * 200)
        )
        self.assertEqual(len(evidence.snippet), 120)
        self.assertNotIn("12345", evidence.snippet)
        self.assertNotIn("987654321", evidence.snippet)

    def test_line_index_preserves_page_and_one_based_line_numbers(self):
        self.assertEqual(
            common.index_lines("first\nsecond\fthird"),
            ((1, 1, "first"), (1, 2, "second"), (2, 1, "third")),
        )

    def test_candidate_defensively_copies_evidence_dictionary(self):
        item = Evidence(1, 1, 1, "label", "snippet")
        source = {"amount_due": item}
        candidate = StatementCandidate(
            amount_due=Decimal("100"),
            statement_date=date(2026, 11, 16),
            currency="TWD",
            card_last4="1234",
            card_name_hint=None,
            evidence=source,
        )

        source["currency"] = item

        self.assertEqual(candidate.evidence, {"amount_due": item})
        self.assertIsInstance(candidate.evidence, dict)


if __name__ == "__main__":
    unittest.main()
