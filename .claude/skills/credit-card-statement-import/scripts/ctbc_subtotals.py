"""Deterministically sum per-card TWD rows in CTBC 整合帳單 layout text.

CTBC prints one row per transaction: 消費日, 入帳起息日, 摘要, 台幣金額, then the
card's last four digits. Payments (本行扣繳) carry a single date and no card, so
only two-date rows count. Text after the OCR marker repeats the same pages and
is ignored.
"""

import re
from decimal import Decimal, InvalidOperation


OCR_MARKER = "--- CTBC OCR"
TRANSACTION_RE = re.compile(r"^\s*[0-9]{3}/[0-9]{2}/[0-9]{2}\s+[0-9]{3}/[0-9]{2}/[0-9]{2}\s+(.*)$")
AMOUNT_CARD_RE = re.compile(r"(?:^|\s{2,})(-?[0-9]{1,3}(?:,[0-9]{3})*)\s+([0-9]{4})(?=\s|$)")


class CtbcSubtotalError(ValueError):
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
        raise CtbcSubtotalError("FIELD_AMBIGUOUS", "invalid TWD amount") from exc


def parse_card_subtotals(text, declared_total):
    """Return per-card sums only when every row parses and the declared total verifies."""
    if not isinstance(text, str) or not text.strip():
        raise CtbcSubtotalError("FIELD_MISSING", "statement text is empty")
    text = text.split(OCR_MARKER, 1)[0]

    parts = []
    totals = {}
    for line in text.splitlines():
        row = TRANSACTION_RE.match(line)
        if not row:
            continue
        matches = AMOUNT_CARD_RE.findall(row.group(1))
        if len(matches) != 1:
            raise CtbcSubtotalError("FIELD_AMBIGUOUS", "dated row has no unique TWD amount and card")
        amount, last4 = matches[0]
        if last4 not in totals:
            parts.append(last4)
            totals[last4] = Decimal(0)
        totals[last4] += _parse_amount(amount)

    if not parts:
        raise CtbcSubtotalError("FIELD_MISSING", "no card transaction rows found")
    if len(parts) < 2:
        raise CtbcSubtotalError("FIELD_AMBIGUOUS", "statement is not multi-card")

    calculated = sum((totals[last4] for last4 in parts), Decimal(0))
    difference = declared_total - calculated
    if difference != 0:
        raise CtbcSubtotalError(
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
