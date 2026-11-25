"""Bank-agnostic statement parser data contracts."""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Dict, Optional, Tuple


@dataclass(frozen=True)
class Evidence:
    page: int
    line_start: int
    line_end: int
    label: str
    snippet: str
    source: str = "text"
    confidence: Optional[float] = None


@dataclass(frozen=True)
class StatementCandidate:
    amount_due: Decimal
    statement_date: date
    currency: str
    card_last4: Optional[str]
    card_name_hint: Optional[str]
    evidence: Dict[str, Evidence]
    minimum_due: Optional[Decimal] = None
    due_date: Optional[date] = None
    previous_balance: Optional[Decimal] = None
    payments_credited: Optional[Decimal] = None
    new_charges: Optional[Decimal] = None

    def __post_init__(self):
        object.__setattr__(self, "evidence", dict(self.evidence))


@dataclass(frozen=True)
class StatementEnvelope:
    bank_id: str
    parser_version: str
    layout_id: str
    candidates: Tuple[StatementCandidate, ...]
    declared_total: Optional[Decimal] = None


class ParserError(ValueError):
    """A parser failure with a stable, machine-readable code."""

    def __init__(self, code: str, message: str):
        self.code = code
        self.message = message
        super().__init__(message)
