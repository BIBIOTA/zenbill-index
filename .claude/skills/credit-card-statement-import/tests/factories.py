"""Shared deterministic objects for statement import tests."""

import sys
from datetime import date
from decimal import Decimal
from pathlib import Path


SCRIPTS_DIR = Path(__file__).resolve().parents[1] / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from statement_types import Evidence, StatementCandidate


def candidate(**changes):
    evidence = Evidence(1, 1, 1, "帳單欄位", "帳單欄位 1234")
    values = {
        "amount_due": Decimal("100"),
        "statement_date": date(2026, 11, 16),
        "currency": "TWD",
        "card_last4": "1234",
        "card_name_hint": "測試卡",
        "evidence": {
            name: evidence
            for name in ("amount_due", "statement_date", "currency", "card_identity")
        },
    }
    values.update(changes)
    return StatementCandidate(**values)


def account(
    account_id="00000000-0000-0000-0000-000000000001",
    name="測試銀行 測試卡",
    currency="TWD",
):
    return {
        "id": account_id,
        "name": name,
        "currency": currency,
        "type": "CREDIT",
        "archived_at": None,
        "closing_day": 16,
    }



def mapped_candidate(**changes):
    from account_mapping import MappedCandidate

    values = {
        "candidate": candidate(),
        "account_id": "00000000-0000-0000-0000-000000000001",
        "account_name": "測試銀行 測試卡",
        "account_currency": "TWD",
        "closing_day": 16,
    }
    values.update(changes)
    return MappedCandidate(**values)
