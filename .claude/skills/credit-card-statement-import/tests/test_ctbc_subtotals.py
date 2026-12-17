import importlib.util
import unittest
from decimal import Decimal
from pathlib import Path


SKILL_DIR = Path(__file__).resolve().parents[1]
SCRIPT = SKILL_DIR / "scripts" / "ctbc_subtotals.py"
SPEC = importlib.util.spec_from_file_location("ctbc_subtotals", SCRIPT)
ctbc = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(ctbc)

# Layout text shaped like a CTBC 整合帳單: one row per transaction, the card's
# last four digits in the column after the TWD amount. Values are examples.
STATEMENT = """
 115/12/07                     1,500                          4,172                             0                             1,500                               0                    +4,172

              115/11/25                                                                 -1,500

115/11/30     115/11/30            範例電信     012345XX67                                 650                0001

115/11/06     115/11/09            範例百貨 S                                              270                0002                 TW

115/11/20     115/11/24            EXAMPLE PARKING                                       1,104                0002                 JP                 11/22           JPY                    5

115/11/20     115/11/24                                                                         2             0002

115/11/22     115/11/25            STORE 1234                                            2,150                0002                 JP                 11/23           JPY                  9,0

115/11/23     115/11/26            範例退款                                                 -4                0002                 TW
"""


class CtbcSubtotalTest(unittest.TestCase):
    def test_sums_rows_per_card_to_declared_total(self):
        result = ctbc.parse_card_subtotals(STATEMENT, Decimal("4172"))
        self.assertEqual(result["parts"], [
            {"card_last4": "0001", "amount_due": "650"},
            {"card_last4": "0002", "amount_due": "3522"},
        ])
        self.assertTrue(result["matches"])
        self.assertEqual(result["sum_of_parts"], "4172")

    def test_payment_row_without_card_is_left_out(self):
        result = ctbc.parse_card_subtotals(STATEMENT, Decimal("4172"))
        self.assertNotIn("-1500", [part["amount_due"] for part in result["parts"]])

    def test_mismatched_total_is_rejected(self):
        with self.assertRaises(ctbc.CtbcSubtotalError) as raised:
            ctbc.parse_card_subtotals(STATEMENT, Decimal("4171"))
        self.assertEqual(raised.exception.code, "COMBINED_SUBTOTAL_MISMATCH")

    def test_ocr_section_is_not_counted_twice(self):
        text = STATEMENT + "\n\n--- CTBC OCR pages 1-2 ---\n" + STATEMENT
        result = ctbc.parse_card_subtotals(text, Decimal("4172"))
        self.assertEqual(result["sum_of_parts"], "4172")

    def test_single_card_statement_is_not_combined(self):
        text = "115/11/06     115/11/09            範例百貨 S          270                0002                 TW\n"
        with self.assertRaises(ctbc.CtbcSubtotalError) as raised:
            ctbc.parse_card_subtotals(text, Decimal("270"))
        self.assertEqual(raised.exception.code, "FIELD_AMBIGUOUS")

    def test_text_without_card_rows_is_rejected(self):
        with self.assertRaises(ctbc.CtbcSubtotalError) as raised:
            ctbc.parse_card_subtotals("本期應繳總金額\n1,234\n", Decimal("1234"))
        self.assertEqual(raised.exception.code, "FIELD_MISSING")

    def test_dated_row_with_a_card_but_no_amount_is_rejected(self):
        text = STATEMENT + "\n115/12/01     115/12/03            BROKEN ROW                    0002\n"
        with self.assertRaises(ctbc.CtbcSubtotalError) as raised:
            ctbc.parse_card_subtotals(text, Decimal("4172"))
        self.assertEqual(raised.exception.code, "FIELD_AMBIGUOUS")


if __name__ == "__main__":
    unittest.main()
