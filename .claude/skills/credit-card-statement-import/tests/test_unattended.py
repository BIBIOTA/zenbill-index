import importlib.util
import io
import json
import tempfile
import unittest
import uuid
from copy import deepcopy
from contextlib import redirect_stdout
from datetime import date
from pathlib import Path
from unittest import mock


SKILL_DIR = Path(__file__).resolve().parents[1]
SCRIPT = SKILL_DIR / "scripts" / "unattended.py"
SPEC = importlib.util.spec_from_file_location("unattended", SCRIPT)
unattended = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(unattended)


_NO_LAST4 = mock.patch.dict(
    "os.environ", {"ZENBILL_CARD_LAST4_PATH": "/nonexistent/zenbill-card-last4.json"}
)


def setUpModule():
    _NO_LAST4.start()


def tearDownModule():
    _NO_LAST4.stop()


class SchedulingTest(unittest.TestCase):
    def test_month_window_crosses_year(self):
        self.assertEqual(
            unattended.gmail_window(date(2027, 1, 4)),
            (date(2027, 1, 1), date(2027, 2, 1)),
        )

    def test_attachment_key_uses_stable_part_id_and_is_unambiguous(self):
        self.assertEqual(unattended.attachment_key("m:1", "0/2"), "m%3A1/0%2F2")

    def test_attachment_key_never_collides_with_legacy_attachment_id_keys(self):
        self.assertNotEqual(unattended.attachment_key("msg", "1"), "msg:1")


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


class BankConfigTest(unittest.TestCase):
    EXPECTED_BANK_IDS = {
        "ctbc", "mega", "taishin", "cathay", "fubon",
        "dbs", "sinopac", "esun", "ubot", "hncb",
    }

    HEADER_CASES = [
        ("ebill@estats.ctbcbank.com", "中國信託信用卡電子帳單 11511", "ctbc"),
        ("billhunter@billhunter.megabank.com.tw", "兆豐銀行_信用卡對帳單115年7月24日", "mega"),
        ("webmaster@bhurecv.taishinbank.com.tw", "台新信用卡電子帳單 2026年10月", "taishin"),
        ("service@pxbillrc01.cathaybk.com.tw", "國泰世華銀行信用卡2026年10月電子帳單", "cathay"),
        ("rs@cf.taipeifubon.com.tw", "台北富邦銀行2026年9月信用卡帳單", "fubon"),
        ("eservicetw@dbs.com", "星展銀行(台灣)信用卡電子對帳單-2026年10月份", "dbs"),
        ("ebillservice@newebill.banksinopac.com.tw", "永豐銀行信用卡2026年10月份電子帳單通知", "sinopac"),
        ("estatement@esunbank.com", "玉山銀行2026年09月信用卡電子帳單", "esun"),
        ("estatement@ebillv2.card.ubot.com.tw", "聯邦銀行信用卡電子帳單(2026年10月)", "ubot"),
        ("service@ebmail.hncb.com.tw", "華南銀行115年10月信用卡電子帳單", "hncb"),
    ]

    NON_CARD_HEADERS = [
        ("ebill@estats.ctbcbank.com", "中國信託銀行電子對帳單 11510"),
        ("webmaster@bhurecv.taishinbank.com.tw", "台新銀行綜合對帳單 2026年9月份"),
        ("service@pxbillrc01.cathaybk.com.tw", "國泰世華銀行綜合對帳單"),
        ("estatement@esunbank.com", "玉山銀行2026年09月綜合對帳單"),
        ("service@emailer.megabank.com.tw", "兆豐銀行對帳單 2026年09月"),
        ("estatement@ebillv2.card.ubot.com.tw", "聯邦銀行信用卡電子帳單入帳通知"),
        ("service@ebmail.hncb.com.tw", "華南銀行信用卡紅利點數屆期通知"),
    ]

    ACCOUNT_NAMES = [
        "中信英雄聯盟信用卡",
        "中國信託Line Pay鼎極卡",
        "中國信託Uniopen聯名卡",
        "中華電信聯名卡",
        "兆豐悠遊聯名卡",
        "台新flygo信用卡",
        "台新gogo信用卡",
        "國泰cube信用卡",
        "國泰台朔聯名卡",
        "富邦J Point卡",
        "星展Eco信用卡",
        "永豐Daway信用卡",
        "永豐Sports信用卡",
        "永豐大戶信用卡",
        "永豐幣倍卡",
        "永豐幣倍卡 （日圓）",
        "永豐現金回饋Green卡",
        "永豐現金回饋JCB卡",
        "玉山Unicard",
        "玉山熊本熊卡 （台幣）",
        "玉山熊本熊卡 （日幣）",
        "聯邦 Line Bank 信用卡",
        "華南SNY信用卡",
        "華南東奧卡",
    ]

    def test_config_has_exactly_ten_supported_banks_and_no_secret_routing(self):
        banks = unattended.load_banks()
        self.assertEqual(set(banks), self.EXPECTED_BANK_IDS)
        serialized = json.dumps(banks, ensure_ascii=False)
        self.assertNotIn("keychain_service", serialized)
        self.assertNotIn("account_name_patterns", serialized)
        unattended.validate_bank_config(banks)

    def test_config_has_no_parser_or_write_gate_fields_and_exact_account_hints(self):
        banks = unattended.load_banks()
        for bank_id, bank in banks.items():
            with self.subTest(bank=bank_id):
                for obsolete in ("parser_layouts", "ocr_enabled", "write_enabled"):
                    self.assertNotIn(obsolete, bank)
                self.assertTrue(bank["account_hints"])

    @staticmethod
    def _last4_by_account(banks):
        return {
            (hint["currency"], hint["account_name"]): hint["card_last4"]
            for bank in banks.values()
            for hint in bank["account_hints"]
        }

    def _write_last4(self, mapping):
        handle = tempfile.NamedTemporaryFile(
            "w", encoding="utf-8", suffix=".json", delete=False)
        with handle:
            json.dump(mapping, handle, ensure_ascii=False)
        self.addCleanup(Path(handle.name).unlink)
        return handle.name

    def test_shipped_banks_json_keeps_card_last4_out_of_the_public_repo(self):
        raw = json.loads((SKILL_DIR / "banks.json").read_text(encoding="utf-8"))
        for bank_id, bank in raw.items():
            for hint in bank["account_hints"]:
                with self.subTest(bank=bank_id, account=hint["account_name"]):
                    self.assertIsNone(hint["card_last4"])

    def test_without_the_private_file_every_card_last4_is_null(self):
        banks = unattended.load_banks()
        self.assertEqual(set(self._last4_by_account(banks).values()), {None})

    def test_private_file_fills_card_last4_by_account_name(self):
        path = self._write_last4({"台新gogo信用卡": "0101", "永豐幣倍卡 （日圓）": "0402"})
        by_account = self._last4_by_account(unattended.load_banks(last4_path=path))
        self.assertEqual(by_account[("TWD", "台新gogo信用卡")], "0101")
        self.assertEqual(by_account[("JPY", "永豐幣倍卡 （日圓）")], "0402")
        self.assertIsNone(by_account[("TWD", "台新flygo信用卡")])

    def test_account_hints_cli_prints_hints_with_private_last4(self):
        # The unattended agent maps cards from this output; reading banks.json
        # directly would show every card_last4 as null.
        path = self._write_last4({"台新gogo信用卡": "0101"})
        output = io.StringIO()
        with mock.patch.dict("os.environ", {"ZENBILL_CARD_LAST4_PATH": path}), \
                mock.patch("sys.argv", ["unattended.py", "account-hints", "--bank", "taishin"]), \
                redirect_stdout(output):
            unattended.main()
        hints = {hint["account_name"]: hint for hint in json.loads(output.getvalue())["account_hints"]}
        self.assertEqual(hints["台新gogo信用卡"]["card_last4"], "0101")
        self.assertIsNone(hints["台新flygo信用卡"]["card_last4"])

    def test_account_hints_cli_rejects_unknown_bank(self):
        with mock.patch("sys.argv", ["unattended.py", "account-hints", "--bank", "nope"]), \
                redirect_stdout(io.StringIO()), mock.patch("sys.stderr", io.StringIO()):
            with self.assertRaises(SystemExit):
                unattended.main()

    def test_private_file_path_comes_from_the_environment(self):
        path = self._write_last4({"台新flygo信用卡": "0102"})
        with mock.patch.dict("os.environ", {"ZENBILL_CARD_LAST4_PATH": path}):
            by_account = self._last4_by_account(unattended.load_banks())
        self.assertEqual(by_account[("TWD", "台新flygo信用卡")], "0102")

    def test_private_file_rejects_unknown_accounts_and_bad_values(self):
        for mapping in ({"不存在的卡": "0101"}, {"台新gogo信用卡": "101"}, ["0101"]):
            with self.subTest(mapping=mapping):
                with self.assertRaises(unattended.UnattendedError) as raised:
                    unattended.load_banks(last4_path=self._write_last4(mapping))
                self.assertEqual(raised.exception.code, "BANK_CONFIG_INVALID")

    def test_banks_json_with_a_card_last4_is_rejected(self):
        raw = json.loads((SKILL_DIR / "banks.json").read_text(encoding="utf-8"))
        raw["taishin"]["account_hints"][0]["card_last4"] = "0101"
        path = self._write_last4(raw)
        with self.assertRaises(unattended.UnattendedError) as raised:
            unattended.load_banks(path=path)
        self.assertEqual(raised.exception.code, "BANK_CONFIG_INVALID")

    def test_every_card_last4_hint_maps_exactly_one_active_account(self):
        from account_mapping import map_candidate
        from factories import account, candidate

        banks = unattended.load_banks()
        for bank_id, bank in banks.items():
            accounts = [
                account(f"00000000-0000-0000-0000-{index:012d}", hint["account_name"], hint["currency"])
                for index, hint in enumerate(bank["account_hints"])
            ]
            for hint, expected in zip(bank["account_hints"], accounts):
                if hint["card_last4"] is None:
                    continue
                with self.subTest(bank=bank_id, account=hint["account_name"]):
                    mapped = map_candidate(
                        bank_id,
                        candidate(card_last4=hint["card_last4"], currency=hint["currency"], card_name_hint=None),
                        accounts,
                        bank["account_hints"],
                    )
                    self.assertEqual(mapped.account_id, expected["id"])

    def test_config_rejects_invalid_exact_mapping_schema(self):
        cases = []

        invalid = deepcopy(unattended.load_banks())
        invalid["cathay"]["write_enabled"] = True
        cases.append(("write gate", invalid))

        invalid = deepcopy(unattended.load_banks())
        invalid["cathay"]["ocr_enabled"] = True
        cases.append(("obsolete field", invalid))

        invalid = deepcopy(unattended.load_banks())
        invalid["cathay"]["account_hints"][0]["currency"] = "NTD"
        cases.append(("currency", invalid))

        invalid = deepcopy(unattended.load_banks())
        invalid["cathay"]["account_hints"][0]["card_last4"] = "12345"
        cases.append(("last4", invalid))

        invalid = deepcopy(unattended.load_banks())
        invalid["cathay"]["account_hints"][0]["account_name"] = ""
        cases.append(("account name", invalid))

        invalid = deepcopy(unattended.load_banks())
        invalid["cathay"]["account_hints"][0]["card_name_aliases"] = ["Cube", "cube"]
        cases.append(("aliases", invalid))

        invalid = deepcopy(unattended.load_banks())
        invalid["cathay"]["account_hints"].append(
            deepcopy(invalid["cathay"]["account_hints"][0])
        )
        cases.append(("account names", invalid))

        for label, banks in cases:
            with self.subTest(label=label):
                with self.assertRaises(unattended.UnattendedError) as raised:
                    unattended.validate_bank_config(banks)
                self.assertEqual(raised.exception.code, "BANK_CONFIG_INVALID")

    def test_config_uniqueness_is_scoped_by_currency(self):
        banks = deepcopy(unattended.load_banks())
        original = banks["cathay"]["account_hints"][0]
        original["card_name_aliases"] = ["Cube"]
        banks["cathay"]["account_hints"].append({
            "account_name": original["account_name"],
            "currency": "JPY",
            "card_last4": None,
            "card_name_aliases": ["cube"],
        })

        unattended.validate_bank_config(banks)

    def test_ctbc_matches_observed_credit_card_header_only(self):
        banks = unattended.load_banks()
        self.assertEqual(
            banks["ctbc"]["sender_addresses"],
            ["ebill@estats.ctbcbank.com"],
        )
        self.assertEqual(
            unattended.match_bank(
                '"中國信託銀行" <ebill@estats.ctbcbank.com>',
                "中國信託信用卡電子帳單 11511",
            ),
            "ctbc",
        )

    def test_real_statement_headers_match_one_bank(self):
        for sender, subject, expected in self.HEADER_CASES:
            with self.subTest(bank=expected):
                self.assertEqual(unattended.match_bank(sender, subject), expected)

    def test_display_name_header_is_parsed(self):
        self.assertEqual(
            unattended.match_bank(
                '"國泰世華銀行" <service@pxbillrc01.cathaybk.com.tw>',
                "國泰世華銀行信用卡2026年10月電子帳單",
            ),
            "cathay",
        )

    def test_general_bank_statements_and_notices_are_excluded(self):
        for sender, subject in self.NON_CARD_HEADERS:
            with self.subTest(subject=subject):
                with self.assertRaises(unattended.UnattendedError) as raised:
                    unattended.match_bank(sender, subject)
                self.assertEqual(raised.exception.code, "BANK_NOT_SUPPORTED")

    def test_all_current_credit_accounts_map_to_exactly_one_issuer(self):
        for account_name in self.ACCOUNT_NAMES:
            with self.subTest(account_name=account_name):
                self.assertIn(
                    unattended.match_account_bank(account_name),
                    self.EXPECTED_BANK_IDS,
                )

    def test_match_bank_cli_emits_machine_readable_bank_id(self):
        output = io.StringIO()
        argv = [
            "unattended.py",
            "match-bank",
            "--sender", "service@pxbillrc01.cathaybk.com.tw",
            "--subject", "國泰世華銀行信用卡2026年10月電子帳單",
        ]
        with mock.patch("sys.argv", argv), redirect_stdout(output):
            unattended.main()
        self.assertEqual(json.loads(output.getvalue()), {"bank": "cathay"})


class StateTest(unittest.TestCase):
    def test_imported_is_skipped_even_with_legacy_notification_state(self):
        # save_statements sends the notification in the same call now, so an
        # imported attachment never needs a separate notification retry.
        for legacy in ({}, {"notification_status": "failed"}, {"notification_status": "pending"}):
            with self.subTest(legacy=legacy):
                self.assertEqual(unattended.next_action({"status": "imported", **legacy}), "skip")

    def test_idempotency_key_is_a_stable_uuid_per_attachment(self):
        first = unattended.idempotency_key("msg", "1")
        self.assertEqual(first, unattended.idempotency_key("msg", "1"))
        self.assertNotEqual(first, unattended.idempotency_key("msg", "2"))
        self.assertEqual(str(uuid.UUID(first)), first)

    def test_key_cli_prints_the_idempotency_key(self):
        result = self._run_cli("key", "--message-id", "msg", "--part-id", "1")
        self.assertEqual(result, {"key": "msg/1", "idempotency_key": unattended.idempotency_key("msg", "1")})

    def test_state_mark_rejects_notification_fields(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "state.json"
            with self.assertRaises(unattended.UnattendedError):
                unattended.update_state(path, "msg/1", {"status": "imported", "notification_status": "sent"})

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
            unattended.update_state(path, unattended.attachment_key("msg", "1"), record)
            stored = json.loads(path.read_text())
        self.assertEqual(stored["version"], 1)
        self.assertEqual(stored["attachments"]["msg/1"]["error_code"], "PASSWORD_NOT_CONFIGURED")

    def _run_cli(self, *argv):
        output = io.StringIO()
        with mock.patch("sys.argv", ["unattended.py", *argv]), redirect_stdout(output):
            unattended.main()
        return json.loads(output.getvalue())

    def _write_legacy_state(self, path, records):
        path.write_text(json.dumps({"version": 1, "attachments": records}))

    def test_rotating_gmail_attachment_ids_map_to_one_state_record(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "state.json"
            record_path = Path(directory) / "record.json"
            record_path.write_text(json.dumps({"bank": "dbs", "status": "imported"}))
            self._run_cli(
                "state-mark", "--state-file", str(path), "--message-id", "msg",
                "--part-id", "1", "--attachment-id", "ANGjdJ-first", "--record", str(record_path),
            )
            result = self._run_cli(
                "state-action", "--state-file", str(path), "--message-id", "msg",
                "--part-id", "1",
            )
            stored = json.loads(path.read_text())
        self.assertEqual(result["action"], "skip")
        self.assertEqual(list(stored["attachments"]), ["msg/1"])
        self.assertEqual(stored["attachments"]["msg/1"]["attachment_id"], "ANGjdJ-first")
        self.assertEqual(stored["attachments"]["msg/1"]["part_id"], "1")

    def test_state_action_requires_part_id(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "state.json"
            with mock.patch("sys.argv", [
                "unattended.py", "state-action", "--state-file", str(path),
                "--message-id", "msg", "--attachment-id", "ANGjdJ-rotating",
            ]), redirect_stdout(io.StringIO()), mock.patch("sys.stderr", io.StringIO()):
                with self.assertRaises(SystemExit):
                    unattended.main()

    def test_legacy_imported_message_is_not_reimported_under_part_key(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "state.json"
            self._write_legacy_state(path, {
                "msg:ANGjdJ-old-a": {"message_id": "msg", "status": "permanent_error",
                                     "error_code": "AMOUNT_DUE_AMBIGUOUS"},
                "msg:ANGjdJ-old-b": {"message_id": "msg", "status": "imported",
                                     "notification_status": "sent"},
                "other:ANGjdJ-old-c": {"message_id": "other", "status": "retryable_error"},
            })
            result = self._run_cli(
                "state-action", "--state-file", str(path), "--message-id", "msg",
                "--part-id", "1",
            )
        self.assertEqual(result["action"], "skip")
        self.assertEqual(result["record"]["status"], "imported")

    def test_legacy_permanent_error_message_stays_skipped(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "state.json"
            self._write_legacy_state(path, {
                "msg:ANGjdJ-old-a": {"message_id": "msg", "status": "retryable_error"},
                "msg:ANGjdJ-old-b": {"message_id": "msg", "status": "permanent_error"},
            })
            result = self._run_cli(
                "state-action", "--state-file", str(path), "--message-id", "msg",
                "--part-id", "2",
            )
        self.assertEqual(result["action"], "skip")

    def test_unseen_message_is_imported(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "state.json"
            self._write_legacy_state(path, {
                "other:ANGjdJ-old": {"message_id": "other", "status": "imported",
                                     "notification_status": "sent"},
            })
            result = self._run_cli(
                "state-action", "--state-file", str(path), "--message-id", "msg",
                "--part-id", "1",
            )
        self.assertEqual(result["action"], "import")
        self.assertIsNone(result["record"])

    def test_legacy_notification_fields_are_dropped_on_next_mark(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "state.json"
            self._write_legacy_state(path, {
                "msg:ANGjdJ-old": {
                    "message_id": "msg", "bank": "dbs", "status": "imported",
                    "notification_status": "failed", "notification_id": "fixed-uuid",
                    "statements": [{"account_id": "a", "cycle_end": "2026-11-06",
                                    "statement_id": "s"}],
                },
            })
            action = self._run_cli(
                "state-action", "--state-file", str(path), "--message-id", "msg",
                "--part-id", "1",
            )
            record_path = Path(directory) / "record.json"
            record_path.write_text(json.dumps({"status": "imported"}))
            self._run_cli(
                "state-mark", "--state-file", str(path), "--message-id", "msg",
                "--part-id", "1", "--record", str(record_path),
            )
            stored = json.loads(path.read_text())["attachments"]["msg/1"]
        self.assertEqual(action["action"], "skip")
        self.assertEqual(stored["statements"][0]["statement_id"], "s")
        self.assertNotIn("notification_status", stored)
        self.assertNotIn("notification_id", stored)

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


class ExtractionTest(unittest.TestCase):
    def test_ctbc_text_layer_requires_summary_labels(self):
        self.assertFalse(unattended.ctbc_text_layer_usable("115 12 5,280"))
        self.assertTrue(
            unattended.ctbc_text_layer_usable(
                "本期應繳總額 5,280\n結帳日 115/12/07\n卡號末四碼 0202"
            )
        )

    def test_ctbc_broken_text_layer_uses_ocr(self):
        with mock.patch.object(unattended, "_decrypt_pdf") as decrypt, \
                mock.patch.object(unattended, "_extract_text_layer", return_value="broken"), \
                mock.patch.object(
                    unattended,
                    "extract_ctbc_ocr",
                    return_value="本期應繳總額 5,280\n結帳日 115/12/07",
                ) as ocr:
            decrypt.return_value.__enter__.return_value = Path("decrypted.pdf")
            result = unattended.extract_pdf_text(
                Path("statement.pdf"), "bank-secret", bank_id="ctbc"
            )

        self.assertIn("本期應繳總額", result)
        ocr.assert_called_once()

    def test_non_ctbc_never_uses_ctbc_ocr(self):
        with mock.patch.object(unattended, "_decrypt_pdf") as decrypt, \
                mock.patch.object(unattended, "_extract_text_layer", return_value="broken"), \
                mock.patch.object(unattended, "extract_ctbc_ocr") as ocr:
            decrypt.return_value.__enter__.return_value = Path("decrypted.pdf")
            result = unattended.extract_pdf_text(
                Path("statement.pdf"), "bank-secret", bank_id="taishin"
            )

        self.assertEqual(result, "broken")
        ocr.assert_not_called()

    @mock.patch("subprocess.run")
    @mock.patch("shutil.which")
    def test_ctbc_ocr_rasterizes_two_pages_and_runs_fixed_helper(self, which, run):
        which.side_effect = lambda name: f"/usr/bin/{name}"
        run.side_effect = [
            mock.Mock(returncode=0, stdout="", stderr=""),
            mock.Mock(returncode=0, stdout="", stderr=""),
            mock.Mock(returncode=0, stdout="本期應繳總額 5,280", stderr=""),
        ]
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "ctbc-1.png").touch()
            (root / "ctbc-2.png").touch()
            text = unattended.extract_ctbc_ocr(Path("decrypted.pdf"), root)

        self.assertIn("本期應繳總額", text)
        raster_call = run.call_args_list[0].args[0]
        self.assertEqual(raster_call[1:5], ["-f", "1", "-l", "2"])
        self.assertIn("300", raster_call)
        compiler_call = run.call_args_list[1].args[0]
        self.assertTrue(str(compiler_call[-3]).endswith("vision_ocr.swift"))
        self.assertNotIn("password", repr(run.call_args_list))

    @mock.patch("subprocess.run")
    @mock.patch("shutil.which")
    def test_ctbc_ocr_failure_has_stable_safe_code(self, which, run):
        which.side_effect = lambda name: f"/usr/bin/{name}"
        run.return_value = mock.Mock(returncode=1, stdout="", stderr="sensitive details")

        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(unattended.UnattendedError) as raised:
                unattended.extract_ctbc_ocr(Path("decrypted.pdf"), Path(directory))

        self.assertEqual(raised.exception.code, "CTBC_OCR_FAILED")
        self.assertNotIn("sensitive details", str(raised.exception))

    @mock.patch("subprocess.run")
    @mock.patch("shutil.which")
    def test_keychain_reader_uses_fixed_primary_profile(self, which, run):
        which.return_value = "/usr/bin/security"
        run.return_value = mock.Mock(returncode=0, stdout="A123456789\n", stderr="")

        self.assertEqual(
            unattended.read_keychain_secret(unattended.IDENTITY_SERVICE),
            "A123456789",
        )
        self.assertEqual(
            run.call_args.args[0],
            [
                "/usr/bin/security",
                "find-generic-password",
                "-w",
                "-s",
                unattended.IDENTITY_SERVICE,
                "-a",
                "primary",
            ],
        )

    @mock.patch("subprocess.run")
    @mock.patch("shutil.which")
    def test_missing_identity_uses_safe_error(self, which, run):
        which.return_value = "/usr/bin/security"
        run.return_value = mock.Mock(returncode=44, stdout="", stderr="not found")
        with self.assertRaises(unattended.UnattendedError) as raised:
            unattended.read_keychain_secret(unattended.IDENTITY_SERVICE)
        self.assertEqual(raised.exception.code, "IDENTITY_NOT_CONFIGURED")
        self.assertNotIn("not found", str(raised.exception))

    @mock.patch("subprocess.run")
    @mock.patch("shutil.which")
    def test_locked_keychain_is_not_reported_as_missing(self, which, run):
        # `security` exits 36 (errSecInteractionNotAllowed) when the login keychain
        # is locked for this security session, e.g. over SSH.
        which.return_value = "/usr/bin/security"
        run.return_value = mock.Mock(returncode=36, stdout="", stderr="User interaction is not allowed.")
        with self.assertRaises(unattended.UnattendedError) as raised:
            unattended.read_keychain_secret(unattended.IDENTITY_SERVICE)
        self.assertEqual(raised.exception.code, "KEYCHAIN_LOCKED")

    @mock.patch("subprocess.run")
    @mock.patch("shutil.which")
    def test_password_is_only_sent_to_qpdf_stdin(self, which, run):
        which.side_effect = lambda name: f"/opt/homebrew/bin/{name}"
        run.side_effect = [
            mock.Mock(returncode=0, stdout="", stderr=""),
            mock.Mock(returncode=0, stdout="statement text", stderr=""),
        ]
        with tempfile.NamedTemporaryFile(suffix=".pdf") as pdf:
            text = unattended.extract_pdf_text(Path(pdf.name), "bank-secret")

        self.assertEqual(text, "statement text")
        qpdf_call = run.call_args_list[0]
        self.assertNotIn("bank-secret", " ".join(qpdf_call.args[0]))
        self.assertEqual(qpdf_call.kwargs["input"], "bank-secret\n")
        self.assertNotIn("bank-secret", repr(run.call_args_list[1]))

    @mock.patch("subprocess.run")
    @mock.patch("shutil.which")
    def test_qpdf_rejection_falls_back_to_pdfkit_with_password_only_on_stdin(self, which, run):
        which.side_effect = lambda name: f"/usr/bin/{name}"
        run.side_effect = [
            mock.Mock(returncode=2, stdout="", stderr="qpdf rejected"),
            mock.Mock(returncode=0, stdout="", stderr=""),
            mock.Mock(returncode=0, stdout="", stderr=""),
            mock.Mock(returncode=0, stdout="statement text", stderr=""),
        ]

        with tempfile.NamedTemporaryFile(suffix=".pdf") as pdf:
            text = unattended.extract_pdf_text(Path(pdf.name), "bank-secret")

        self.assertEqual(text, "statement text")
        pdfkit_call = run.call_args_list[2]
        self.assertEqual(pdfkit_call.kwargs["input"], "bank-secret\n")
        for call in run.call_args_list:
            self.assertNotIn("bank-secret", " ".join(str(arg) for arg in call.args[0]))

    def test_bank_extraction_derives_password_without_fallback(self):
        with mock.patch.object(unattended, "read_keychain_secret", create=True) as read_secret, \
                mock.patch.object(unattended, "extract_pdf_text") as extract:
            read_secret.side_effect = {
                unattended.IDENTITY_SERVICE: "A123456789",
                unattended.BIRTH_DATE_SERVICE: "19900203",
            }.__getitem__
            extract.return_value = "statement text"
            result = unattended.extract_bank_pdf_text(
                Path("statement.pdf"), "taishin", "2026-10")
        self.assertEqual(result, "statement text")
        extract.assert_called_once_with(
            Path("statement.pdf"), "890203", bank_id="taishin"
        )

    @mock.patch("subprocess.run")
    @mock.patch("shutil.which")
    def test_qpdf_rejection_has_stable_safe_code(self, which, run):
        which.side_effect = lambda name: f"/opt/homebrew/bin/{name}"
        run.side_effect = [
            mock.Mock(returncode=2, stdout="", stderr="qpdf bad password"),
            mock.Mock(returncode=0, stdout="", stderr=""),
            mock.Mock(returncode=2, stdout="", stderr="pdfkit bad password"),
        ]
        with tempfile.NamedTemporaryFile(suffix=".pdf") as pdf:
            with self.assertRaises(unattended.UnattendedError) as raised:
                unattended.extract_pdf_text(Path(pdf.name), "bank-secret")
        self.assertEqual(raised.exception.code, "PDF_PASSWORD_REJECTED")
        self.assertNotIn("bank-secret", str(raised.exception))
        self.assertNotIn("bad password", str(raised.exception))

    def test_credentials_status_never_returns_values(self):
        with mock.patch.object(unattended, "read_keychain_secret", create=True) as read_secret:
            read_secret.side_effect = {
                unattended.IDENTITY_SERVICE: "A123456789",
                unattended.BIRTH_DATE_SERVICE: "19900203",
            }.__getitem__
            status = unattended.credentials_status()
        self.assertEqual(
            status,
            {
                "ok": True,
                "identity": {"configured": True, "valid": True},
                "birth_date": {"configured": True, "valid": True},
            },
        )
        serialized = json.dumps(status)
        self.assertNotIn("A123456789", serialized)
        self.assertNotIn("19900203", serialized)

    def test_credentials_check_cli_emits_only_status(self):
        status = {
            "ok": False,
            "identity": {
                "configured": False,
                "valid": False,
                "error_code": "IDENTITY_NOT_CONFIGURED",
            },
            "birth_date": {"configured": True, "valid": True},
        }
        output = io.StringIO()
        with mock.patch.object(unattended, "credentials_status", return_value=status), \
                mock.patch("sys.argv", ["unattended.py", "credentials-check"]), \
                redirect_stdout(output):
            unattended.main()
        self.assertEqual(json.loads(output.getvalue()), status)

    def test_extract_text_cli_requires_bank_and_statement_month(self):
        output = io.StringIO()
        argv = [
            "unattended.py",
            "extract-text",
            "--bank", "taishin",
            "--statement-month", "2026-10",
            "--input", "statement.pdf",
        ]
        with mock.patch.object(
                unattended,
                "extract_bank_pdf_text",
                return_value="statement text",
        ) as extract, mock.patch("sys.argv", argv), redirect_stdout(output):
            unattended.main()
        self.assertEqual(output.getvalue(), "statement text")
        extract.assert_called_once_with(Path("statement.pdf"), "taishin", "2026-10")

    def test_ctbc_subtotals_cli_emits_verified_parts(self):
        text = (
            "115/11/30     115/11/30            範例電信                    650                0001\n"
            "115/11/06     115/11/09            範例百貨 S                  270                0002                 TW\n"
        )
        output = io.StringIO()
        with tempfile.NamedTemporaryFile("w", encoding="utf-8") as source:
            source.write(text)
            source.flush()
            argv = ["unattended.py", "ctbc-subtotals", "--input", source.name, "--total", "920"]
            with mock.patch("sys.argv", argv), redirect_stdout(output):
                unattended.main()
        result = json.loads(output.getvalue())
        self.assertEqual(result["parts"], [
            {"card_last4": "0001", "amount_due": "650"},
            {"card_last4": "0002", "amount_due": "270"},
        ])

    def test_ctbc_subtotals_cli_mismatch_is_a_safe_error(self):
        with tempfile.NamedTemporaryFile("w", encoding="utf-8") as source:
            source.write("115/11/30     115/11/30            範例電信     650                0001\n"
                         "115/11/06     115/11/09            範例 S       270                0002\n")
            source.flush()
            argv = ["unattended.py", "ctbc-subtotals", "--input", source.name, "--total", "1000"]
            errors = io.StringIO()
            with mock.patch("sys.argv", argv), redirect_stdout(io.StringIO()), mock.patch("sys.stderr", errors):
                with self.assertRaises(SystemExit):
                    unattended.main()
        self.assertEqual(json.loads(errors.getvalue())["error_code"], "COMBINED_SUBTOTAL_MISMATCH")

    ESUN_TEXT = (
        "12/21      12/21   熊本熊卡日本消費回饋                       TWD        -84\n"
        "                   卡號：1234-XXXX-XXXX-0001（熊本熊－範例－正卡）\n"
        "11/25      11/27   範例支付                                   TWD        888\n"
        "                   卡號：1234-XXXX-XXXX-0002（Unicard－正卡）\n"
        "11/29      12/03   範例拉麵                                   TWD        160\n"
        "                   本期合計：                     TWD        964\n"
        "                   卡號：1234-XXXX-XXXX-0001（熊本熊－範例－正卡）\n"
        " 11/20   11/26   EXAMPLE APP   JP   SHIBUYA-KU    11/23   JPY       200.00   JPY      200.00\n"
        "                   本期合計：                     JPY   200.00\n"
    )

    def test_esun_subtotals_cli_emits_verified_parts(self):
        output = io.StringIO()
        with tempfile.NamedTemporaryFile("w", encoding="utf-8") as source:
            source.write(self.ESUN_TEXT)
            source.flush()
            argv = [
                "unattended.py", "esun-subtotals", "--input", source.name,
                "--total", "TWD=964", "--total", "JPY=200.00",
            ]
            with mock.patch("sys.argv", argv), redirect_stdout(output):
                unattended.main()
        result = json.loads(output.getvalue())
        self.assertEqual(result["parts"], [
            {"currency": "TWD", "card_last4": "0001", "amount_due": "804"},
            {"currency": "TWD", "card_last4": "0002", "amount_due": "160"},
            {"currency": "JPY", "card_last4": "0001", "amount_due": "200"},
        ])

    def test_esun_subtotals_cli_mismatch_is_a_safe_error(self):
        with tempfile.NamedTemporaryFile("w", encoding="utf-8") as source:
            source.write(self.ESUN_TEXT)
            source.flush()
            argv = [
                "unattended.py", "esun-subtotals", "--input", source.name,
                "--total", "TWD=1000", "--total", "JPY=200",
            ]
            errors = io.StringIO()
            with mock.patch("sys.argv", argv), redirect_stdout(io.StringIO()), mock.patch("sys.stderr", errors):
                with self.assertRaises(SystemExit):
                    unattended.main()
        self.assertEqual(json.loads(errors.getvalue())["error_code"], "COMBINED_SUBTOTAL_MISMATCH")

    def test_taishin_subtotals_cli_emits_verified_parts(self):
        text = """
                    Richart卡 (卡號末四碼:0101)
115/11/12 115/11/16 全家                                      32        TW
                    Richart卡 (卡號末四碼:0102)
115/11/12 115/11/17 商店                                      10        TW
"""
        output = io.StringIO()
        with tempfile.NamedTemporaryFile("w", encoding="utf-8") as source:
            source.write(text)
            source.flush()
            argv = [
                "unattended.py", "taishin-subtotals",
                "--input", source.name,
                "--total", "42",
            ]
            with mock.patch("sys.argv", argv), redirect_stdout(output):
                unattended.main()

        result = json.loads(output.getvalue())
        self.assertEqual(
            result["parts"],
            [
                {"card_last4": "0101", "amount_due": "32"},
                {"card_last4": "0102", "amount_due": "10"},
            ],
        )
        self.assertTrue(result["matches"])


class SkillContractTest(unittest.TestCase):
    def test_unattended_workflow_preserves_safety_invariants(self):
        skill = (SKILL_DIR / "SKILL.md").read_text(encoding="utf-8")
        required = [
            "## Unattended Workflow",
            "/Users/yuki/openclaw/state/zenbill-credit-card-statement-import.json",
            "MANUAL_CONFLICT",
            "排程**不帶** `confirm`",
            "batch --input",
            "save_statements",
            "idempotency_key",
            "MCP_UNAVAILABLE",
            "account-hints --bank",
            "ACCOUNT_MAPPING_INVALID",
            "完全相同的參數",
            "qpdf --password-file=-",
            "PDFKit fallback",
            "互動式 Workflow",
            "zenbill.statement.identity-number",
            "zenbill.statement.birth-date",
            "account `primary`",
            "identity_full_upper",
            "identity_suffix_2_birth_mmdd",
            "identity_suffix_4_birth_mmdd",
            "--statement-month",
            "IDENTITY_NOT_CONFIGURED",
            "BIRTH_DATE_NOT_CONFIGURED",
            "PDF_PASSWORD_REJECTED",
            "zenbill.credit-card-statement.<bank>",
            "不會自動刪除",
            "中信信用卡帳單只接受精確主旨",
            "中信限定 OCR fallback",
            "前兩頁",
            "run-scoped 暫存目錄",
            "CTBC_OCR_FAILED",
            "一般文字層仍是主要來源",
            "taishin-subtotals",
            "ctbc-subtotals --input",
            "--part-id \"$PART_ID\"",
            "不得用 `attachmentId` 當識別",
        ]
        for marker in required:
            with self.subTest(marker=marker):
                self.assertIn(marker, skill)
        self.assertNotIn("keychain_service", skill)
        self.assertNotIn("Keychain service name", skill)


if __name__ == "__main__":
    unittest.main()
