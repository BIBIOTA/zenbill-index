#!/usr/bin/env python3
"""Pure helpers for importing a bank credit-card statement into ZenBill.

Nothing here touches a database: reading accounts, saving statements and the
「信用卡帳單已更新」notification all go through the ZenBill MCP tools
(list_accounts, get_statement, save_statements). Subcommands print JSON:

    cycle     --closing-day N --statement-date YYYY-MM-DD
        The ZenBill cycle whose end is the latest one on or before the bank's
        statement date, plus gap_days and needs_confirmation (gap > 7 days).

    combined  --total X --part NAME=X [--part NAME=X ...]
        整合帳單: checks that the per-card 本期新增 subtotals add up to the
        statement's single 應繳總額 and prints the note to store.

    batch     --input PATH|-
        Validates {"entries": [...]} (one row per account and cycle) and prints
        the matching save_statements arguments: {"statements": [...]}.

    self-test
        Checks the cycle arithmetic against cases taken from the Go
        domain.BillingCycleAt, and the batch → save_statements shape.

Cycle rules mirror backend/internal/domain/billing_cycle.go: the cycle closing
in month (y, m) ends on time.Date(y, m, closingDay) and starts on
time.Date(y, m-1, closingDay+1), both normalized the Go way, so closing day 31
in a short month rolls over into the next month (Feb 31 2026 → Mar 3).
"""
import argparse
import json
import re
import sys
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation

MAX_GAP_DAYS = 7
UUID_RE = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")


# ---------------------------------------------------------------- cycle math

def go_date(y: int, m: int, d: int) -> date:
    """time.Date(y, m, d) at midnight: month and day overflow normalize forward."""
    y += (m - 1) // 12
    m = (m - 1) % 12 + 1
    return date(y, m, 1) + timedelta(days=d - 1)


def cycle_closing_in(y: int, m: int, closing_day: int):
    """(start, end) of the cycle that closes in month (y, m)."""
    return go_date(y, m - 1, closing_day + 1), go_date(y, m, closing_day)


def billing_cycle_at(today: date, closing_day: int, offset: int):
    """Line-for-line port of domain.BillingCycleAt."""
    end_month = today.month + (1 if today.day > closing_day else 0) + offset
    first = go_date(today.year, end_month, 1)
    return cycle_closing_in(first.year, first.month, closing_day)


def _cycles_around(d: date, closing_day: int):
    # Ends are monotonic in (y, m); a rolled-over end is at most 3 days into
    # the next month, so these months cover every end within ±2 months of d.
    for k in range(-3, 3):
        yield cycle_closing_in(d.year, d.month + k, closing_day)


def cycle_on_or_before(d: date, closing_day: int):
    """The cycle with the latest end on or before d."""
    return max((c for c in _cycles_around(d, closing_day) if c[1] <= d), key=lambda c: c[1])


def previous_cycle(cycle_end: date, closing_day: int):
    return cycle_on_or_before(cycle_end - timedelta(days=1), closing_day)


def is_cycle_end(d: date, closing_day: int) -> bool:
    return any(end == d for _, end in _cycles_around(d, closing_day))


# ------------------------------------------------------------- arg checking

def arg_uuid(s: str) -> str:
    if not UUID_RE.match(s):
        raise argparse.ArgumentTypeError(f"not a UUID: {s}")
    return s.lower()


def arg_date(s: str) -> date:
    try:
        return date.fromisoformat(s)
    except ValueError:
        raise argparse.ArgumentTypeError(f"not YYYY-MM-DD: {s}")


def arg_amount(s: str) -> Decimal:
    try:
        v = Decimal(s.replace(",", ""))
    except InvalidOperation:
        raise argparse.ArgumentTypeError(f"not a number: {s}")
    if not v.is_finite():
        raise argparse.ArgumentTypeError(f"not a number: {s}")
    return v


# --------------------------------------------------------------- subcommands

def cmd_cycle(args):
    start, end = cycle_on_or_before(args.statement_date, args.closing_day)
    gap = (args.statement_date - end).days
    print(json.dumps({
        "cycle_start": start.isoformat(), "cycle_end": end.isoformat(),
        "statement_date": args.statement_date.isoformat(), "gap_days": gap,
        "needs_confirmation": gap > MAX_GAP_DAYS,
    }, indent=1))


OPTIONAL = ["minimum_due", "due_date", "statement_date", "previous_balance",
            "payments_credited", "new_charges", "note"]

BATCH_REQUIRED = {"account_id", "cycle_end", "amount_due"}
BATCH_ALLOWED = BATCH_REQUIRED | set(OPTIONAL)
BATCH_AMOUNT_FIELDS = {"amount_due", "minimum_due", "previous_balance",
                       "payments_credited", "new_charges"}
BATCH_DATE_FIELDS = {"cycle_end", "due_date", "statement_date"}


class BatchInputError(ValueError):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def _batch_error(code: str, message: str):
    raise BatchInputError(code, message)


def validate_batch_payload(payload):
    if not isinstance(payload, dict) or set(payload) != {"entries"}:
        _batch_error("INVALID_PAYLOAD", "payload must contain only an entries array")
    raw_entries = payload["entries"]
    if not isinstance(raw_entries, list) or not raw_entries:
        _batch_error("INVALID_PAYLOAD", "entries must be a non-empty array")

    entries = []
    seen = set()
    for index, raw in enumerate(raw_entries):
        if not isinstance(raw, dict):
            _batch_error("INVALID_ENTRY", f"entry {index} must be an object")
        unknown = set(raw) - BATCH_ALLOWED
        if unknown:
            _batch_error("UNKNOWN_FIELD", f"entry {index} has unsupported fields: {', '.join(sorted(unknown))}")
        missing = BATCH_REQUIRED - set(raw)
        if missing:
            _batch_error("MISSING_FIELD", f"entry {index} is missing: {', '.join(sorted(missing))}")

        normalized = {}
        try:
            normalized["account_id"] = arg_uuid(str(raw["account_id"]))
            for name in BATCH_DATE_FIELDS:
                value = raw.get(name)
                normalized[name] = arg_date(str(value)) if value is not None else None
            for name in BATCH_AMOUNT_FIELDS:
                value = raw.get(name)
                normalized[name] = arg_amount(str(value)) if value is not None else None
        except argparse.ArgumentTypeError as exc:
            _batch_error("INVALID_FIELD", f"entry {index}: {exc}")

        note = raw.get("note")
        if note is not None and not isinstance(note, str):
            _batch_error("INVALID_FIELD", f"entry {index}: note must be a string or null")
        normalized["note"] = note

        key = (normalized["account_id"], normalized["cycle_end"])
        if key in seen:
            _batch_error("DUPLICATE_ENTRY", f"entry {index} duplicates account_id and cycle_end")
        seen.add(key)
        entries.append(normalized)
    return entries


def _json_amount(value: Decimal):
    """save_statements takes JSON numbers: integers stay integers."""
    return int(value) if value == value.to_integral_value() else float(value)


def save_statements_args(entries):
    """The save_statements `statements` argument for validated entries.

    Omitted fields are cleared by save_statements (whole-row replace), so a
    null here and a missing key mean the same; nulls are left out.
    """
    statements = []
    for entry in entries:
        row = {}
        for key, value in entry.items():
            if value is None:
                continue
            if isinstance(value, Decimal):
                row[key] = _json_amount(value)
            elif isinstance(value, date):
                row[key] = value.isoformat()
            else:
                row[key] = value
        statements.append(row)
    return {"statements": statements}


def _read_input(path: str):
    if path == "-":
        return json.load(sys.stdin)
    with open(path, encoding="utf-8") as source:
        return json.load(source)


def cmd_batch(args):
    try:
        entries = validate_batch_payload(_read_input(args.input))
    except BatchInputError as exc:
        print(json.dumps({"ok": False, "error_code": exc.code, "message": str(exc)}), file=sys.stderr)
        raise SystemExit(2)
    print(json.dumps(save_statements_args(entries), ensure_ascii=False, indent=1))


def combined_check(total: Decimal, parts):
    s = sum((amt for _, amt in parts), Decimal(0))
    return {
        "total": str(total), "sum_of_parts": str(s), "difference": str(total - s),
        "matches": s == total,
        "parts": [{"card": n, "amount_due": str(a)} for n, a in parts],
        "note": f"整合帳單，總額 ${total:,}",
    }


def arg_part(s: str):
    name, sep, amt = s.rpartition("=")
    if not sep or not name:
        raise argparse.ArgumentTypeError(f"expected NAME=AMOUNT: {s}")
    return name, arg_amount(amt)


def cmd_combined(args):
    out = combined_check(args.total, args.part)
    print(json.dumps(out, ensure_ascii=False, indent=1))
    if not out["matches"]:
        sys.exit("subtotals do not add up to the statement total: ask the user which card takes the difference")


# ------------------------------------------------------------------ self-test

def cmd_self_test(_args):
    d = date.fromisoformat
    # Expected values produced by running domain.BillingCycleAt (Go).
    go_cases = [
        # today, closing_day, offset, start, end
        ("2026-10-23", 16, -1, "2026-09-17", "2026-10-16"),
        ("2026-10-16", 16, 0, "2026-09-17", "2026-10-16"),
        ("2026-10-17", 16, 0, "2026-10-17", "2026-11-16"),
        ("2026-01-05", 7, -1, "2025-11-08", "2025-12-07"),
        ("2026-02-15", 31, 0, "2026-02-01", "2026-03-03"),
        ("2026-03-15", 31, 0, "2026-03-04", "2026-03-31"),
        ("2026-03-02", 31, -1, "2026-02-01", "2026-03-03"),
        ("2028-02-10", 30, 0, "2028-01-31", "2028-03-01"),
        ("2026-12-20", 20, 1, "2026-12-21", "2027-01-20"),
    ]
    for today, cd, off, s, e in go_cases:
        got = billing_cycle_at(d(today), cd, off)
        assert got == (d(s), d(e)), (today, cd, off, got)

    # statement_date → cycle_end (latest end on or before it).
    lookup = [
        ("2026-10-18", 16, "2026-10-16", 2),   # 國泰cube: bank closes 18, ZenBill 16
        ("2026-10-16", 16, "2026-10-16", 0),   # same day counts
        ("2026-10-15", 16, "2026-09-16", 29),  # day before → previous cycle, needs confirmation
        ("2026-03-05", 31, "2026-03-03", 2),   # rolled-over Feb end
        ("2026-03-02", 31, "2026-01-31", 30),
        ("2027-01-03", 31, "2026-12-31", 3),   # year boundary
    ]
    for sd, cd, want, gap in lookup:
        start, end = cycle_on_or_before(d(sd), cd)
        assert end == d(want) and (d(sd) - end).days == gap, (sd, cd, end)

    # Exhaustive: for every closing day and date, the lookup is the latest end ≤ date,
    # cycles tile without gaps, and the set of ends equals what BillingCycleAt yields.
    day = date(2025, 11, 1)
    while day <= date(2028, 3, 31):
        for cd in range(1, 32):
            start, end = cycle_on_or_before(day, cd)
            assert end <= day and is_cycle_end(end, cd), (day, cd)
            nxt = [c for c in _cycles_around(day, cd) if c[1] > end]
            assert min(nxt, key=lambda c: c[1])[1] > day, (day, cd)  # latest, not just any
            assert previous_cycle(end, cd)[1] + timedelta(days=1) == start, (day, cd)
            # Every cycle BillingCycleAt yields is found by the lookup on its end.
            for off in (-2, -1, 0):
                bstart, bend = billing_cycle_at(day, cd, off)
                assert is_cycle_end(bend, cd) and cycle_on_or_before(bend, cd) == (bstart, bend), (day, cd, off)
        day += timedelta(days=1)

    ok = combined_check(Decimal("12000"), [("A", Decimal("7000")), ("B", Decimal("5000"))])
    bad = combined_check(Decimal("11700"), [("A", Decimal("7000")), ("B", Decimal("5000"))])
    assert ok["matches"] and ok["note"] == "整合帳單，總額 $12,000"
    assert not bad["matches"] and bad["difference"] == "-300"
    shaped = save_statements_args(validate_batch_payload({"entries": [{
        "account_id": "00000000-0000-0000-0000-000000000001", "cycle_end": "2026-10-16",
        "amount_due": "11,750", "minimum_due": "1175.5", "due_date": "2026-11-01", "note": None,
    }]}))
    assert shaped == {"statements": [{
        "account_id": "00000000-0000-0000-0000-000000000001", "cycle_end": "2026-10-16",
        "amount_due": 11750, "minimum_due": 1175.5, "due_date": "2026-11-01",
    }]}, shaped
    print("self-test ok")


# ----------------------------------------------------------------------- main

def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)

    c = sub.add_parser("cycle")
    c.add_argument("--closing-day", type=int, required=True, choices=range(1, 32), metavar="1..31")
    c.add_argument("--statement-date", type=arg_date, required=True)
    c.set_defaults(func=cmd_cycle)

    m = sub.add_parser("combined")
    m.add_argument("--total", type=arg_amount, required=True)
    m.add_argument("--part", type=arg_part, action="append", required=True)
    m.set_defaults(func=cmd_combined)

    b = sub.add_parser("batch")
    b.add_argument("--input", required=True, help="JSON payload path, or - for stdin")
    b.set_defaults(func=cmd_batch)

    t = sub.add_parser("self-test")
    t.set_defaults(func=cmd_self_test)

    args = p.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
