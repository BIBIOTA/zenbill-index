import importlib.util
import io
import json
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from types import SimpleNamespace
from unittest import mock


SKILL_DIR = Path(__file__).resolve().parents[1]
SCRIPT = SKILL_DIR / "scripts" / "statement.py"
SPEC = importlib.util.spec_from_file_location("statement", SCRIPT)
statement = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(statement)

ACCOUNT_ID = "00000000-0000-0000-0000-000000000001"
USER_ID = "00000000-0000-0000-0000-000000000002"
NOTIFICATION_ID = "00000000-0000-0000-0000-000000000003"


def entry(**overrides):
    value = {
        "account_id": ACCOUNT_ID,
        "cycle_end": "2026-10-16",
        "amount_due": "11750",
    }
    value.update(overrides)
    return value


class AccountsProjectionTest(unittest.TestCase):
    def test_active_credit_projection_includes_mapper_eligibility_fields(self):
        output = io.StringIO()
        args = SimpleNamespace(name=None, db="zenbill_prod")
        with mock.patch.object(statement, "psql_json", return_value=[]) as query:
            with redirect_stdout(output):
                statement.cmd_accounts(args)

        sql = query.call_args.args[1]
        self.assertIn(
            "SELECT id, name, type, currency, closing_day, payment_due_day, archived_at "
            "FROM accounts",
            sql,
        )
        self.assertIn("type = 'CREDIT' AND archived_at IS NULL", sql)


class BatchPayloadTest(unittest.TestCase):
    def test_rejects_duplicate_account_cycle(self):
        with self.assertRaises(statement.BatchInputError) as raised:
            statement.validate_batch_payload({"entries": [entry(), entry()]})
        self.assertEqual(raised.exception.code, "DUPLICATE_ENTRY")

    def test_rejects_unknown_fields(self):
        with self.assertRaises(statement.BatchInputError) as raised:
            statement.validate_batch_payload({"entries": [entry(password="secret")]})
        self.assertEqual(raised.exception.code, "UNKNOWN_FIELD")
        self.assertNotIn("secret", str(raised.exception))

    def test_normalizes_dates_and_amounts(self):
        entries = statement.validate_batch_payload({
            "entries": [entry(due_date="2026-11-01", minimum_due="1,200")],
        })
        self.assertEqual(entries[0]["cycle_end"].isoformat(), "2026-10-16")
        self.assertEqual(str(entries[0]["amount_due"]), "11750")
        self.assertEqual(str(entries[0]["minimum_due"]), "1200")


class BatchSQLTest(unittest.TestCase):
    def test_guards_manual_rows_before_any_upsert(self):
        entries = statement.validate_batch_payload({"entries": [entry()]})
        sql = statement.batch_sql(entries, rollback=False)
        self.assertIn("LOCK TABLE credit_card_statements", sql)
        self.assertIn("MANUAL_CONFLICT", sql)
        self.assertIn("source = 'manual'", sql)
        self.assertIn("jsonb_to_recordset", sql)
        self.assertLess(sql.index("MANUAL_CONFLICT"), sql.index("INSERT INTO credit_card_statements"))
        self.assertTrue(sql.rstrip().endswith("COMMIT;"))

    def test_rollback_never_commits(self):
        entries = statement.validate_batch_payload({"entries": [entry()]})
        sql = statement.batch_sql(entries, rollback=True)
        self.assertTrue(sql.rstrip().endswith("ROLLBACK;"))
        self.assertNotIn("\nCOMMIT;", sql)

    def test_rejects_non_credit_missing_closing_day_invalid_cycle_and_mixed_users(self):
        entries = statement.validate_batch_payload({"entries": [entry()]})
        sql = statement.batch_sql(entries, rollback=True)
        for code in ("ACCOUNT_NOT_FOUND", "ACCOUNT_NOT_CREDIT", "CLOSING_DAY_MISSING",
                     "INVALID_CYCLE_END", "MIXED_USERS"):
            self.assertIn(code, sql)

    def test_casts_bigint_closing_day_before_date_addition(self):
        entries = statement.validate_batch_payload({"entries": [entry()]})
        sql = statement.batch_sql(entries, rollback=True)
        self.assertIn("(a.closing_day - 1)::integer", sql)


class BatchCLITest(unittest.TestCase):
    def test_print_sql_works_without_database(self):
        with tempfile.NamedTemporaryFile("w", suffix=".json") as payload:
            json.dump({"entries": [entry()]}, payload)
            payload.flush()
            run = subprocess.run(
                [sys.executable, str(SCRIPT), "batch", "--input", payload.name,
                 "--rollback", "--print-sql"],
                capture_output=True,
                text=True,
            )
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertIn("jsonb_to_recordset", run.stdout)
        self.assertTrue(run.stdout.rstrip().endswith("ROLLBACK;"))


class NotificationTest(unittest.TestCase):
    def test_notification_sql_is_idempotent_and_uses_statement_type(self):
        payload = statement.validate_notification_payload({
            "notification_id": NOTIFICATION_ID,
            "user_id": USER_ID,
            "title": "信用卡帳單已更新",
            "body": "國泰 Cube 1234｜2026-10-16｜TWD 1,000",
        })
        sql = statement.notification_sql(payload)
        self.assertIn("CREDIT_CARD_STATEMENT_IMPORTED", sql)
        self.assertIn("'notifications'", sql)
        self.assertIn("ON CONFLICT (id) DO NOTHING", sql)
        self.assertIn(NOTIFICATION_ID, sql)
        self.assertIn("effective AS", sql)
        self.assertIn("FROM inserted i", sql)

    def test_notification_payload_rejects_unknown_secret_field(self):
        with self.assertRaises(statement.BatchInputError) as raised:
            statement.validate_notification_payload({
                "notification_id": NOTIFICATION_ID,
                "user_id": USER_ID,
                "title": "title",
                "body": "body",
                "expo_push_token": "ExponentPushToken[secret]",
            })
        self.assertEqual(raised.exception.code, "UNKNOWN_FIELD")
        self.assertNotIn("secret", str(raised.exception))

    @mock.patch("urllib.request.urlopen")
    def test_expo_push_uses_notifications_resource(self, urlopen):
        response = mock.MagicMock()
        response.status = 200
        urlopen.return_value.__enter__.return_value = response
        statement.send_expo_push(
            "ExponentPushToken[value]", "信用卡帳單已更新", "body")
        request = urlopen.call_args.args[0]
        message = json.loads(request.data)[0]
        self.assertEqual(message["data"], {"resource_type": "notifications"})

    def test_notify_print_sql_works_without_database(self):
        payload = {
            "notification_id": NOTIFICATION_ID,
            "user_id": USER_ID,
            "title": "信用卡帳單已更新",
            "body": "body",
        }
        with tempfile.NamedTemporaryFile("w", suffix=".json") as source:
            json.dump(payload, source, ensure_ascii=False)
            source.flush()
            run = subprocess.run(
                [sys.executable, str(SCRIPT), "notify", "--input", source.name, "--print-sql"],
                capture_output=True,
                text=True,
            )
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertIn("CREDIT_CARD_STATEMENT_IMPORTED", run.stdout)


if __name__ == "__main__":
    unittest.main()
