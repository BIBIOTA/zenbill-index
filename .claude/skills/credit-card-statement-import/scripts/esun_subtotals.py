"""Deterministically split a 玉山 整合帳單 per card and payment currency.

玉山 prints one block per payment currency (繳款幣別): the previous payment
(one date, no card), bank-level 回饋／費用 rows (two dates, before any card
section, naming their card such as 「熊本熊卡…回饋」), then a 「卡號：…（卡名－…）」
section per card, closed by 「本期合計：」. Each row's last currency + amount pair
is the amount in the payment currency.

Bank-level rows go to the one card whose name they contain; none or several is
CARD_MAPPING_AMBIGUOUS. Parts are returned only when every row parses, each
currency's rows add up to both the printed 本期合計 and the declared 本期新增款項,
and no currency carries an unpaid previous balance.
"""

import re
from decimal import Decimal, InvalidOperation


CURRENCIES = ("TWD", "JPY", "USD")
_CURRENCY = "|".join(CURRENCIES)
_AMOUNT = r"-?[0-9][0-9,]*(?:\.[0-9]+)?"

CARD_RE = re.compile(r"卡號\s*[:：]\s*[0-9X*]{4}-[0-9X*]{4}-[0-9X*]{4}-([0-9]{4})\s*[（(]([^）)]*)[）)]")
TWO_DATE_RE = re.compile(r"^\s*[0-9]{2}/[0-9]{2}\s+[0-9]{2}/[0-9]{2}\s+(.*)$")
ONE_DATE_RE = re.compile(r"^\s*[0-9]{2}/[0-9]{2}\s+(?![0-9]{2}/[0-9]{2}(?:\s|$))(.*)$")
AMOUNT_RE = re.compile(rf"(?:^|\s)({_CURRENCY})\s+({_AMOUNT})(?=\s|$)")
PERIOD_TOTAL_RE = re.compile(rf"本期合計\s*[:：]\s*({_CURRENCY})\s+({_AMOUNT})\s*$")
SUMMARY_RE = re.compile(rf"^\s*({_CURRENCY})\s+({_AMOUNT})\s+({_AMOUNT})\s+({_AMOUNT})\s+({_AMOUNT})\s*$")


class EsunSubtotalError(ValueError):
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
        raise EsunSubtotalError("FIELD_AMBIGUOUS", "invalid amount") from exc


def _card_names(text):
    """Map last4 -> short card name ("熊本熊－範例－正卡" -> "熊本熊")."""
    names = {}
    for last4, label in CARD_RE.findall(text):
        name = re.split(r"[－-]", label, 1)[0].strip()
        if not name:
            raise EsunSubtotalError("FIELD_AMBIGUOUS", "card section has no card name")
        if names.get(last4, name) != name:
            raise EsunSubtotalError("FIELD_AMBIGUOUS", "card number printed with two names")
        names[last4] = name
    if len(set(names.values())) != len(names):
        raise EsunSubtotalError("FIELD_AMBIGUOUS", "two cards share a name")
    return names


def _row_amount(body):
    matches = AMOUNT_RE.findall(body)
    if not matches:
        raise EsunSubtotalError("FIELD_AMBIGUOUS", "dated row has no currency amount")
    currency, amount = matches[-1]
    return currency, _parse_amount(amount)


def _bank_level_card(body, names):
    named = [last4 for last4, name in names.items() if name in body]
    if len(named) != 1:
        raise EsunSubtotalError(
            "CARD_MAPPING_AMBIGUOUS",
            "bank-level row does not name exactly one card",
        )
    return named[0]


def parse_card_subtotals(text, declared_totals):
    """Return per-card, per-currency sums; declared_totals maps currency -> 本期新增款項."""
    if not isinstance(text, str) or not text.strip():
        raise EsunSubtotalError("FIELD_MISSING", "statement text is empty")

    names = _card_names(text)
    if not names:
        raise EsunSubtotalError("FIELD_MISSING", "no card sections found")

    totals = {}          # (currency, last4) -> Decimal, in first-seen order
    printed = {}         # currency -> printed 本期合計
    summary = {}         # currency -> (previous unpaid, new charges)
    current = None       # last4 of the card section we are in

    for line in text.splitlines():
        summary_match = SUMMARY_RE.match(line)
        if summary_match:
            currency, previous, new, _due, _minimum = summary_match.groups()
            summary[currency] = (_parse_amount(previous), _parse_amount(new))
            continue

        card_match = CARD_RE.search(line)
        if card_match:
            current = card_match.group(1)
            continue

        period_match = PERIOD_TOTAL_RE.search(line)
        if period_match:
            currency, amount = period_match.groups()
            if currency in printed:
                raise EsunSubtotalError("FIELD_AMBIGUOUS", "currency printed 本期合計 twice")
            printed[currency] = _parse_amount(amount)
            current = None
            continue

        two_date = TWO_DATE_RE.match(line)
        if two_date:
            body = two_date.group(1)
            currency, amount = _row_amount(body)
            last4 = current if current is not None else _bank_level_card(body, names)
            key = (currency, last4)
            totals[key] = totals.get(key, Decimal(0)) + amount
            continue

        one_date = ONE_DATE_RE.match(line)
        if one_date and current is not None:
            # Payments carry one date and sit before the card sections; inside
            # a card section every charge has both 消費日 and 入帳日.
            raise EsunSubtotalError("FIELD_AMBIGUOUS", "single-date row inside a card section")

    if not totals:
        raise EsunSubtotalError("FIELD_MISSING", "no card transaction rows found")

    currencies = []
    for currency, _last4 in totals:
        if currency not in currencies:
            currencies.append(currency)
    declared = {currency: Decimal(value) for currency, value in declared_totals.items()}
    if set(declared) != set(currencies):
        raise EsunSubtotalError(
            "FIELD_AMBIGUOUS",
            "declared totals must cover exactly the statement's payment currencies",
        )

    report = {}
    for currency in currencies:
        previous, new = summary.get(currency, (None, None))
        if previous is not None and previous != 0:
            raise EsunSubtotalError(
                "COMBINED_CARRYOVER",
                "unpaid previous balance needs a per-card decision",
            )
        calculated = sum(
            (amount for (row_currency, _), amount in totals.items() if row_currency == currency),
            Decimal(0),
        )
        checks = [declared[currency]]
        if currency in printed:
            checks.append(printed[currency])
        if new is not None:
            checks.append(new)
        if any(value != calculated for value in checks):
            raise EsunSubtotalError(
                "COMBINED_SUBTOTAL_MISMATCH",
                "per-card subtotals do not match the statement totals",
            )
        report[currency] = {
            "total": _amount_text(declared[currency]),
            "sum_of_parts": _amount_text(calculated),
            "difference": "0",
        }

    return {
        "matches": True,
        "currencies": report,
        "parts": [
            {"currency": currency, "card_last4": last4, "amount_due": _amount_text(amount)}
            for (currency, last4), amount in totals.items()
        ],
    }
