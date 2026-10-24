#!/usr/bin/env python3
"""Deterministic helpers for unattended credit-card statement imports."""

import argparse
import getpass
import json
import os
import shutil
import subprocess
import sys
import tempfile
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path
from urllib.parse import quote


STATE_VERSION = 1
SKILL_DIR = Path(__file__).resolve().parents[1]
BANKS_PATH = SKILL_DIR / "banks.json"
TERMINAL_STATUSES = {"manual_conflict", "permanent_error"}
VALID_STATUSES = {"imported", "manual_conflict", "retryable_error", "permanent_error"}
VALID_NOTIFICATION_STATUSES = {"pending", "sent", "failed"}
STATE_RECORD_FIELDS = {
    "bank", "message_id", "attachment_id", "first_seen_at", "last_attempt_at",
    "status", "error_code", "statements", "notification_status",
    "notification_id", "last_error_notified_date",
}
SENSITIVE_KEY_PARTS = ("password", "secret", "pdf_text", "statement_text")


class UnattendedError(RuntimeError):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def gmail_window(today):
    start = today.replace(day=1)
    if start.month == 12:
        end = date(start.year + 1, 1, 1)
    else:
        end = date(start.year, start.month + 1, 1)
    return start, end


def attachment_key(message_id, attachment_id):
    return f"{quote(message_id, safe='')}:{quote(attachment_id, safe='')}"


def next_action(record):
    if not record:
        return "import"
    status = record.get("status")
    if status in TERMINAL_STATUSES:
        return "skip"
    if status == "imported":
        return "skip" if record.get("notification_status") == "sent" else "notify"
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
    notification_status = record.get("notification_status")
    if notification_status is not None and notification_status not in VALID_NOTIFICATION_STATUSES:
        raise UnattendedError("STATE_INVALID", "record has an invalid notification status")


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
    previous = state["attachments"].get(key, {})
    saved = dict(previous)
    saved.update(record)
    saved.setdefault("first_seen_at", now)
    saved["last_attempt_at"] = now
    state["attachments"][key] = saved
    _write_state(path, state)
    return saved


def notification_summary(entries):
    lines = []
    for entry in entries:
        amount = Decimal(str(entry["amount_due"]).replace(",", ""))
        currency = entry.get("currency", "TWD")
        amount_text = f"{amount:,.0f}" if amount == amount.to_integral() else f"{amount:,}"
        lines.append(
            f"{entry['bank']} {entry['account_name']}｜{entry['cycle_end']}｜{currency} {amount_text}"
        )
    return "；".join(lines)


def load_banks(path=BANKS_PATH):
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise UnattendedError("BANK_CONFIG_INVALID", f"cannot read bank config: {exc}")
    if not isinstance(data, dict) or not data:
        raise UnattendedError("BANK_CONFIG_INVALID", "bank config must be a non-empty object")
    return data


def _required_program(name):
    path = shutil.which(name)
    if not path:
        raise UnattendedError("DEPENDENCY_MISSING", f"required program is not installed: {name}")
    return path


def extract_pdf_text(pdf_path, keychain_service, keychain_account=None):
    security = _required_program("security")
    qpdf = _required_program("qpdf")
    pdftotext = _required_program("pdftotext")
    account = keychain_account or getpass.getuser()

    password_run = subprocess.run(
        [security, "find-generic-password", "-w", "-s", keychain_service, "-a", account],
        capture_output=True, text=True,
    )
    password = password_run.stdout.rstrip("\r\n")
    if password_run.returncode != 0 or not password:
        raise UnattendedError("PASSWORD_NOT_CONFIGURED", "bank PDF password is not configured")

    with tempfile.TemporaryDirectory(prefix="zenbill-statement-") as directory:
        decrypted = Path(directory) / "decrypted.pdf"
        decrypt_run = subprocess.run(
            [qpdf, str(pdf_path), "--password-file=-", "--decrypt", str(decrypted)],
            input=password + "\n", capture_output=True, text=True,
        )
        password = None
        if decrypt_run.returncode != 0:
            raise UnattendedError("PDF_DECRYPT_FAILED", "qpdf could not decrypt the statement")
        text_run = subprocess.run(
            [pdftotext, "-layout", str(decrypted), "-"],
            capture_output=True, text=True,
        )
        if text_run.returncode != 0:
            raise UnattendedError("PDF_TEXT_EXTRACTION_FAILED", "pdftotext could not read the statement")
        return text_run.stdout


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
    print(json.dumps({"key": attachment_key(args.message_id, args.attachment_id)}))


def cmd_state_action(args):
    key = attachment_key(args.message_id, args.attachment_id)
    record = ensure_state(args.state_file)["attachments"].get(key)
    print(json.dumps({"key": key, "action": next_action(record), "record": record}, ensure_ascii=False))


def cmd_state_mark(args):
    record = _read_json(args.record)
    record["message_id"] = args.message_id
    record["attachment_id"] = args.attachment_id
    key = attachment_key(args.message_id, args.attachment_id)
    saved = update_state(args.state_file, key, record)
    print(json.dumps({"key": key, "record": saved}, ensure_ascii=False, default=str))


def cmd_extract_text(args):
    bank = load_banks().get(args.bank)
    if not bank:
        raise UnattendedError("BANK_NOT_SUPPORTED", f"unsupported bank: {args.bank}")
    sys.stdout.write(extract_pdf_text(Path(args.input), bank["keychain_service"], args.keychain_account))


def cmd_summary(args):
    entries = _read_json(args.input)
    if not isinstance(entries, list) or not entries:
        raise UnattendedError("INVALID_SUMMARY", "summary input must be a non-empty array")
    print(json.dumps({"title": "信用卡帳單已更新", "body": notification_summary(entries)}, ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="cmd", required=True)

    window = sub.add_parser("window")
    window.add_argument("--today")
    window.set_defaults(func=cmd_window)

    key = sub.add_parser("key")
    key.add_argument("--message-id", required=True)
    key.add_argument("--attachment-id", required=True)
    key.set_defaults(func=cmd_key)

    for name, handler in (("state-action", cmd_state_action), ("state-mark", cmd_state_mark)):
        state = sub.add_parser(name)
        state.add_argument("--state-file", required=True)
        state.add_argument("--message-id", required=True)
        state.add_argument("--attachment-id", required=True)
        if name == "state-mark":
            state.add_argument("--record", required=True, help="JSON path, or - for stdin")
        state.set_defaults(func=handler)

    extract = sub.add_parser("extract-text")
    extract.add_argument("--bank", required=True)
    extract.add_argument("--input", required=True)
    extract.add_argument("--keychain-account")
    extract.set_defaults(func=cmd_extract_text)

    summary = sub.add_parser("summary")
    summary.add_argument("--input", required=True, help="JSON array path, or - for stdin")
    summary.set_defaults(func=cmd_summary)

    args = parser.parse_args()
    try:
        args.func(args)
    except (UnattendedError, OSError, json.JSONDecodeError, InvalidOperation) as exc:
        code = exc.code if isinstance(exc, UnattendedError) else "INVALID_INPUT"
        print(json.dumps({"ok": False, "error_code": code, "message": str(exc)}), file=sys.stderr)
        raise SystemExit(2)


if __name__ == "__main__":
    main()
