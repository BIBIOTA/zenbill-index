#!/usr/bin/env python3
"""Deterministic helpers for unattended credit-card statement imports."""

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import uuid
from contextlib import contextmanager
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation
from email.utils import parseaddr
from pathlib import Path
from urllib.parse import quote


SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from ctbc_subtotals import CtbcSubtotalError
from ctbc_subtotals import parse_card_subtotals as parse_ctbc_subtotals
from esun_subtotals import EsunSubtotalError
from esun_subtotals import parse_card_subtotals as parse_esun_subtotals
from taishin_subtotals import TaishinSubtotalError, parse_card_subtotals


STATE_VERSION = 1
SKILL_DIR = Path(__file__).resolve().parents[1]
BANKS_PATH = SKILL_DIR / "banks.json"
# Real card last-4 values stay out of the public repo: banks.json ships every
# card_last4 as null and this private file fills them in by account name.
CARD_LAST4_PATH = Path("~/.config/zenbill/card_last4.json")
CARD_LAST4_ENV = "ZENBILL_CARD_LAST4_PATH"
TERMINAL_STATUSES = {"manual_conflict", "permanent_error"}
# Legacy v1 keys used Gmail attachmentId, which Gmail rotates on every API call.
# When a part-keyed record is missing, inherit the strongest legacy outcome for
# the same message so already-handled mail is not re-imported or re-notified.
LEGACY_STATUS_PRIORITY = ("imported", "manual_conflict", "permanent_error", "retryable_error")
VALID_STATUSES = {"imported", "manual_conflict", "retryable_error", "permanent_error"}
STATE_RECORD_FIELDS = {
    "bank", "message_id", "part_id", "attachment_id", "first_seen_at", "last_attempt_at",
    "status", "error_code", "statements", "last_error_notified_date",
}
# Before save_statements sent the notification itself, a separate notify step
# tracked these; records written then still carry them, and they are dropped on
# the next state-mark.
LEGACY_NOTIFICATION_FIELDS = ("notification_status", "notification_id")
# Fixed namespace so one attachment always yields the same save_statements
# idempotency_key, across runs and machines.
IDEMPOTENCY_NAMESPACE = uuid.UUID("6c3f0d2e-4f1b-5a8e-9b7c-2d1e0f3a4b5c")
SENSITIVE_KEY_PARTS = ("password", "secret", "pdf_text", "statement_text")
PRIMARY_KEYCHAIN_ACCOUNT = "primary"
SECURITY_INTERACTION_NOT_ALLOWED = 36  # `security` exit status when the keychain is locked
IDENTITY_SERVICE = "zenbill.statement.identity-number"
BIRTH_DATE_SERVICE = "zenbill.statement.birth-date"
PASSWORD_STRATEGIES = {
    "identity_full_upper",
    "identity_suffix_2_birth_mmdd",
    "identity_suffix_4_birth_mmdd",
}
CTBC_REQUIRED_TEXT_MARKERS = ("本期應繳", "結帳日")
BANK_CONFIG_FIELDS = {
    "display_name",
    "sender_addresses",
    "subject_patterns",
    "password_strategy",
    "effective_from",
    "account_hints",
}
ACCOUNT_HINT_FIELDS = {
    "account_name", "currency", "card_last4", "card_name_aliases",
}
SUPPORTED_CURRENCIES = {
    "TWD", "USD", "JPY", "EUR", "GBP", "AUD",
    "CAD", "CHF", "HKD", "SGD", "CNY", "KRW",
}
TAIWAN_ID_LETTER_CODES = {
    "A": 10, "B": 11, "C": 12, "D": 13, "E": 14, "F": 15,
    "G": 16, "H": 17, "I": 34, "J": 18, "K": 19, "L": 20,
    "M": 21, "N": 22, "O": 35, "P": 23, "Q": 24, "R": 25,
    "S": 26, "T": 27, "U": 28, "V": 29, "W": 32, "X": 30,
    "Y": 31, "Z": 33,
}


class UnattendedError(RuntimeError):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def normalize_identity_number(value):
    normalized = str(value).strip().upper()
    if not re.fullmatch(r"[A-Z][12][0-9]{8}", normalized):
        raise UnattendedError("IDENTITY_INVALID_FORMAT", "identity number is invalid")
    letter_code = TAIWAN_ID_LETTER_CODES[normalized[0]]
    digits = [int(character) for character in normalized[1:]]
    checksum = letter_code // 10 + (letter_code % 10) * 9
    checksum += sum(digit * weight for digit, weight in zip(digits, range(8, 0, -1)))
    checksum += digits[-1]
    if checksum % 10 != 0:
        raise UnattendedError("IDENTITY_INVALID_FORMAT", "identity number is invalid")
    return normalized


def normalize_birth_date(value):
    normalized = str(value).strip()
    try:
        parsed = datetime.strptime(normalized, "%Y%m%d")
    except ValueError:
        raise UnattendedError("BIRTH_DATE_INVALID_FORMAT", "birth date is invalid") from None
    if parsed.strftime("%Y%m%d") != normalized:
        raise UnattendedError("BIRTH_DATE_INVALID_FORMAT", "birth date is invalid")
    return normalized


def _validate_statement_month(value):
    try:
        parsed = datetime.strptime(value, "%Y-%m")
    except (TypeError, ValueError):
        raise UnattendedError("PASSWORD_RULE_UNSUPPORTED", "statement month is invalid") from None
    if parsed.strftime("%Y-%m") != value:
        raise UnattendedError("PASSWORD_RULE_UNSUPPORTED", "statement month is invalid")
    return value


def derive_pdf_password(bank, statement_month, secret_reader):
    strategy = bank.get("password_strategy")
    if strategy not in PASSWORD_STRATEGIES:
        raise UnattendedError("PASSWORD_RULE_UNSUPPORTED", "bank password rule is unsupported")
    month = _validate_statement_month(statement_month)
    effective_from = bank.get("effective_from")
    if effective_from is not None:
        effective = _validate_statement_month(effective_from)
        if month < effective:
            raise UnattendedError("PASSWORD_RULE_UNSUPPORTED", "bank password rule is unsupported")

    identity = normalize_identity_number(secret_reader(IDENTITY_SERVICE))
    if strategy == "identity_full_upper":
        return identity

    birth_date = normalize_birth_date(secret_reader(BIRTH_DATE_SERVICE))
    suffix_length = 2 if strategy == "identity_suffix_2_birth_mmdd" else 4
    return identity[-suffix_length:] + birth_date[4:]


def gmail_window(today):
    start = today.replace(day=1)
    if start.month == 12:
        end = date(start.year + 1, 1, 1)
    else:
        end = date(start.year, start.month + 1, 1)
    return start, end


def attachment_key(message_id, part_id):
    """Stable state key: Gmail message id plus the MIME partId of the PDF.

    Gmail attachmentId values change on every messages.get call, so they must
    never be part of the key. Legacy keys used ':' as separator; '/' keeps the
    two formats disjoint (both components are percent-encoded).
    """
    return f"{quote(message_id, safe='')}/{quote(part_id, safe='')}"


def idempotency_key(message_id, part_id):
    """save_statements idempotency_key: one fixed UUID per PDF attachment, so a
    retried import never sends the 「信用卡帳單已更新」notification twice."""
    return str(uuid.uuid5(IDEMPOTENCY_NAMESPACE, attachment_key(message_id, part_id)))


def _legacy_record(attachments, message_id):
    candidates = [
        record for key, record in attachments.items()
        if "/" not in key and record.get("message_id") == message_id
        and record.get("status") in LEGACY_STATUS_PRIORITY
    ]
    if not candidates:
        return None

    def rank(record):
        return (-LEGACY_STATUS_PRIORITY.index(record["status"]), record.get("last_attempt_at", ""))

    inherited = dict(max(candidates, key=rank))
    inherited.pop("attachment_id", None)
    return inherited


def lookup_record(state, message_id, part_id):
    attachments = state["attachments"]
    record = attachments.get(attachment_key(message_id, part_id))
    if record is not None:
        return record
    return _legacy_record(attachments, message_id)


def next_action(record):
    if not record:
        return "import"
    status = record.get("status")
    if status in TERMINAL_STATUSES or status == "imported":
        return "skip"
    return "import"


def should_notify_error(record, today):
    return record.get("last_error_notified_date") != today.isoformat()


def _contains_sensitive_key(value):
    if isinstance(value, dict):
        for key, nested in value.items():
            lowered = str(key).lower()
            if any(part in lowered for part in SENSITIVE_KEY_PARTS):
                return True
            if _contains_sensitive_key(nested):
                return True
    elif isinstance(value, list):
        return any(_contains_sensitive_key(item) for item in value)
    return False


def load_state(path):
    path = Path(path)
    if not path.exists():
        return {"version": STATE_VERSION, "attachments": {}}
    try:
        state = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise UnattendedError("STATE_INVALID", f"cannot read state: {exc}")
    if state.get("version") != STATE_VERSION or not isinstance(state.get("attachments"), dict):
        raise UnattendedError("STATE_INVALID", "unsupported state schema")
    return state


def _validate_record(record):
    if not isinstance(record, dict):
        raise UnattendedError("STATE_INVALID", "record must be an object")
    unknown = set(record) - STATE_RECORD_FIELDS
    if unknown:
        raise UnattendedError("STATE_INVALID", f"unsupported record fields: {', '.join(sorted(unknown))}")
    if _contains_sensitive_key(record):
        raise UnattendedError("SENSITIVE_STATE", "record contains a forbidden sensitive field")
    if record.get("status") not in VALID_STATUSES:
        raise UnattendedError("STATE_INVALID", "record has an invalid status")


def _write_state(path, state):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=path.parent,
                                         prefix=f".{path.name}.", delete=False) as output:
            temporary = Path(output.name)
            os.chmod(temporary, 0o600)
            json.dump(state, output, ensure_ascii=False, indent=2, sort_keys=True)
            output.write("\n")
            output.flush()
            os.fsync(output.fileno())
        os.replace(temporary, path)
        temporary = None
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def ensure_state(path):
    path = Path(path)
    state = load_state(path)
    if not path.exists():
        _write_state(path, state)
    return state


def update_state(path, key, record):
    path = Path(path)
    _validate_record(record)
    state = load_state(path)
    now = datetime.now(timezone.utc).isoformat()
    previous = state["attachments"].get(key)
    if previous is None and record.get("message_id"):
        previous = _legacy_record(state["attachments"], record["message_id"])
    previous = previous or {}
    saved = dict(previous)
    for legacy in LEGACY_NOTIFICATION_FIELDS:
        saved.pop(legacy, None)
    saved.update(record)
    saved.setdefault("first_seen_at", now)
    saved["last_attempt_at"] = now
    state["attachments"][key] = saved
    _write_state(path, state)
    return saved


def card_last4_path():
    override = os.environ.get(CARD_LAST4_ENV)
    return Path(override or CARD_LAST4_PATH).expanduser()


def load_banks(path=BANKS_PATH, last4_path=None):
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise UnattendedError("BANK_CONFIG_INVALID", f"cannot read bank config: {exc}")
    if not isinstance(data, dict) or not data:
        raise UnattendedError("BANK_CONFIG_INVALID", "bank config must be a non-empty object")
    validate_bank_config(data)
    if any(isinstance(bank, dict) and any(
            isinstance(hint, dict) and hint.get("card_last4") is not None
            for hint in bank.get("account_hints", [])) for bank in data.values()):
        raise UnattendedError(
            "BANK_CONFIG_INVALID",
            "card_last4 must be null in banks.json; real values go in the private card_last4 file",
        )
    apply_card_last4(data, card_last4_path() if last4_path is None else Path(last4_path))
    validate_bank_config(data)
    return data


def apply_card_last4(banks, path):
    """Fill card_last4 from the private {account_name: last4} file, if present.

    Without the file every card_last4 stays null, so statements identified only
    by last-4 quarantine as ACCOUNT_MAPPING_MISSING instead of guessing.
    """
    if not path.exists():
        return
    try:
        mapping = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise UnattendedError("BANK_CONFIG_INVALID", f"cannot read card_last4 file: {exc}")
    if not isinstance(mapping, dict):
        raise UnattendedError("BANK_CONFIG_INVALID", "card_last4 file must be an object")
    hints_by_name = {}
    for bank in banks.values():
        for hint in bank["account_hints"]:
            hints_by_name.setdefault(hint["account_name"], []).append(hint)
    for account_name, last4 in mapping.items():
        if account_name not in hints_by_name:
            raise UnattendedError(
                "BANK_CONFIG_INVALID", "card_last4 file names an unknown account"
            )
        if not isinstance(last4, str) or not re.fullmatch(r"[0-9]{4}", last4):
            raise UnattendedError("BANK_CONFIG_INVALID", "card_last4 file has an invalid value")
        for hint in hints_by_name[account_name]:
            hint["card_last4"] = last4


def validate_bank_config(banks):
    if not isinstance(banks, dict) or not banks:
        raise UnattendedError("BANK_CONFIG_INVALID", "bank config must be a non-empty object")
    for bank_id, bank in banks.items():
        if not isinstance(bank_id, str) or not re.fullmatch(r"[a-z0-9]+", bank_id):
            raise UnattendedError("BANK_CONFIG_INVALID", "bank id is invalid")
        if not isinstance(bank, dict) or set(bank) != BANK_CONFIG_FIELDS:
            raise UnattendedError("BANK_CONFIG_INVALID", f"bank config fields are invalid: {bank_id}")
        if not isinstance(bank["display_name"], str) or not bank["display_name"].strip():
            raise UnattendedError("BANK_CONFIG_INVALID", f"bank display name is invalid: {bank_id}")
        for field in ("sender_addresses", "subject_patterns"):
            values = bank[field]
            if not isinstance(values, list) or not all(
                    isinstance(value, str) and value for value in values):
                raise UnattendedError("BANK_CONFIG_INVALID", f"bank {field} is invalid: {bank_id}")
        if bool(bank["sender_addresses"]) != bool(bank["subject_patterns"]):
            raise UnattendedError(
                "BANK_CONFIG_INVALID",
                f"bank statement matchers must both be configured or disabled: {bank_id}",
            )
        hints = bank["account_hints"]
        if not isinstance(hints, list) or not hints:
            raise UnattendedError("BANK_CONFIG_INVALID", f"bank account_hints is invalid: {bank_id}")
        account_names = set()
        aliases = set()
        for hint in hints:
            if not isinstance(hint, dict) or set(hint) != ACCOUNT_HINT_FIELDS:
                raise UnattendedError(
                    "BANK_CONFIG_INVALID", f"bank account hint fields are invalid: {bank_id}"
                )
            account_name = hint["account_name"]
            if (not isinstance(account_name, str) or not account_name.strip()
                    or account_name != account_name.strip()):
                raise UnattendedError(
                    "BANK_CONFIG_INVALID", f"bank account name is invalid: {bank_id}"
                )
            currency = hint["currency"]
            if not isinstance(currency, str) or currency not in SUPPORTED_CURRENCIES:
                raise UnattendedError(
                    "BANK_CONFIG_INVALID", f"bank account currency is invalid: {bank_id}"
                )
            account_key = (currency, account_name)
            if account_key in account_names:
                raise UnattendedError(
                    "BANK_CONFIG_INVALID", f"bank account name is invalid: {bank_id}"
                )
            account_names.add(account_key)
            last4 = hint["card_last4"]
            if last4 is not None and (
                    not isinstance(last4, str) or not re.fullmatch(r"[0-9]{4}", last4)):
                raise UnattendedError(
                    "BANK_CONFIG_INVALID", f"bank card_last4 is invalid: {bank_id}"
                )
            hint_aliases = hint["card_name_aliases"]
            if not isinstance(hint_aliases, list):
                raise UnattendedError(
                    "BANK_CONFIG_INVALID", f"bank card_name_aliases is invalid: {bank_id}"
                )
            for alias in hint_aliases:
                folded = alias.casefold() if isinstance(alias, str) else None
                alias_key = (currency, folded)
                if (not isinstance(alias, str) or not alias.strip() or alias != alias.strip()
                        or alias_key in aliases):
                    raise UnattendedError(
                        "BANK_CONFIG_INVALID", f"bank card_name_aliases is invalid: {bank_id}"
                    )
                aliases.add(alias_key)
        if any(address != address.lower() for address in bank["sender_addresses"]):
            raise UnattendedError("BANK_CONFIG_INVALID", f"bank sender address is invalid: {bank_id}")
        if bank["password_strategy"] not in PASSWORD_STRATEGIES:
            raise UnattendedError("BANK_CONFIG_INVALID", f"bank password strategy is invalid: {bank_id}")
        if bank["effective_from"] is not None:
            _validate_statement_month(bank["effective_from"])
        try:
            for pattern in bank["subject_patterns"]:
                if not pattern.startswith("^") or not pattern.endswith("$"):
                    raise re.error("subject pattern must be anchored")
                re.compile(pattern)
        except re.error:
            raise UnattendedError("BANK_CONFIG_INVALID", f"bank regex is invalid: {bank_id}") from None


def _unique_bank_match(matches):
    if not matches:
        raise UnattendedError("BANK_NOT_SUPPORTED", "no supported bank matched")
    if len(matches) != 1:
        raise UnattendedError("BANK_MATCH_AMBIGUOUS", "multiple supported banks matched")
    return matches[0]


def match_bank(sender, subject, banks=None):
    banks = load_banks() if banks is None else banks
    validate_bank_config(banks)
    address = parseaddr(sender)[1].lower()
    matches = []
    for bank_id, bank in banks.items():
        if address not in bank["sender_addresses"]:
            continue
        if any(re.fullmatch(pattern, subject) for pattern in bank["subject_patterns"]):
            matches.append(bank_id)
    return _unique_bank_match(matches)


def match_account_bank(account_name, banks=None):
    banks = load_banks() if banks is None else banks
    validate_bank_config(banks)
    matches = [
        bank_id
        for bank_id, bank in banks.items()
        if any(hint["account_name"] == account_name for hint in bank["account_hints"])
    ]
    return _unique_bank_match(matches)


def _required_program(name):
    path = shutil.which(name)
    if not path:
        raise UnattendedError("DEPENDENCY_MISSING", f"required program is not installed: {name}")
    return path


def read_keychain_secret(service):
    security = _required_program("security")
    result = subprocess.run(
        [
            security,
            "find-generic-password",
            "-w",
            "-s",
            service,
            "-a",
            PRIMARY_KEYCHAIN_ACCOUNT,
        ],
        capture_output=True,
        text=True,
    )
    value = result.stdout.rstrip("\r\n")
    if result.returncode == 0 and value:
        return value
    if result.returncode == SECURITY_INTERACTION_NOT_ALLOWED:
        raise UnattendedError(
            "KEYCHAIN_LOCKED",
            "login keychain is locked for this session (e.g. SSH); "
            "run `security unlock-keychain` in this session or use the GUI session",
        )
    if service == IDENTITY_SERVICE:
        code = "IDENTITY_NOT_CONFIGURED"
        label = "identity number"
    elif service == BIRTH_DATE_SERVICE:
        code = "BIRTH_DATE_NOT_CONFIGURED"
        label = "birth date"
    else:
        code = "PASSWORD_RULE_UNSUPPORTED"
        label = "credential"
    raise UnattendedError(code, f"{label} is not configured")


def derive_bank_password(bank_id, statement_month, banks=None):
    banks = load_banks() if banks is None else banks
    bank = banks.get(bank_id)
    if bank is None:
        raise UnattendedError("BANK_NOT_SUPPORTED", "unsupported bank")
    return derive_pdf_password(bank, statement_month, read_keychain_secret)


def credentials_status():
    result = {"ok": True}
    items = (
        ("identity", IDENTITY_SERVICE, normalize_identity_number),
        ("birth_date", BIRTH_DATE_SERVICE, normalize_birth_date),
    )
    for name, service, validator in items:
        try:
            value = read_keychain_secret(service)
        except UnattendedError as exc:
            result[name] = {"configured": False, "valid": False, "error_code": exc.code}
            result["ok"] = False
            continue
        try:
            validator(value)
        except UnattendedError as exc:
            result[name] = {"configured": True, "valid": False, "error_code": exc.code}
            result["ok"] = False
        else:
            result[name] = {"configured": True, "valid": True}
        finally:
            value = None
    return result


@contextmanager
def _decrypt_pdf(pdf_path, password):
    qpdf = _required_program("qpdf")

    with tempfile.TemporaryDirectory(prefix="zenbill-statement-") as directory:
        decrypted = Path(directory) / "decrypted.pdf"
        try:
            decrypt_run = subprocess.run(
                [qpdf, str(pdf_path), "--password-file=-", "--decrypt", str(decrypted)],
                input=password + "\n", capture_output=True, text=True,
            )
            if decrypt_run.returncode != 0:
                clang = _required_program("clang")
                helper = Path(directory) / "pdfkit-unlock"
                source = Path(__file__).with_name("pdfkit_unlock.m")
                compile_run = subprocess.run(
                    [
                        clang,
                        "-fobjc-arc",
                        "-framework", "Foundation",
                        "-framework", "PDFKit",
                        str(source),
                        "-o", str(helper),
                    ],
                    capture_output=True,
                    text=True,
                )
                if compile_run.returncode != 0:
                    raise UnattendedError(
                        "PDF_TEXT_EXTRACTION_FAILED",
                        "PDFKit unlock helper could not be compiled",
                    )
                pdfkit_run = subprocess.run(
                    [str(helper), str(pdf_path), str(decrypted)],
                    input=password + "\n",
                    capture_output=True,
                    text=True,
                )
                if pdfkit_run.returncode == 2:
                    raise UnattendedError(
                        "PDF_PASSWORD_REJECTED",
                        "statement password was rejected",
                    )
                if pdfkit_run.returncode != 0:
                    raise UnattendedError(
                        "PDF_TEXT_EXTRACTION_FAILED",
                        "PDFKit could not unlock the statement",
                    )
        finally:
            password = None
        yield decrypted


def _extract_text_layer(decrypted):
    pdftotext = _required_program("pdftotext")
    text_run = subprocess.run(
        [pdftotext, "-layout", str(decrypted), "-"],
        capture_output=True, text=True,
    )
    if text_run.returncode != 0:
        raise UnattendedError(
            "PDF_TEXT_EXTRACTION_FAILED",
            "pdftotext could not read the statement",
        )
    return text_run.stdout


def ctbc_text_layer_usable(text):
    return all(marker in text for marker in CTBC_REQUIRED_TEXT_MARKERS)


def extract_ctbc_ocr(decrypted_pdf, directory):
    pdftoppm = _required_program("pdftoppm")
    swiftc = _required_program("swiftc")
    prefix = Path(directory) / "ctbc"
    raster_run = subprocess.run(
        [
            pdftoppm,
            "-f", "1",
            "-l", "2",
            "-r", "300",
            "-png",
            str(decrypted_pdf),
            str(prefix),
        ],
        capture_output=True,
        text=True,
    )
    if raster_run.returncode != 0:
        raise UnattendedError("CTBC_OCR_FAILED", "CTBC statement rasterization failed")

    images = sorted(Path(directory).glob("ctbc-*.png"))
    if not images:
        raise UnattendedError("CTBC_OCR_FAILED", "CTBC statement rasterization failed")

    helper = Path(directory) / "vision-ocr"
    source = Path(__file__).with_name("vision_ocr.swift")
    compile_run = subprocess.run(
        [
            swiftc,
            "-framework", "Vision",
            "-framework", "ImageIO",
            "-framework", "CoreGraphics",
            str(source),
            "-o", str(helper),
        ],
        capture_output=True,
        text=True,
    )
    if compile_run.returncode != 0:
        raise UnattendedError("CTBC_OCR_FAILED", "Vision OCR helper could not be compiled")

    ocr_run = subprocess.run(
        [str(helper), *(str(image) for image in images)],
        capture_output=True,
        text=True,
    )
    if ocr_run.returncode != 0 or not ocr_run.stdout.strip():
        raise UnattendedError("CTBC_OCR_FAILED", "Vision OCR could not read the statement")
    return ocr_run.stdout


def extract_pdf_text(pdf_path, password, bank_id=None):
    with _decrypt_pdf(pdf_path, password) as decrypted:
        text = _extract_text_layer(decrypted)
        if bank_id != "ctbc" or ctbc_text_layer_usable(text):
            return text
        ocr_text = extract_ctbc_ocr(decrypted, decrypted.parent)
        return f"{text}\n\n--- CTBC OCR pages 1-2 ---\n{ocr_text}"


def extract_bank_pdf_text(pdf_path, bank_id, statement_month):
    password = derive_bank_password(bank_id, statement_month)
    try:
        return extract_pdf_text(pdf_path, password, bank_id=bank_id)
    finally:
        password = None


def _read_json(path):
    if path == "-":
        return json.load(sys.stdin)
    with open(path, encoding="utf-8") as source:
        return json.load(source)


def cmd_window(args):
    today = date.fromisoformat(args.today) if args.today else date.today()
    start, end = gmail_window(today)
    print(json.dumps({"after": start.isoformat(), "before": end.isoformat()}))


def cmd_key(args):
    print(json.dumps({
        "key": attachment_key(args.message_id, args.part_id),
        "idempotency_key": idempotency_key(args.message_id, args.part_id),
    }))


def cmd_match_bank(args):
    print(json.dumps({"bank": match_bank(args.sender, args.subject)}))


def cmd_account_hints(args):
    banks = load_banks()
    if args.bank not in banks:
        raise UnattendedError("BANK_UNKNOWN", f"no bank config for {args.bank}")
    print(json.dumps({"bank": args.bank, "account_hints": banks[args.bank]["account_hints"]},
                     ensure_ascii=False))


def cmd_state_action(args):
    key = attachment_key(args.message_id, args.part_id)
    record = lookup_record(ensure_state(args.state_file), args.message_id, args.part_id)
    print(json.dumps({"key": key, "action": next_action(record), "record": record}, ensure_ascii=False))


def cmd_state_mark(args):
    record = _read_json(args.record)
    record["message_id"] = args.message_id
    record["part_id"] = args.part_id
    if args.attachment_id:
        record["attachment_id"] = args.attachment_id
    key = attachment_key(args.message_id, args.part_id)
    saved = update_state(args.state_file, key, record)
    print(json.dumps({"key": key, "record": saved}, ensure_ascii=False, default=str))


def cmd_extract_text(args):
    sys.stdout.write(extract_bank_pdf_text(Path(args.input), args.bank, args.statement_month))


def cmd_credentials_check(_args):
    print(json.dumps(credentials_status()))


def cmd_taishin_subtotals(args):
    with open(args.input, encoding="utf-8") as source:
        text = source.read()
    try:
        total = Decimal(args.total.replace(",", ""))
        result = parse_card_subtotals(text, total)
    except TaishinSubtotalError as exc:
        raise UnattendedError(exc.code, str(exc)) from exc
    print(json.dumps(result, ensure_ascii=False))


def cmd_ctbc_subtotals(args):
    with open(args.input, encoding="utf-8") as source:
        text = source.read()
    try:
        total = Decimal(args.total.replace(",", ""))
        result = parse_ctbc_subtotals(text, total)
    except CtbcSubtotalError as exc:
        raise UnattendedError(exc.code, str(exc)) from exc
    print(json.dumps(result, ensure_ascii=False))


def _currency_totals(values):
    totals = {}
    for value in values:
        currency, sep, amount = value.partition("=")
        currency = currency.strip().upper()
        if not sep or not currency or currency in totals:
            raise UnattendedError("INVALID_INPUT", "--total must be CURRENCY=AMOUNT, once per currency")
        totals[currency] = Decimal(amount.strip().replace(",", ""))
    return totals


def cmd_esun_subtotals(args):
    with open(args.input, encoding="utf-8") as source:
        text = source.read()
    try:
        result = parse_esun_subtotals(text, _currency_totals(args.total))
    except EsunSubtotalError as exc:
        raise UnattendedError(exc.code, str(exc)) from exc
    print(json.dumps(result, ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="cmd", required=True)

    window = sub.add_parser("window")
    window.add_argument("--today")
    window.set_defaults(func=cmd_window)

    key = sub.add_parser("key")
    key.add_argument("--message-id", required=True)
    key.add_argument("--part-id", required=True)
    key.set_defaults(func=cmd_key)

    bank_match = sub.add_parser("match-bank")
    bank_match.add_argument("--sender", required=True)
    bank_match.add_argument("--subject", required=True)
    bank_match.set_defaults(func=cmd_match_bank)

    hints = sub.add_parser("account-hints")
    hints.add_argument("--bank", required=True, help="bank id from match-bank")
    hints.set_defaults(func=cmd_account_hints)

    for name, handler in (("state-action", cmd_state_action), ("state-mark", cmd_state_mark)):
        state = sub.add_parser(name)
        state.add_argument("--state-file", required=True)
        state.add_argument("--message-id", required=True)
        state.add_argument("--part-id", required=True,
                           help="Gmail MIME partId of the PDF (stable; attachmentId is not)")
        if name == "state-mark":
            state.add_argument("--attachment-id",
                               help="optional: last-seen Gmail attachmentId, stored but never keyed")
            state.add_argument("--record", required=True, help="JSON path, or - for stdin")
        state.set_defaults(func=handler)

    extract = sub.add_parser("extract-text")
    extract.add_argument("--bank", required=True)
    extract.add_argument("--statement-month", required=True)
    extract.add_argument("--input", required=True)
    extract.set_defaults(func=cmd_extract_text)

    credentials = sub.add_parser("credentials-check")
    credentials.set_defaults(func=cmd_credentials_check)

    taishin = sub.add_parser("taishin-subtotals")
    taishin.add_argument("--input", required=True, help="extracted layout text path")
    taishin.add_argument("--total", required=True, help="declared integrated TWD total")
    taishin.set_defaults(func=cmd_taishin_subtotals)

    ctbc = sub.add_parser("ctbc-subtotals")
    ctbc.add_argument("--input", required=True, help="extract-text output path")
    ctbc.add_argument("--total", required=True, help="declared 本期新增 TWD total")
    ctbc.set_defaults(func=cmd_ctbc_subtotals)

    esun = sub.add_parser("esun-subtotals")
    esun.add_argument("--input", required=True, help="extract-text output path")
    esun.add_argument(
        "--total", required=True, action="append",
        help="declared 本期新增款項 per payment currency, e.g. TWD=2803; repeat per currency",
    )
    esun.set_defaults(func=cmd_esun_subtotals)

    args = parser.parse_args()
    try:
        args.func(args)
    except (UnattendedError, OSError, json.JSONDecodeError, InvalidOperation) as exc:
        code = exc.code if isinstance(exc, UnattendedError) else "INVALID_INPUT"
        print(json.dumps({"ok": False, "error_code": code, "message": str(exc)}), file=sys.stderr)
        raise SystemExit(2)


if __name__ == "__main__":
    main()
