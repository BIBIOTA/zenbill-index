import sys
import unittest
from pathlib import Path


SCRIPTS_DIR = Path(__file__).resolve().parents[1] / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from account_mapping import AccountMappingError, MappedCandidate, map_candidate
from factories import account, candidate
from parsers import registry


class BankRegistryTest(unittest.TestCase):
    BANK_IDS = {
        "ctbc", "mega", "taishin", "cathay", "fubon",
        "dbs", "sinopac", "esun", "ubot", "hncb",
    }

    def test_all_ten_bank_ids_have_registry_entries(self):
        self.assertEqual(set(registry.BANK_PARSERS), self.BANK_IDS)

    def test_unknown_bank_is_not_supported(self):
        with self.assertRaises(registry.RegistryError) as raised:
            registry.get_parser("unknown")
        self.assertEqual(raised.exception.code, "BANK_NOT_SUPPORTED")

    def test_known_unimplemented_parser_is_deny_only(self):
        parser = registry.get_parser("cathay")

        self.assertFalse(registry.is_write_capable(parser))
        with self.assertRaises(registry.ParserError) as raised:
            parser.parse("an unimplemented statement layout")
        self.assertEqual(raised.exception.code, "UNKNOWN_LAYOUT")


class AccountMappingTest(unittest.TestCase):
    HINTS = [
        {
            "account_name": "國泰 Cube",
            "currency": "TWD",
            "card_last4": "1234",
            "card_name_aliases": ["Cube"],
        }
    ]

    def test_mapping_requires_exact_name_currency_last4_and_alias(self):
        parsed = candidate(currency="TWD", card_last4="1234", card_name_hint="cUbE")
        accounts = [
            account("00000000-0000-0000-0000-000000000001", "國泰 Cube", "TWD"),
            account("00000000-0000-0000-0000-000000000002", "國泰台塑", "TWD"),
        ]
        accounts[0]["archived_at"] = None

        mapped = map_candidate("cathay", parsed, accounts, self.HINTS)

        self.assertEqual(
            mapped,
            MappedCandidate(
                candidate=parsed,
                account_id="00000000-0000-0000-0000-000000000001",
                account_name="國泰 Cube",
                account_currency="TWD",
                closing_day=16,
            ),
        )

    def test_present_last4_must_exactly_match_a_configured_hint(self):
        with self.assertRaises(AccountMappingError) as raised:
            map_candidate(
                "cathay",
                candidate(currency="TWD", card_last4="9999", card_name_hint=None),
                [account(name="國泰 Cube")],
                self.HINTS,
            )
        self.assertEqual(raised.exception.code, "ACCOUNT_MAPPING_MISSING")

    def test_currency_must_match_exactly(self):
        with self.assertRaises(AccountMappingError) as raised:
            map_candidate(
                "cathay",
                candidate(currency="JPY", card_last4="1234", card_name_hint=None),
                [account(name="國泰 Cube", currency="JPY")],
                self.HINTS,
            )
        self.assertEqual(raised.exception.code, "ACCOUNT_MAPPING_MISSING")

    def test_present_card_name_requires_case_insensitive_exact_alias(self):
        with self.assertRaises(AccountMappingError) as raised:
            map_candidate(
                "cathay",
                candidate(currency="TWD", card_last4="1234", card_name_hint="Cube card"),
                [account(name="國泰 Cube")],
                self.HINTS,
            )
        self.assertEqual(raised.exception.code, "ACCOUNT_MAPPING_MISSING")

    def test_multiple_matching_hints_are_ambiguous_before_account_join(self):
        duplicate_hints = self.HINTS + [dict(self.HINTS[0])]
        with self.assertRaises(AccountMappingError) as raised:
            map_candidate(
                "cathay",
                candidate(currency="TWD", card_last4="1234", card_name_hint="Cube"),
                [account(name="國泰 Cube")],
                duplicate_hints,
            )
        self.assertEqual(raised.exception.code, "ACCOUNT_MAPPING_AMBIGUOUS")

    def test_zero_and_multiple_account_joins_have_stable_codes(self):
        parsed = candidate(currency="TWD", card_last4="1234", card_name_hint="Cube")
        with self.assertRaises(AccountMappingError) as missing:
            map_candidate("cathay", parsed, [], self.HINTS)
        self.assertEqual(missing.exception.code, "ACCOUNT_MAPPING_MISSING")

        duplicated = [
            account("00000000-0000-0000-0000-000000000001", "國泰 Cube", "TWD"),
            account("00000000-0000-0000-0000-000000000002", "國泰 Cube", "TWD"),
        ]
        with self.assertRaises(AccountMappingError) as ambiguous:
            map_candidate("cathay", parsed, duplicated, self.HINTS)
        self.assertEqual(ambiguous.exception.code, "ACCOUNT_MAPPING_AMBIGUOUS")

    def test_non_credit_or_archived_accounts_are_not_eligible(self):
        parsed = candidate(currency="TWD", card_last4="1234", card_name_hint="Cube")
        cases = (("type", "CASH"), ("archived_at", "2026-01-01"))
        for key, value in cases:
            with self.subTest(key=key):
                ineligible = account(name="國泰 Cube")
                ineligible[key] = value
                with self.assertRaises(AccountMappingError) as raised:
                    map_candidate("cathay", parsed, [ineligible], self.HINTS)
                self.assertEqual(raised.exception.code, "ACCOUNT_MAPPING_MISSING")

    def test_account_missing_explicit_credit_type_is_not_eligible(self):
        parsed = candidate(currency="TWD", card_last4="1234", card_name_hint="Cube")
        untyped = account(name="國泰 Cube")
        del untyped["type"]

        with self.assertRaises(AccountMappingError) as raised:
            map_candidate("cathay", parsed, [untyped], self.HINTS)

        self.assertEqual(raised.exception.code, "ACCOUNT_MAPPING_MISSING")

    def test_account_missing_explicit_archive_state_is_not_eligible(self):
        parsed = candidate(currency="TWD", card_last4="1234", card_name_hint="Cube")
        unmarked = account(name="國泰 Cube")
        unmarked.pop("archived_at", None)

        with self.assertRaises(AccountMappingError) as raised:
            map_candidate("cathay", parsed, [unmarked], self.HINTS)

        self.assertEqual(raised.exception.code, "ACCOUNT_MAPPING_MISSING")

    def test_account_closing_day_must_be_an_integer_from_1_to_31(self):
        parsed = candidate(currency="TWD", card_last4="1234", card_name_hint="Cube")
        for closing_day in (None, True, 0, 32):
            with self.subTest(closing_day=closing_day):
                invalid = account(name="國泰 Cube")
                invalid["closing_day"] = closing_day
                with self.assertRaises(AccountMappingError) as raised:
                    map_candidate("cathay", parsed, [invalid], self.HINTS)
                self.assertEqual(raised.exception.code, "ACCOUNT_MAPPING_MISSING")


if __name__ == "__main__":
    unittest.main()
