"""Statement field contracts shared by validation and account mapping.

The agent reads each PDF itself; these types only carry the values it
extracted plus the page/snippet evidence for each critical field.
"""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Dict, Optional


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


class StatementDataError(ValueError):
    """A statement data failure with a stable, machine-readable code."""

    def __init__(self, code: str, message: str):
        self.code = code
        self.message = message
        super().__init__(message)
