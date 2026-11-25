"""Exact statement-candidate to ZenBill account mapping."""

from dataclasses import dataclass

from statement_types import StatementCandidate


@dataclass(frozen=True)
class MappedCandidate:
    candidate: StatementCandidate
    account_id: str
    account_name: str
    account_currency: str
    closing_day: int


class AccountMappingError(ValueError):
    """An account mapping failure with a stable, machine-readable code."""

    def __init__(self, code, message):
        self.code = code
        self.message = message
        super().__init__(message)


def _require_one(values, bank_id, stage):
    if not values:
        raise AccountMappingError(
            "ACCOUNT_MAPPING_MISSING",
            f"{bank_id} candidate has no exact {stage} match",
        )
    if len(values) != 1:
        raise AccountMappingError(
            "ACCOUNT_MAPPING_AMBIGUOUS",
            f"{bank_id} candidate has multiple exact {stage} matches",
        )
    return values[0]


def map_candidate(bank_id, candidate, accounts, hints):
    """Map one candidate through one bank's exact configured account hints."""

    matches = list(hints)
    if candidate.card_last4 is not None:
        matches = [hint for hint in matches if hint["card_last4"] == candidate.card_last4]
    matches = [hint for hint in matches if hint["currency"] == candidate.currency]
    if candidate.card_name_hint is not None:
        expected = candidate.card_name_hint.casefold()
        matches = [
            hint for hint in matches
            if any(alias.casefold() == expected for alias in hint["card_name_aliases"])
        ]
    hint = _require_one(matches, bank_id, "configured hint")

    eligible = [
        account for account in accounts
        if account["name"] == hint["account_name"]
        and account["currency"] == hint["currency"]
        and account.get("type") == "CREDIT"
        and "archived_at" in account
        and account["archived_at"] is None
        and type(account.get("closing_day")) is int
        and 1 <= account["closing_day"] <= 31
    ]
    account = _require_one(eligible, bank_id, "active CREDIT account")
    return MappedCandidate(
        candidate=candidate,
        account_id=account["id"],
        account_name=account["name"],
        account_currency=account["currency"],
        closing_day=account["closing_day"],
    )
