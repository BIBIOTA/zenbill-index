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
OTHER_ACCOUNT_ID = "00000000-0000-0000-0000-000000000003"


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


# The arguments the ZenBill MCP tool save_statements accepts for one row.
SAVE_STATEMENTS_FIELDS = {
    "account_id", "cycle_end", "amount_due", "minimum_due", "due_date", "statement_date",
    "previous_balance", "payments_credited", "new_charges", "note",
}


class SaveStatementsShapeTest(unittest.TestCase):
    def test_batch_becomes_save_statements_arguments(self):
        entries = statement.validate_batch_payload({"entries": [
            entry(minimum_due="1,175.5", due_date="2026-11-01", statement_date="2026-10-18",
                  payments_credited="0", note="整合帳單，總額 $12,000"),
            entry(account_id=OTHER_ACCOUNT_ID, amount_due="-30"),
        ]})
        args = statement.save_statements_args(entries)
        self.assertEqual(set(args), {"statements"})
        first, second = args["statements"]
        self.assertEqual(first, {
            "account_id": ACCOUNT_ID, "cycle_end": "2026-10-16", "amount_due": 11750,
            "minimum_due": 1175.5, "due_date": "2026-11-01", "statement_date": "2026-10-18",
            "payments_credited": 0, "note": "整合帳單，總額 $12,000",
        })
        # 溢繳 stays negative; a missing field is left out, which save_statements clears.
        self.assertEqual(second, {"account_id": OTHER_ACCOUNT_ID, "cycle_end": "2026-10-16", "amount_due": -30})
        for row in args["statements"]:
            self.assertLessEqual(set(row), SAVE_STATEMENTS_FIELDS)
            self.assertIsInstance(row["amount_due"], int)

    def test_every_allowed_batch_field_is_a_save_statements_field(self):
        self.assertEqual(statement.BATCH_ALLOWED, SAVE_STATEMENTS_FIELDS)


class BatchCLITest(unittest.TestCase):
    def test_batch_prints_save_statements_arguments_without_a_database(self):
        with tempfile.NamedTemporaryFile("w", suffix=".json") as payload:
            json.dump({"entries": [entry()]}, payload)
            payload.flush()
            run = subprocess.run(
                [sys.executable, str(SCRIPT), "batch", "--input", payload.name],
                capture_output=True, text=True,
            )
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(json.loads(run.stdout), {"statements": [
            {"account_id": ACCOUNT_ID, "cycle_end": "2026-10-16", "amount_due": 11750},
        ]})

    def test_batch_rejects_bad_input_with_a_safe_error_code(self):
        run = subprocess.run(
            [sys.executable, str(SCRIPT), "batch", "--input", "-"],
            input=json.dumps({"entries": [entry(password="secret")]}),
            capture_output=True, text=True,
        )
        self.assertEqual(run.returncode, 2)
        self.assertEqual(json.loads(run.stderr)["error_code"], "UNKNOWN_FIELD")
        self.assertNotIn("secret", run.stderr)

    def test_database_subcommands_are_gone(self):
        for removed in ("accounts", "estimate", "upsert", "notify"):
            with self.subTest(removed=removed):
                run = subprocess.run([sys.executable, str(SCRIPT), removed], capture_output=True, text=True)
                self.assertNotEqual(run.returncode, 0)

    def test_self_test_passes(self):
        run = subprocess.run([sys.executable, str(SCRIPT), "self-test"], capture_output=True, text=True)
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertIn("self-test ok", run.stdout)


if __name__ == "__main__":
    unittest.main()
