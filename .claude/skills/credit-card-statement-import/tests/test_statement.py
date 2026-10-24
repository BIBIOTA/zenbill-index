import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


SKILL_DIR = Path(__file__).resolve().parents[1]
SCRIPT = SKILL_DIR / "scripts" / "statement.py"
SPEC = importlib.util.spec_from_file_location("statement", SCRIPT)
statement = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(statement)

ACCOUNT_ID = "00000000-0000-0000-0000-000000000001"


def entry(**overrides):
    value = {
        "account_id": ACCOUNT_ID,
        "cycle_end": "2026-10-16",
        "amount_due": "11750",
    }
    value.update(overrides)
    return value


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


if __name__ == "__main__":
    unittest.main()
