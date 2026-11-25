import sys
import unittest
from datetime import date
from decimal import Decimal
from pathlib import Path


SCRIPTS_DIR = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

import normalizers


class MoneyNormalizerTest(unittest.TestCase):
    def test_accepts_commas_and_parenthesized_credit(self):
        self.assertEqual(normalizers.parse_money("NT$ 12,345"), Decimal("12345"))
        self.assertEqual(normalizers.parse_money("(1,200)"), Decimal("-1200"))

    def test_preserves_decimal_and_rejects_non_finite_or_exponent_values(self):
        value = Decimal("10.50")
        self.assertIs(normalizers.parse_money(value), value)
        for rejected in ("1e3", "NaN", "Infinity", "-Infinity"):
            with self.subTest(rejected=rejected):
                with self.assertRaises(ValueError):
                    normalizers.parse_money(rejected)

    def test_rejects_unknown_marks_and_invalid_thousands_grouping(self):
        for rejected in ("BTC 10", "1,20", "10 dollars", "１００"):
            with self.subTest(rejected=rejected):
                with self.assertRaises(ValueError):
                    normalizers.parse_money(rejected)


class DateNormalizerTest(unittest.TestCase):
    def test_accepts_explicit_gregorian_and_roc_dates(self):
        self.assertEqual(normalizers.parse_date("2026/11/16"), date(2026, 11, 16))
        self.assertEqual(normalizers.parse_date("2026-11-16"), date(2026, 11, 16))
        self.assertEqual(normalizers.parse_date("115/11/16"), date(2026, 11, 16))

    def test_rejects_missing_year_and_unapproved_formats(self):
        for rejected in (
            "11/16", "16/11/2026", "115-11-16", "20261116", "２０２６/１１/１６",
        ):
            with self.subTest(rejected=rejected):
                with self.assertRaises(ValueError):
                    normalizers.parse_date(rejected)


class CurrencyNormalizerTest(unittest.TestCase):
    def test_accepts_only_supported_iso_codes(self):
        supported = (
            "TWD", "USD", "JPY", "EUR", "GBP", "AUD",
            "CAD", "CHF", "HKD", "SGD", "CNY", "KRW",
        )
        for currency in supported:
            with self.subTest(currency=currency):
                self.assertEqual(normalizers.parse_currency(currency), currency)
        for rejected in ("BTC", "RUB", "NTD"):
            with self.subTest(rejected=rejected):
                with self.assertRaises(ValueError):
                    normalizers.parse_currency(rejected)


class CardIdentityNormalizerTest(unittest.TestCase):
    def test_accepts_exactly_four_digits_after_mask_delimiters(self):
        self.assertEqual(normalizers.parse_card_last4("1234"), "1234")
        self.assertEqual(normalizers.parse_card_last4("****-****-****-1234"), "1234")

    def test_rejects_non_four_digit_identity(self):
        for rejected in ("123", "12345", "1234-5678", "abcd", "１２３４"):
            with self.subTest(rejected=rejected):
                with self.assertRaises(ValueError):
                    normalizers.parse_card_last4(rejected)


if __name__ == "__main__":
    unittest.main()
