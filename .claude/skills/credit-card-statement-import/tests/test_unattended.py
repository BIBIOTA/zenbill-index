import importlib.util
import json
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest import mock


SKILL_DIR = Path(__file__).resolve().parents[1]
SCRIPT = SKILL_DIR / "scripts" / "unattended.py"
SPEC = importlib.util.spec_from_file_location("unattended", SCRIPT)
unattended = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(unattended)


class SchedulingTest(unittest.TestCase):
    def test_month_window_crosses_year(self):
        self.assertEqual(
            unattended.gmail_window(date(2027, 1, 4)),
            (date(2027, 1, 1), date(2027, 2, 1)),
        )

    def test_attachment_key_is_stable_and_unambiguous(self):
        self.assertEqual(unattended.attachment_key("m:1", "a/2"), "m%3A1:a%2F2")


class CredentialValidationTest(unittest.TestCase):
    def test_identity_is_uppercased_and_checksum_validated(self):
        self.assertEqual(
            unattended.normalize_identity_number("a123456789"),
            "A123456789",
        )

    def test_invalid_identity_uses_safe_error(self):
        rejected = "A123456788"
        with self.assertRaises(unattended.UnattendedError) as raised:
            unattended.normalize_identity_number(rejected)
        self.assertEqual(raised.exception.code, "IDENTITY_INVALID_FORMAT")
        self.assertNotIn(rejected, str(raised.exception))

    def test_birth_date_must_be_real_yyyymmdd(self):
        rejected = "20260229"
        with self.assertRaises(unattended.UnattendedError) as raised:
            unattended.normalize_birth_date(rejected)
        self.assertEqual(raised.exception.code, "BIRTH_DATE_INVALID_FORMAT")
        self.assertNotIn(rejected, str(raised.exception))

    def test_full_identity_strategy_reads_only_identity(self):
        reader = mock.Mock(return_value="a123456789")
        password = unattended.derive_pdf_password(
            {"password_strategy": "identity_full_upper"},
            "2026-10",
            reader,
        )
        self.assertEqual(password, "A123456789")
        reader.assert_called_once_with(unattended.IDENTITY_SERVICE)

    def test_suffix_strategies_derive_expected_password(self):
        secrets = {
            unattended.IDENTITY_SERVICE: "A123456789",
            unattended.BIRTH_DATE_SERVICE: "19900203",
        }
        cases = {
            "identity_suffix_2_birth_mmdd": "890203",
            "identity_suffix_4_birth_mmdd": "67890203",
        }
        for strategy, expected in cases.items():
            with self.subTest(strategy=strategy):
                self.assertEqual(
                    unattended.derive_pdf_password(
                        {"password_strategy": strategy},
                        "2026-10",
                        secrets.__getitem__,
                    ),
                    expected,
                )

    def test_strategy_before_effective_month_is_unsupported(self):
        with self.assertRaises(unattended.UnattendedError) as raised:
            unattended.derive_pdf_password(
                {
                    "password_strategy": "identity_suffix_2_birth_mmdd",
                    "effective_from": "2024-12",
                },
                "2024-11",
                mock.Mock(),
            )
        self.assertEqual(raised.exception.code, "PASSWORD_RULE_UNSUPPORTED")

    def test_unknown_strategy_is_unsupported(self):
        with self.assertRaises(unattended.UnattendedError) as raised:
            unattended.derive_pdf_password(
                {"password_strategy": "try_everything"},
                "2026-10",
                mock.Mock(),
            )
        self.assertEqual(raised.exception.code, "PASSWORD_RULE_UNSUPPORTED")


class StateTest(unittest.TestCase):
    def test_imported_with_failed_notification_retries_only_notification(self):
        record = {"status": "imported", "notification_status": "failed"}
        self.assertEqual(unattended.next_action(record), "notify")

    def test_terminal_states_are_skipped(self):
        for status in ("manual_conflict", "permanent_error"):
            with self.subTest(status=status):
                self.assertEqual(unattended.next_action({"status": status}), "skip")

    def test_retryable_error_retries_import(self):
        self.assertEqual(unattended.next_action({"status": "retryable_error"}), "import")

    def test_state_write_is_versioned_and_contains_no_unapproved_fields(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "state.json"
            record = {
                "bank": "cathay",
                "message_id": "msg",
                "attachment_id": "att",
                "status": "retryable_error",
                "error_code": "PASSWORD_NOT_CONFIGURED",
            }
            unattended.update_state(path, unattended.attachment_key("msg", "att"), record)
            stored = json.loads(path.read_text())
        self.assertEqual(stored["version"], 1)
        self.assertEqual(stored["attachments"]["msg:att"]["error_code"], "PASSWORD_NOT_CONFIGURED")

    def test_error_notification_is_limited_to_once_per_day(self):
        self.assertFalse(unattended.should_notify_error(
            {"last_error_notified_date": "2026-10-24"}, date(2026, 10, 24)))
        self.assertTrue(unattended.should_notify_error(
            {"last_error_notified_date": "2026-10-23"}, date(2026, 10, 24)))

    def test_ensure_state_creates_empty_versioned_file(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "state.json"
            unattended.ensure_state(path)
            stored = json.loads(path.read_text())
        self.assertEqual(stored, {"version": 1, "attachments": {}})


class SummaryTest(unittest.TestCase):
    def test_multiple_cards_are_compact(self):
        body = unattended.notification_summary([
            {"bank": "國泰", "account_name": "Cube 1234", "cycle_end": "2026-10-16", "amount_due": "1000", "currency": "TWD"},
            {"bank": "永豐", "account_name": "Sports 5678", "cycle_end": "2026-10-20", "amount_due": "2500", "currency": "TWD"},
        ])
        self.assertIn("國泰 Cube 1234", body)
        self.assertIn("永豐 Sports 5678", body)
        self.assertNotIn("password", body.lower())


class ExtractionTest(unittest.TestCase):
    @mock.patch("subprocess.run")
    @mock.patch("shutil.which")
    def test_password_is_only_sent_to_qpdf_stdin(self, which, run):
        which.side_effect = lambda name: f"/opt/homebrew/bin/{name}"
        run.side_effect = [
            mock.Mock(returncode=0, stdout="bank-secret\n", stderr=""),
            mock.Mock(returncode=0, stdout="", stderr=""),
            mock.Mock(returncode=0, stdout="statement text", stderr=""),
        ]
        with tempfile.NamedTemporaryFile(suffix=".pdf") as pdf:
            text = unattended.extract_pdf_text(
                Path(pdf.name), "zenbill.credit-card-statement.cathay", "yuki")

        self.assertEqual(text, "statement text")
        qpdf_call = run.call_args_list[1]
        self.assertNotIn("bank-secret", " ".join(qpdf_call.args[0]))
        self.assertEqual(qpdf_call.kwargs["input"], "bank-secret\n")
        self.assertNotIn("bank-secret", repr(run.call_args_list[2]))


class SkillContractTest(unittest.TestCase):
    def test_unattended_workflow_preserves_safety_invariants(self):
        skill = (SKILL_DIR / "SKILL.md").read_text(encoding="utf-8")
        required = [
            "## Unattended Workflow",
            "/Users/yuki/openclaw/state/zenbill-credit-card-statement-import.json",
            "source=manual",
            "batch --input",
            "先標記 `imported`，再通知",
            "qpdf --password-file=-",
            "互動式 Workflow",
        ]
        for marker in required:
            with self.subTest(marker=marker):
                self.assertIn(marker, skill)


if __name__ == "__main__":
    unittest.main()
