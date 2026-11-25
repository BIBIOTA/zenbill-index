import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
from dataclasses import asdict, is_dataclass
from datetime import date
from decimal import Decimal
from pathlib import Path


SCRIPTS_DIR = Path(__file__).resolve().parents[1] / "scripts"
TESTS_DIR = Path(__file__).resolve().parent
FIXTURES_DIR = TESTS_DIR / "fixtures"
MANIFEST_PATH = TESTS_DIR / "fixture_manifest.json"
SANITIZER_PATH = SCRIPTS_DIR / "sanitize_fixture.py"
EXPECTED_BANK_IDS = {
    "ctbc",
    "mega",
    "taishin",
    "cathay",
    "fubon",
    "dbs",
    "sinopac",
    "esun",
    "ubot",
    "hncb",
}
sys.path.insert(0, str(SCRIPTS_DIR))

from parsers import common
from parsers.base import Evidence, ParserError, StatementCandidate
from parsers.registry import RegistryError, get_parser


def _serialize_contract(value):
    if isinstance(value, Decimal):
        return format(value, "f")
    if isinstance(value, date):
        return value.isoformat()
    if is_dataclass(value):
        return {
            key: _serialize_contract(item)
            for key, item in asdict(value).items()
        }
    if isinstance(value, dict):
        return {
            key: _serialize_contract(item)
            for key, item in sorted(value.items())
        }
    if isinstance(value, (list, tuple)):
        return [_serialize_contract(item) for item in value]
    return value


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


class FixtureCorpusTest(unittest.TestCase):
    def setUp(self):
        self.assertTrue(MANIFEST_PATH.is_file(), "fixture manifest must exist")
        self.manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))

    def test_manifest_covers_exactly_the_supported_banks(self):
        fixtures = self.manifest["fixtures"]
        self.assertEqual(
            [item["bank_id"] for item in fixtures],
            sorted(EXPECTED_BANK_IDS),
        )
        self.assertEqual(len(fixtures), len(EXPECTED_BANK_IDS))

    def test_every_manifest_fixture_and_expected_output_exists(self):
        for item in self.manifest["fixtures"]:
            with self.subTest(bank_id=item["bank_id"]):
                self.assertTrue((FIXTURES_DIR / item["text"]).is_file())
                self.assertTrue((FIXTURES_DIR / item["expected"]).is_file())

    def test_manifest_distinguishes_verified_and_contract_enabled_layouts(self):
        for item in self.manifest["fixtures"]:
            with self.subTest(bank_id=item["bank_id"]):
                self.assertIs(type(item["verified_real_layout"]), bool)
                self.assertIs(type(item["contract_enabled"]), bool)
                if item["contract_enabled"]:
                    self.assertTrue(item["verified_real_layout"])
        ctbc = next(
            item for item in self.manifest["fixtures"] if item["bank_id"] == "ctbc"
        )
        self.assertFalse(ctbc["verified_real_layout"])
        self.assertFalse(ctbc["contract_enabled"])

    def test_expected_json_has_stable_parser_contract_schema(self):
        for item in self.manifest["fixtures"]:
            expected = json.loads(
                (FIXTURES_DIR / item["expected"]).read_text(encoding="utf-8")
            )
            with self.subTest(bank_id=item["bank_id"]):
                self.assertEqual(expected["bank_id"], item["bank_id"])
                self.assertEqual(expected["layout_id"], item["layout_id"])
                self.assertEqual(expected["parser_version"], item["parser_version"])
                self.assertIsInstance(expected["parser_version"], str)
                self.assertIs(type(expected["ok"]), bool)
                if expected["ok"]:
                    self.assertIsInstance(expected["candidates"], list)
                    self.assertGreater(len(expected["candidates"]), 0)
                else:
                    self.assertIsInstance(expected["error_code"], str)

    def test_fixture_corpus_contains_no_sensitive_identifiers_or_contact_data(self):
        forbidden = {
            "long digit run": re.compile(r"(?<!\d)\d{5,19}(?!\d)"),
            "grouped card number": re.compile(
                r"(?<!\d)(?:\d{4}[ -]){3}\d{4}(?!\d)"
            ),
            "identity number": re.compile(r"(?i)\b[A-Z][12]\d{8}\b"),
            "email": re.compile(r"(?i)\b[\w.+-]+@[\w.-]+\.[A-Z]{2,}\b"),
            "address": re.compile(r"(?:地址|住址)\s*[:：]?\s*\S+"),
            "unlabelled address": re.compile(
                r"(?:臺北|台北|新北|桃園|臺中|台中|臺南|台南|高雄|基隆|新竹|"
                r"嘉義|彰化|苗栗|南投|雲林|屏東|宜蘭|花蓮|臺東|台東|澎湖|"
                r"金門|連江)[市縣].{0,40}(?:路|街|大道|巷|弄).{0,20}(?:號|樓)"
            ),
            "English address": re.compile(
                r"(?i)\b(?:address|residence)\s*[:：]\s*\S+"
            ),
        }
        for path in FIXTURES_DIR.rglob("*"):
            if not path.is_file():
                continue
            text = path.read_text(encoding="utf-8")
            for label, pattern in forbidden.items():
                with self.subTest(path=path.relative_to(FIXTURES_DIR), pattern=label):
                    self.assertIsNone(pattern.search(text))

    def test_table_driven_parser_contract(self):
        critical_fields = {"amount_due", "statement_date", "currency"}
        unsafe_digits = re.compile(r"(?<!\d)\d{5,19}(?!\d)")
        for item in self.manifest["fixtures"]:
            text = (FIXTURES_DIR / item["text"]).read_text(encoding="utf-8")
            expected = json.loads(
                (FIXTURES_DIR / item["expected"]).read_text(encoding="utf-8")
            )
            with self.subTest(bank_id=item["bank_id"]):
                if not item["contract_enabled"]:
                    self.assertFalse(expected["ok"])
                    self.assertEqual(expected["error_code"], "UNKNOWN_LAYOUT")
                    with self.assertRaises(RegistryError) as raised:
                        get_parser(item["bank_id"])
                    self.assertEqual(raised.exception.code, "PARSER_DISABLED")
                    continue

                parser = get_parser(item["bank_id"])
                try:
                    actual = {
                        "ok": True,
                        **_serialize_contract(parser.parse(text)),
                    }
                except ParserError as error:
                    actual = {
                        "ok": False,
                        "bank_id": item["bank_id"],
                        "layout_id": item["layout_id"],
                        "parser_version": item["parser_version"],
                        "error_code": error.code,
                    }
                self.assertEqual(actual, expected)
                if actual["ok"]:
                    for candidate in actual["candidates"]:
                        self.assertTrue(critical_fields <= candidate["evidence"].keys())
                        for evidence in candidate["evidence"].values():
                            self.assertIsNone(unsafe_digits.search(evidence["snippet"]))


class SanitizeFixtureCliTest(unittest.TestCase):
    def run_cli(self, *args):
        self.assertTrue(SANITIZER_PATH.is_file(), "sanitizer CLI must exist")
        return subprocess.run(
            [sys.executable, str(SANITIZER_PATH), *map(str, args)],
            capture_output=True,
            text=True,
            check=False,
        )

    def test_explicit_replacement_and_digit_masking_are_atomic_and_private(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source.txt"
            output = Path(directory) / "sanitized.txt"
            secret_name = "Sensitive Person"
            source.write_text(
                f"持卡人 {secret_name}\n卡號 1234567890123456\n",
                encoding="utf-8",
            )

            result = self.run_cli(
                "--input",
                source,
                "--output",
                output,
                "--replace",
                f"{secret_name}=持卡人甲",
            )

            self.assertEqual(result.returncode, 0)
            self.assertEqual(
                json.loads(result.stdout),
                {"ok": True, "output": str(output)},
            )
            self.assertEqual(result.stderr, "")
            sanitized = output.read_text(encoding="utf-8")
            self.assertNotIn(secret_name, sanitized)
            self.assertIn("持卡人甲", sanitized)
            self.assertIn("************3456", sanitized)
            self.assertEqual(os.stat(output).st_mode & 0o777, 0o600)

    def test_grouped_card_number_is_masked_preserving_only_last_four(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source.txt"
            output = Path(directory) / "sanitized.txt"
            source.write_text("卡號 1234-5678-9012-3456\n", encoding="utf-8")

            result = self.run_cli("--input", source, "--output", output)

            self.assertEqual(result.returncode, 0)
            self.assertEqual(output.read_text(encoding="utf-8"), "卡號 ************3456\n")

    def test_irregular_grouped_identifier_is_fully_masked(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source.txt"
            output = Path(directory) / "sanitized.txt"
            source.write_text("識別碼 1-2-3-4-5678\n", encoding="utf-8")

            result = self.run_cli("--input", source, "--output", output)

            self.assertEqual(result.returncode, 0)
            self.assertEqual(output.read_text(encoding="utf-8"), "識別碼 ****5678\n")

    def test_residual_sensitive_data_is_refused_without_leaking_source(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source.txt"
            output = Path(directory) / "sanitized.txt"
            secret_email = "private.person@example.invalid"
            source.write_text(f"電子郵件 {secret_email}\n", encoding="utf-8")

            result = self.run_cli("--input", source, "--output", output)

            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(
                json.loads(result.stdout),
                {"ok": False, "error_code": "SENSITIVE_DATA_REMAINS"},
            )
            self.assertEqual(result.stderr, "")
            self.assertNotIn(secret_email, result.stdout + result.stderr)
            self.assertFalse(output.exists())

    def test_unlabelled_address_like_data_is_refused(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source.txt"
            output = Path(directory) / "sanitized.txt"
            source.write_text("臺北市信義路一段1號\n", encoding="utf-8")

            result = self.run_cli("--input", source, "--output", output)

            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(
                json.loads(result.stdout),
                {"ok": False, "error_code": "SENSITIVE_DATA_REMAINS"},
            )
            self.assertFalse(output.exists())

    def test_invalid_replacement_does_not_echo_sensitive_old_value(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source.txt"
            output = Path(directory) / "sanitized.txt"
            secret = "highly-sensitive-old-value"
            source.write_text("safe input\n", encoding="utf-8")

            result = self.run_cli(
                "--input", source, "--output", output, "--replace", secret
            )

            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(
                json.loads(result.stdout),
                {"ok": False, "error_code": "INVALID_REPLACEMENT"},
            )
            self.assertNotIn(secret, result.stdout + result.stderr)

    def test_source_path_cannot_be_overwritten(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source.txt"
            original = "safe input\n"
            source.write_text(original, encoding="utf-8")

            result = self.run_cli("--input", source, "--output", source)

            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(
                json.loads(result.stdout),
                {"ok": False, "error_code": "SOURCE_OVERWRITE_REFUSED"},
            )
            self.assertEqual(source.read_text(encoding="utf-8"), original)

    def test_pdf_input_is_refused_without_being_read(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "statement.pdf"
            output = Path(directory) / "sanitized.txt"
            source.write_text("not actually a PDF\n", encoding="utf-8")

            result = self.run_cli("--input", source, "--output", output)

            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(
                json.loads(result.stdout),
                {"ok": False, "error_code": "UNSUPPORTED_INPUT"},
            )
            self.assertFalse(output.exists())


if __name__ == "__main__":
    unittest.main()
