"""Deterministically sum per-card TWD rows in Taishin layout text."""

import re
from decimal import Decimal, InvalidOperation


CARD_RE = re.compile(r"卡號末四碼\s*[:：]\s*([0-9]{4})")
TRANSACTION_RE = re.compile(
    r"^\s*[0-9]{3}/[0-9]{2}/[0-9]{2}\s+"
    r"[0-9]{3}/[0-9]{2}/[0-9]{2}\s+(.*)$"
)
TWD_AMOUNT_RE = re.compile(r"\s{2,}(-?[0-9][0-9,]*(?:\.[0-9]+)?)")


class TaishinSubtotalError(ValueError):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def _amount_text(value):
    rendered = format(value, "f")
    if "." in rendered:
        rendered = rendered.rstrip("0").rstrip(".")
    return rendered or "0"


def _parse_amount(raw):
    try:
        return Decimal(raw.replace(",", ""))
    except InvalidOperation as exc:
        raise TaishinSubtotalError("FIELD_AMBIGUOUS", "invalid TWD amount") from exc


def parse_card_subtotals(text, declared_total):
    """Return per-card sums only when every section and the declared total verify."""
    if not isinstance(text, str) or not text.strip():
        raise TaishinSubtotalError("FIELD_MISSING", "statement text is empty")

    parts = []
    totals = {}
    row_counts = {}
    current = None

    for line in text.splitlines():
        card_match = CARD_RE.search(line)
        if card_match:
            last4 = card_match.group(1)
            if last4 in totals:
                raise TaishinSubtotalError("FIELD_AMBIGUOUS", "duplicate card section")
            current = last4
            parts.append(last4)
            totals[last4] = Decimal(0)
            row_counts[last4] = 0
            continue

        transaction_match = TRANSACTION_RE.match(line)
        if not transaction_match or current is None:
            continue
        amount_match = TWD_AMOUNT_RE.search(transaction_match.group(1))
        if not amount_match:
            raise TaishinSubtotalError("FIELD_AMBIGUOUS", "dated row has no unique TWD amount")
        totals[current] += _parse_amount(amount_match.group(1))
        row_counts[current] += 1

    if not parts:
        raise TaishinSubtotalError("FIELD_MISSING", "no card sections found")
    if len(parts) < 2:
        raise TaishinSubtotalError("FIELD_AMBIGUOUS", "statement is not multi-card")
    if any(row_counts[last4] == 0 for last4 in parts):
        raise TaishinSubtotalError("FIELD_MISSING", "card section has no transaction rows")

    calculated = sum((totals[last4] for last4 in parts), Decimal(0))
    difference = declared_total - calculated
    if difference != 0:
        raise TaishinSubtotalError(
            "COMBINED_SUBTOTAL_MISMATCH",
            "per-card subtotals do not match the declared total",
        )
    return {
        "total": _amount_text(declared_total),
        "sum_of_parts": _amount_text(calculated),
        "difference": _amount_text(difference),
        "matches": True,
        "parts": [
            {"card_last4": last4, "amount_due": _amount_text(totals[last4])}
            for last4 in parts
        ],
    }
