"""Strict normalizers for values extracted from card statements."""

import re
from datetime import date
from decimal import Decimal, InvalidOperation
from typing import Union

from statement_types import StatementDataError


SUPPORTED_CURRENCIES = frozenset({
    "TWD", "USD", "JPY", "EUR", "GBP", "AUD",
    "CAD", "CHF", "HKD", "SGD", "CNY", "KRW",
})

_CURRENCY_MARKS = (
    "NT$", "TWD", "US$", "USD", "JPY", "EUR", "GBP", "AUD", "CAD",
    "CHF", "HKD", "SGD", "CNY", "RMB", "KRW", "HK$", "S$", "A$",
    "C$", "¥", "￥", "€", "£", "₩", "$",
)
_MONEY_PATTERN = re.compile(
    r"^[+-]?(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.[0-9]+)?$"
)
_GREGORIAN_DATE = re.compile(r"^([0-9]{4})([/\-])([0-9]{2})\2([0-9]{2})$")
_ROC_DATE = re.compile(r"^([0-9]{3})/([0-9]{2})/([0-9]{2})$")
_MASK_DELIMITERS = re.compile(r"[Xx*＊•●·#\-/\s]")


def _invalid(code: str, field: str) -> StatementDataError:
    return StatementDataError(code, f"{field} has an invalid format")


def _remove_currency_mark(value: str) -> str:
    for mark in sorted(_CURRENCY_MARKS, key=len, reverse=True):
        if value.startswith(mark):
            return value[len(mark):].strip()
        if value.endswith(mark):
            return value[:-len(mark)].strip()
    return value


def parse_money(value: Union[str, Decimal]) -> Decimal:
    """Parse an ordinary decimal amount without approximation or inference."""

    if isinstance(value, Decimal):
        if not value.is_finite() or value.as_tuple().exponent > 0:
            raise _invalid("AMOUNT_INVALID", "amount")
        return value
    if not isinstance(value, str):
        raise _invalid("AMOUNT_INVALID", "amount")

    normalized = value.strip()
    parenthesized = normalized.startswith("(") and normalized.endswith(")")
    if parenthesized:
        normalized = normalized[1:-1].strip()
    elif "(" in normalized or ")" in normalized:
        raise _invalid("AMOUNT_INVALID", "amount")

    normalized = _remove_currency_mark(normalized)
    if not normalized or not _MONEY_PATTERN.fullmatch(normalized):
        raise _invalid("AMOUNT_INVALID", "amount")
    if parenthesized and normalized.startswith(("+", "-")):
        raise _invalid("AMOUNT_INVALID", "amount")

    try:
        result = Decimal(normalized.replace(",", ""))
    except InvalidOperation as error:
        raise _invalid("AMOUNT_INVALID", "amount") from error
    return -result if parenthesized else result


def parse_date(value: str) -> date:
    """Parse an explicit Gregorian or ROC date without inferring a year."""

    if not isinstance(value, str):
        raise _invalid("STATEMENT_DATE_INVALID", "date")
    normalized = value.strip()
    gregorian = _GREGORIAN_DATE.fullmatch(normalized)
    if gregorian:
        year, month, day = (
            int(gregorian.group(1)),
            int(gregorian.group(3)),
            int(gregorian.group(4)),
        )
    else:
        roc = _ROC_DATE.fullmatch(normalized)
        if not roc:
            raise _invalid("STATEMENT_DATE_INVALID", "date")
        roc_year = int(roc.group(1))
        if roc_year == 0:
            raise _invalid("STATEMENT_DATE_INVALID", "date")
        year, month, day = (
            roc_year + 1911,
            int(roc.group(2)),
            int(roc.group(3)),
        )
    try:
        return date(year, month, day)
    except ValueError as error:
        raise _invalid("STATEMENT_DATE_INVALID", "date") from error


def parse_currency(value: str) -> str:
    """Normalize one of the explicitly supported ISO currency codes."""

    if not isinstance(value, str):
        raise _invalid("CURRENCY_INVALID", "currency")
    normalized = value.strip().upper()
    if normalized not in SUPPORTED_CURRENCIES:
        raise _invalid("CURRENCY_INVALID", "currency")
    return normalized


def parse_card_last4(value: str) -> str:
    """Return exactly four digits after removing mask delimiters."""

    if not isinstance(value, str):
        raise _invalid("CARD_LAST4_INVALID", "card last four")
    digits = _MASK_DELIMITERS.sub("", value.strip())
    if not re.fullmatch(r"[0-9]{4}", digits):
        raise _invalid("CARD_LAST4_INVALID", "card last four")
    return digits
