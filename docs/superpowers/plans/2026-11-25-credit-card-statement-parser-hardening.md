# Credit Card Statement Parser Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the unattended ZenBill credit-card statement job deterministically parse all 10 configured banks, safely quarantine ambiguity, report truthful run outcomes, and backfill the current billing period without duplicate or manual-row damage.

**Architecture:** Add one parser module per bank behind a shared typed envelope, strict normalizers, exact account mapping, and common validation. Keep `unattended.py` as the CLI/orchestration boundary, keep `statement.py batch` as the only production write boundary, and use versioned attachment state for retry, quarantine, reset, traceability, and truthful run aggregation. Each bank remains write-disabled until a local real PDF passes parsing, evidence, mapping, rollback, duplicate, and human-review gates.

**Tech Stack:** Python 3 stdlib (`argparse`, `dataclasses`, `datetime`, `decimal`, `json`, `re`, `subprocess`, `unittest`), PostgreSQL through the existing `psql` CLI boundary, Poppler (`pdftotext`, `pdftoppm`), Tesseract OCR, macOS Keychain/PDFKit fallback, OpenClaw automation.

---

## File map

- `.claude/skills/credit-card-statement-import/scripts/parsers/base.py`: immutable parser input/output/evidence types and stable parser errors.
- `.claude/skills/credit-card-statement-import/scripts/parsers/common.py`: line/page helpers shared by bank modules; no bank-specific labels.
- `.claude/skills/credit-card-statement-import/scripts/parsers/registry.py`: stable bank-ID-to-parser registry.
- `.claude/skills/credit-card-statement-import/scripts/parsers/{ctbc,mega,taishin,cathay,fubon,dbs,sinopac,esun,ubot,hncb}.py`: one deterministic layout implementation per bank.
- `.claude/skills/credit-card-statement-import/scripts/normalizers.py`: strict money, date, currency, and card-identity parsing.
- `.claude/skills/credit-card-statement-import/scripts/account_mapping.py`: exact bank/card/currency/alias mapping against active ZenBill CREDIT accounts.
- `.claude/skills/credit-card-statement-import/scripts/validation.py`: evidence, cycle-gap, subtotal, feature-flag, and payload validation.
- `.claude/skills/credit-card-statement-import/scripts/pipeline.py`: attachment-level processing and run-level outcome aggregation without Gmail or DB side effects.
- `.claude/skills/credit-card-statement-import/scripts/unattended.py`: state v2 migration, leases/retry/reset, extraction/OCR, CLI, orchestration, and safe notifications.
- `.claude/skills/credit-card-statement-import/scripts/statement.py`: exact-account lookup plus rollback/commit row-set and duplicate semantics.
- `.claude/skills/credit-card-statement-import/banks.json`: parser layout IDs, exact account hints, OCR policy, and per-bank write flags; no secrets.
- `.claude/skills/credit-card-statement-import/tests/fixtures/<bank>/`: anonymous text fixtures and expected JSON for all 10 banks.
- `.claude/skills/credit-card-statement-import/tests/factories.py`: shared typed test objects used by parser, mapping, validation, and pipeline tests.
- `.claude/skills/credit-card-statement-import/tests/test_{parsers,normalizers,account_mapping,validation,pipeline}.py`: focused unit/contract tests.
- `.claude/skills/credit-card-statement-import/tests/test_unattended.py`: state, retry/reset, extraction/OCR, CLI, notification, and docs contracts.
- `.claude/skills/credit-card-statement-import/tests/test_statement.py`: DB-boundary rollback, duplicate, manual-guard, and row-set tests.
- `.claude/skills/credit-card-statement-import/SKILL.md`: exact unattended commands, statuses, stop conditions, enablement gate, and backfill runbook.

## Fixed contracts

Use these names consistently throughout all tasks:

```python
# parsers/base.py
@dataclass(frozen=True)
class Evidence:
    page: int
    line_start: int
    line_end: int
    label: str
    snippet: str
    source: str = "text"       # "text" or "ocr"
    confidence: float | None = None

@dataclass(frozen=True)
class StatementCandidate:
    amount_due: Decimal
    statement_date: date
    currency: str
    card_last4: str | None
    card_name_hint: str | None
    evidence: dict[str, Evidence]
    minimum_due: Decimal | None = None
    due_date: date | None = None
    previous_balance: Decimal | None = None
    payments_credited: Decimal | None = None
    new_charges: Decimal | None = None

@dataclass(frozen=True)
class StatementEnvelope:
    bank_id: str
    parser_version: str
    layout_id: str
    candidates: tuple[StatementCandidate, ...]
    declared_total: Decimal | None = None

class ParserError(ValueError):
    def __init__(self, code: str, message: str): ...

# account_mapping.py
@dataclass(frozen=True)
class MappedCandidate:
    candidate: StatementCandidate
    account_id: str
    account_name: str
    account_currency: str
    closing_day: int
```

Stable attachment statuses are `discovered`, `processing`, `retryable_error`, `quarantined`, `validated`, `committed`, and `duplicate`. Stable run outcomes are `success`, `partial`, `failed`, and `no_data`.

Stable safety error codes include `UNKNOWN_LAYOUT`, `<FIELD>_MISSING`, `<FIELD>_AMBIGUOUS`, `ACCOUNT_MAPPING_MISSING`, `ACCOUNT_MAPPING_AMBIGUOUS`, `OCR_EVIDENCE_INSUFFICIENT`, `SUBTOTAL_MISMATCH`, `BANK_WRITE_DISABLED`, `MANUAL_STATEMENT_CONFLICT`, `INTERRUPTED_PROCESSING`, and `RETRY_EXHAUSTED`. Tests must assert codes, not exception prose.

### Task 1: Shared parser contract and strict normalizers

**Files:**
- Create: `.claude/skills/credit-card-statement-import/scripts/parsers/__init__.py`
- Create: `.claude/skills/credit-card-statement-import/scripts/parsers/base.py`
- Create: `.claude/skills/credit-card-statement-import/scripts/parsers/common.py`
- Create: `.claude/skills/credit-card-statement-import/scripts/normalizers.py`
- Create: `.claude/skills/credit-card-statement-import/tests/test_normalizers.py`
- Create: `.claude/skills/credit-card-statement-import/tests/test_parsers.py`
- Create: `.claude/skills/credit-card-statement-import/tests/factories.py`

- [ ] **Step 1: Write RED tests for exact parsing and ambiguity rejection**

```python
def test_money_accepts_commas_and_parenthesized_credit():
    self.assertEqual(normalizers.parse_money("NT$ 12,345"), Decimal("12345"))
    self.assertEqual(normalizers.parse_money("(1,200)"), Decimal("-1200"))

def test_unique_value_rejects_multiple_distinct_candidates():
    with self.assertRaises(ParserError) as raised:
        common.require_unique("amount_due", [Decimal("10"), Decimal("11")])
    self.assertEqual(raised.exception.code, "AMOUNT_DUE_AMBIGUOUS")

def test_evidence_masks_long_digit_sequences():
    evidence = common.make_evidence(1, 4, 4, "信用卡號", "信用卡號 1234567890123456")
    self.assertNotIn("1234567890123456", evidence.snippet)
    self.assertIn("************3456", evidence.snippet)
```

- [ ] **Step 2: Run the focused tests and confirm RED**

Run: `python3 -m unittest .claude/skills/credit-card-statement-import/tests/test_normalizers.py .claude/skills/credit-card-statement-import/tests/test_parsers.py -v`

Expected: import errors because the new modules do not exist.

- [ ] **Step 3: Implement the fixed dataclasses, `ParserError`, masking, page/line indexing, and strict normalizers**

`parse_money` must remove only known currency marks and thousands separators, reject exponent/NaN/infinity, and preserve `Decimal`. `parse_date` must accept explicit `YYYY/MM/DD`, `YYYY-MM-DD`, and ROC `YYY/MM/DD`; it must never infer a missing year. `parse_currency` accepts only `TWD`, `USD`, `JPY`, `EUR`, `GBP`, `AUD`, `CAD`, `CHF`, `HKD`, `SGD`, `CNY`, and `KRW`. `parse_card_last4` accepts exactly four digits after masking delimiters. `make_evidence` masks every digit run longer than four and limits the saved snippet to 120 characters.

```python
def require_unique(field, values):
    unique = tuple(dict.fromkeys(value for value in values if value is not None))
    if len(unique) != 1:
        code = f"{field.upper()}_{'MISSING' if not unique else 'AMBIGUOUS'}"
        raise ParserError(code, f"{field} must have exactly one evidenced value")
    return unique[0]
```

Add shared test factories with fixed defaults so later tasks use one consistent shape:

```python
def candidate(**changes):
    evidence = Evidence(1, 1, 1, "帳單欄位", "帳單欄位 1234")
    values = {
        "amount_due": Decimal("100"), "statement_date": date(2026, 11, 16),
        "currency": "TWD", "card_last4": "1234", "card_name_hint": "測試卡",
        "evidence": {name: evidence for name in
                     ("amount_due", "statement_date", "currency", "card_identity")},
    }
    values.update(changes)
    return StatementCandidate(**values)

def account(account_id="00000000-0000-0000-0000-000000000001",
            name="測試銀行 測試卡", currency="TWD"):
    return {"id": account_id, "name": name, "currency": currency,
            "type": "CREDIT", "closing_day": 16}

def envelope(**changes):
    values = {"bank_id": "testbank", "parser_version": "1",
              "layout_id": "test-v1", "candidates": (candidate(),)}
    values.update(changes)
    return StatementEnvelope(**values)

def mapped_candidate(**changes):
    values = {"candidate": candidate(),
              "account_id": "00000000-0000-0000-0000-000000000001",
              "account_name": "測試銀行 測試卡", "account_currency": "TWD",
              "closing_day": 16}
    values.update(changes)
    return MappedCandidate(**values)
```

- [ ] **Step 4: Run focused and existing Python tests**

Run: `python3 -m unittest discover -s .claude/skills/credit-card-statement-import/tests -v`

Expected: all tests pass.

- [ ] **Step 5: Commit**

```bash
git add .claude/skills/credit-card-statement-import/scripts/parsers .claude/skills/credit-card-statement-import/scripts/normalizers.py .claude/skills/credit-card-statement-import/tests/factories.py .claude/skills/credit-card-statement-import/tests/test_normalizers.py .claude/skills/credit-card-statement-import/tests/test_parsers.py
git commit -m "feat: define deterministic statement parser contract" -m "Co-authored-by: BIBIOTA <50495950+BIBIOTA@users.noreply.github.com>"
```

### Task 2: Bank registry, exact account hints, and account mapping

**Files:**
- Create: `.claude/skills/credit-card-statement-import/scripts/parsers/registry.py`
- Create: `.claude/skills/credit-card-statement-import/scripts/account_mapping.py`
- Create: `.claude/skills/credit-card-statement-import/tests/test_account_mapping.py`
- Modify: `.claude/skills/credit-card-statement-import/banks.json`
- Modify: `.claude/skills/credit-card-statement-import/scripts/unattended.py`
- Modify: `.claude/skills/credit-card-statement-import/tests/test_unattended.py`

- [ ] **Step 1: Write RED config and mapping tests**

```python
def test_all_ten_bank_ids_have_registry_entries():
    self.assertEqual(set(registry.BANK_PARSERS),
        {"ctbc", "mega", "taishin", "cathay", "fubon", "dbs", "sinopac", "esun", "ubot", "hncb"})

def test_mapping_requires_exact_name_currency_and_last4():
    parsed = candidate(currency="TWD", card_last4="1234", card_name_hint="Cube")
    accounts = [account("00000000-0000-0000-0000-000000000001", "國泰 Cube", "TWD"),
                account("00000000-0000-0000-0000-000000000002", "國泰台塑", "TWD")]
    hints = [{"account_name": "國泰 Cube", "currency": "TWD", "card_last4": "1234",
              "card_name_aliases": ["Cube"]}]
    self.assertEqual(map_candidate("cathay", parsed, accounts, hints).account_id,
                     "00000000-0000-0000-0000-000000000001")

def test_mapping_rejects_zero_and_multiple_matches():
    with self.assertRaises(AccountMappingError) as missing:
        map_candidate("cathay", candidate(currency="TWD", card_last4="9999",
                                           card_name_hint=None), [], [])
    self.assertEqual(missing.exception.code, "ACCOUNT_MAPPING_MISSING")

    duplicated = [account("00000000-0000-0000-0000-000000000001", "國泰 Cube", "TWD"),
                  account("00000000-0000-0000-0000-000000000002", "國泰 Cube", "TWD")]
    with self.assertRaises(AccountMappingError) as ambiguous:
        map_candidate("cathay", candidate(currency="TWD", card_last4="1234",
                                           card_name_hint="Cube"), duplicated, hints)
    self.assertEqual(ambiguous.exception.code, "ACCOUNT_MAPPING_AMBIGUOUS")
```

- [ ] **Step 2: Run focused tests and confirm RED**

Run: `python3 -m unittest .claude/skills/credit-card-statement-import/tests/test_account_mapping.py .claude/skills/credit-card-statement-import/tests/test_unattended.py -v`

Expected: missing registry/mapping modules and old config-schema assertions fail.

- [ ] **Step 3: Replace regex account matching with exact hints**

Each bank config must contain these additional fields:

```json
{
  "parser_layouts": ["<bank>-v1"],
  "write_enabled": false,
  "ocr_enabled": true,
  "account_hints": [
    {"account_name": "exact ZenBill account name", "currency": "TWD",
     "card_last4": null, "card_name_aliases": []}
  ]
}
```

Populate `account_hints` from the active CREDIT account names already returned by `statement.py accounts`; use `null` when a verified last-four mapping is not yet known. Never put full card numbers in config. Change `BANK_CONFIG_FIELDS` and config validation accordingly. Keep all `write_enabled` flags `false` in the committed baseline.

- [ ] **Step 4: Implement exact mapping and registry behavior**

`map_candidate` filters in order by exact configured bank hints, candidate last four when present, exact currency, then case-insensitive exact card-name alias. It then joins the selected hint to exactly one active account by exact name and currency. Zero or multiple matches raise stable errors; it never uses substring or regex account-name matching. `registry.get_parser(bank_id)` raises `BANK_NOT_SUPPORTED` or `PARSER_DISABLED` rather than silently selecting a fallback.

- [ ] **Step 5: Run all Python tests and commit**

```bash
python3 -m unittest discover -s .claude/skills/credit-card-statement-import/tests -v
git add .claude/skills/credit-card-statement-import/banks.json .claude/skills/credit-card-statement-import/scripts/parsers/registry.py .claude/skills/credit-card-statement-import/scripts/account_mapping.py .claude/skills/credit-card-statement-import/scripts/unattended.py .claude/skills/credit-card-statement-import/tests
git commit -m "feat: add exact bank account mapping" -m "Co-authored-by: BIBIOTA <50495950+BIBIOTA@users.noreply.github.com>"
```

### Task 3: Anonymous fixture corpus and parser contract runner

**Files:**
- Create: `.claude/skills/credit-card-statement-import/tests/fixtures/<bank>/<layout>.txt` for all 10 banks
- Create: `.claude/skills/credit-card-statement-import/tests/fixtures/<bank>/<layout>.expected.json` for all 10 banks
- Create: `.claude/skills/credit-card-statement-import/tests/fixture_manifest.json`
- Create: `.claude/skills/credit-card-statement-import/scripts/sanitize_fixture.py`
- Modify: `.claude/skills/credit-card-statement-import/tests/test_parsers.py`

- [ ] **Step 1: Write RED tests for fixture completeness and sensitive-data scanning**

```python
def test_every_bank_has_fixture_and_expected_output():
    manifest = json.loads(MANIFEST.read_text())
    self.assertEqual({item["bank_id"] for item in manifest["fixtures"]}, EXPECTED_BANK_IDS)
    for item in manifest["fixtures"]:
        self.assertTrue((FIXTURES / item["text"]).is_file())
        self.assertTrue((FIXTURES / item["expected"]).is_file())

def test_fixtures_contain_no_long_card_or_identity_numbers():
    for path in FIXTURES.rglob("*"):
        if path.is_file():
            text = path.read_text()
            self.assertIsNone(re.search(r"(?<!\d)\d{8,19}(?!\d)", text))
            self.assertIsNone(re.search(r"(?i)\b[A-Z][12]\d{8}\b", text))
```

- [ ] **Step 2: Implement the sanitizer before copying any sample into git**

The CLI accepts local extracted text and writes only to a caller-supplied output path. It replaces names/addresses through explicit `--replace OLD=TOKEN` arguments, masks all digit runs longer than four while preserving the last four, and refuses output if identity/card/address patterns remain. It must not read the attachment state file, Keychain, or PDF itself.

Run: `python3 .claude/skills/credit-card-statement-import/scripts/sanitize_fixture.py --input /private/local/sample.txt --output /tmp/sample.anonymous.txt --replace 'real name=持卡人甲'`

Expected: JSON `{"ok": true, "output": "/tmp/sample.anonymous.txt"}` and no sensitive text on stdout.

- [ ] **Step 3: Create one approved anonymous layout fixture per bank**

For banks with historical real text, preserve only labels, ordering, page markers, masked last-four values, currencies, and internally consistent sample amounts/dates. For CTBC, which lacks a verified credit-card PDF, create a synthetic quarantined fixture whose expected result is `UNKNOWN_LAYOUT`; do not invent a write-capable layout. Each expected JSON records `bank_id`, `layout_id`, `parser_version`, candidates, evidence line ranges, and either `ok: true` or the stable error code.

- [ ] **Step 4: Add a table-driven contract runner**

The runner loads every manifest entry, calls `registry.get_parser(bank_id).parse(text)`, serializes Decimal/date values, and compares the entire result with expected JSON. It must also assert every critical field has evidence and every evidence snippet passes the digit-mask rule.

- [ ] **Step 5: Run fixture tests and commit**

```bash
python3 -m unittest .claude/skills/credit-card-statement-import/tests/test_parsers.py -v
git add .claude/skills/credit-card-statement-import/scripts/sanitize_fixture.py .claude/skills/credit-card-statement-import/tests/fixtures .claude/skills/credit-card-statement-import/tests/fixture_manifest.json .claude/skills/credit-card-statement-import/tests/test_parsers.py
git commit -m "test: add anonymous bank statement corpus" -m "Co-authored-by: BIBIOTA <50495950+BIBIOTA@users.noreply.github.com>"
```

### Task 4: Implement current-period parsers (Taishin, Cathay, DBS, Sinopac, Esun)

**Files:**
- Create: `.claude/skills/credit-card-statement-import/scripts/parsers/taishin.py`
- Create: `.claude/skills/credit-card-statement-import/scripts/parsers/cathay.py`
- Create: `.claude/skills/credit-card-statement-import/scripts/parsers/dbs.py`
- Create: `.claude/skills/credit-card-statement-import/scripts/parsers/sinopac.py`
- Create: `.claude/skills/credit-card-statement-import/scripts/parsers/esun.py`
- Modify: `.claude/skills/credit-card-statement-import/scripts/parsers/registry.py`
- Modify: `.claude/skills/credit-card-statement-import/tests/test_parsers.py`

- [ ] **Step 1: Add RED assertions for the five verified fixtures**

For each bank assert the exact expected candidate count and critical fields from its `.expected.json`. Add explicit cases for Taishin multi-card sections, Cathay unique card ownership, Sinopac combined-statement subtotal reconciliation fields, Esun TWD+JPY sections, and DBS zero-amount statements.

- [ ] **Step 2: Run only the five-bank cases and confirm RED**

Run: `python3 -m unittest .claude/skills/credit-card-statement-import/tests/test_parsers.py -k current_period -v`

Expected: registry import errors or `UNKNOWN_LAYOUT` from all five modules.

- [ ] **Step 3: Implement one explicit layout detector and parser per bank**

Each module exports `BANK_ID`, `PARSER_VERSION = "1"`, `LAYOUT_ID`, and `parse(text, *, source="text", confidences=None)`. Layout detection requires the bank name plus at least two fixture-observed labels. Extraction is bounded to the fixture-observed card/currency section; values outside that section are ignored. Use only `common` and `normalizers`; do not query accounts, infer dates, split totals, or share bank-specific labels across modules.

- [ ] **Step 4: Add negative mutations and make them pass**

For each fixture remove the amount label, duplicate the amount with a different value, remove the statement date, and change the layout marker. Expected codes are respectively `AMOUNT_DUE_MISSING`, `AMOUNT_DUE_AMBIGUOUS`, `STATEMENT_DATE_MISSING`, and `UNKNOWN_LAYOUT`. Multi-card/multi-currency mutations must reject the whole envelope, not return a partial candidate list.

- [ ] **Step 5: Run all parser tests and commit**

```bash
python3 -m unittest .claude/skills/credit-card-statement-import/tests/test_parsers.py -v
git add .claude/skills/credit-card-statement-import/scripts/parsers .claude/skills/credit-card-statement-import/tests/test_parsers.py
git commit -m "feat: parse current credit card statement layouts" -m "Co-authored-by: BIBIOTA <50495950+BIBIOTA@users.noreply.github.com>"
```

### Task 5: Implement remaining bank parsers (Mega, Fubon, Ubot, HNCB) and safe CTBC quarantine

**Files:**
- Create: `.claude/skills/credit-card-statement-import/scripts/parsers/mega.py`
- Create: `.claude/skills/credit-card-statement-import/scripts/parsers/fubon.py`
- Create: `.claude/skills/credit-card-statement-import/scripts/parsers/ubot.py`
- Create: `.claude/skills/credit-card-statement-import/scripts/parsers/hncb.py`
- Create: `.claude/skills/credit-card-statement-import/scripts/parsers/ctbc.py`
- Modify: `.claude/skills/credit-card-statement-import/scripts/parsers/registry.py`
- Modify: `.claude/skills/credit-card-statement-import/tests/test_parsers.py`

- [ ] **Step 1: Add RED contract cases from the approved historical fixtures**

Assert exact amounts/dates/currencies/card evidence for Mega, Fubon, Ubot, and HNCB. Assert CTBC always raises `UNKNOWN_LAYOUT` for the synthetic sample and is never considered write-capable.

- [ ] **Step 2: Run the remaining-bank cases and confirm RED**

Run: `python3 -m unittest .claude/skills/credit-card-statement-import/tests/test_parsers.py -k remaining_banks -v`

Expected: missing modules or layout failures.

- [ ] **Step 3: Implement the four observed layouts and CTBC deny-by-default parser**

Mega/Fubon/Ubot/HNCB follow the same fixed module contract but contain only their own observed labels and section boundaries. CTBC exports a parser whose `parse` raises `ParserError("UNKNOWN_LAYOUT", "no verified CTBC credit-card layout")`; replace it only after a real CTBC credit-card fixture is approved in a later change.

- [ ] **Step 4: Add the same missing/duplicate/date/layout negative mutations**

Expected behavior matches Task 4. Also assert a CTBC bank-account email or subject never satisfies the credit-card layout detector.

- [ ] **Step 5: Run all parser/registry tests and commit**

```bash
python3 -m unittest .claude/skills/credit-card-statement-import/tests/test_parsers.py -v
git add .claude/skills/credit-card-statement-import/scripts/parsers .claude/skills/credit-card-statement-import/tests/test_parsers.py
git commit -m "feat: add remaining bank statement parsers" -m "Co-authored-by: BIBIOTA <50495950+BIBIOTA@users.noreply.github.com>"
```

### Task 6: Common validation and deterministic batch payloads

**Files:**
- Create: `.claude/skills/credit-card-statement-import/scripts/validation.py`
- Create: `.claude/skills/credit-card-statement-import/tests/test_validation.py`
- Modify: `.claude/skills/credit-card-statement-import/scripts/statement.py`
- Modify: `.claude/skills/credit-card-statement-import/tests/test_statement.py`

- [ ] **Step 1: Write RED tests for evidence, feature flag, cycle gap, subtotal, and duplicate result**

```python
def test_disabled_bank_is_quarantined():
    with self.assertRaises(ValidationError) as raised:
        validate_envelope(envelope(), [mapped_candidate()],
                          bank_config={"write_enabled": False})
    self.assertEqual(raised.exception.code, "BANK_WRITE_DISABLED")

def test_combined_total_must_equal_candidate_subtotals():
    bad = envelope(declared_total=Decimal("100"), candidates=(
        candidate(amount_due=Decimal("60")), candidate(amount_due=Decimal("30"))))
    with self.assertRaises(ValidationError) as raised:
        validate_envelope(bad, [mapped_candidate(candidate=item)
                                for item in bad.candidates],
                          bank_config={"write_enabled": True})
    self.assertEqual(raised.exception.code, "SUBTOTAL_MISMATCH")

def test_batch_reports_existing_identical_skill_row_as_duplicate():
    payload = {"entries": [{"account_id": "00000000-0000-0000-0000-000000000001",
                            "cycle_end": "2026-11-16", "amount_due": "100"}]}
    sql = statement.batch_sql(statement.validate_batch_payload(payload), rollback=True)
    self.assertIn("'duplicate'", sql)
```

- [ ] **Step 2: Run focused tests and confirm RED**

Run: `python3 -m unittest .claude/skills/credit-card-statement-import/tests/test_validation.py .claude/skills/credit-card-statement-import/tests/test_statement.py -v`

- [ ] **Step 3: Implement validation and payload construction**

For every candidate require `amount_due`, `statement_date`, `currency`, and evidence for each; require unique mapped account/currency; call existing cycle logic and reject `gap_days > 7`; require exact subtotal equality when `declared_total` exists; reject disabled banks before DB access. Build batch entries using the mapped account ID, calculated cycle end, optional fields, and a short note containing only bank ID, masked attachment key, parser version, and layout ID.

- [ ] **Step 4: Make `statement.py batch` return deterministic dispositions**

The SQL must return one row per requested entry with `disposition` equal to `new`, `update`, or `duplicate`. Identical `source='skill'` rows are `duplicate`; differing skill rows are `update`; any manual conflict or invalid row rejects the whole batch. `--rollback` and commit must expose the same ordered row set except `rolled_back`. Preserve the existing transaction-wide manual guard.

- [ ] **Step 5: Run focused/full tests and commit**

```bash
python3 .claude/skills/credit-card-statement-import/scripts/statement.py self-test
python3 -m unittest discover -s .claude/skills/credit-card-statement-import/tests -v
git add .claude/skills/credit-card-statement-import/scripts/validation.py .claude/skills/credit-card-statement-import/scripts/statement.py .claude/skills/credit-card-statement-import/tests
git commit -m "feat: validate statement envelopes before batch writes" -m "Co-authored-by: BIBIOTA <50495950+BIBIOTA@users.noreply.github.com>"
```

### Task 7: State v2 migration, processing leases, retry backoff, and scoped reset

**Files:**
- Modify: `.claude/skills/credit-card-statement-import/scripts/unattended.py`
- Modify: `.claude/skills/credit-card-statement-import/tests/test_unattended.py`

- [ ] **Step 1: Write RED migration and transition tests**

```python
def test_v1_permanent_error_migrates_to_quarantine_without_retry():
    old = {"version": 1, "attachments": {"message:attachment": {
        "status": "permanent_error", "error_code": "AMOUNT_DUE_AMBIGUOUS"}}}
    state = migrate_state(old)
    record = state["attachments"]["message:attachment"]
    self.assertEqual(record["status"], "quarantined")
    self.assertEqual(next_action(record, NOW), "skip")

def test_expired_processing_lease_becomes_retryable():
    record = {"status": "processing", "attempt_count": 1,
              "lease_expires_at": "2026-11-25T00:00:00+00:00"}
    self.assertEqual(recover_expired_lease(record, NOW)["status"], "retryable_error")

def test_fifth_retry_exhausts_to_quarantine():
    record = {"status": "retryable_error", "attempt_count": 5,
              "error_code": "DB_CONNECTION_FAILED"}
    self.assertEqual(next_retry_transition(record, NOW)["status"], "quarantined")
```

- [ ] **Step 2: Run state tests and confirm RED**

Run: `python3 -m unittest .claude/skills/credit-card-statement-import/tests/test_unattended.py -k State -v`

- [ ] **Step 3: Implement schema v2 and atomic migration**

Add `attempt_count`, `next_retry_at`, `lease_expires_at`, `parser_version`, `layout_id`, and masked `evidence_summary`. Map `imported→committed`, `manual_conflict→quarantined` with `MANUAL_STATEMENT_CONFLICT`, `permanent_error→quarantined` preserving the old code, and preserve retry metadata. Write a `.v1.bak` copy before atomically replacing the state file; migration itself never changes a quarantined record to discovered.

- [ ] **Step 4: Implement bounded exponential retry and lease recovery**

Use delays of 15 minutes, 1 hour, 4 hours, and 12 hours after attempts 1–4. Attempt 5 transitions to `quarantined` with `RETRY_EXHAUSTED`. A `processing` record gets a 30-minute lease; an expired lease becomes `retryable_error` with `INTERRUPTED_PROCESSING`.

- [ ] **Step 5: Add `state-reset --input FILE [--apply]`**

Input is a non-empty JSON array of exact attachment keys. Without `--apply`, print the matching quarantined records and no changes. With `--apply`, change only those records to `discovered`, clear retry/lease fields, and retain an audit entry with prior status/error. Reject missing keys, non-quarantined keys, wildcard input, an empty list, and more than 50 keys.

- [ ] **Step 6: Run state/CLI tests and commit**

```bash
python3 -m unittest .claude/skills/credit-card-statement-import/tests/test_unattended.py -v
git add .claude/skills/credit-card-statement-import/scripts/unattended.py .claude/skills/credit-card-statement-import/tests/test_unattended.py
git commit -m "feat: add recoverable statement attachment state" -m "Co-authored-by: BIBIOTA <50495950+BIBIOTA@users.noreply.github.com>"
```

### Task 8: Text quality gate and OCR-only fallback

**Files:**
- Modify: `.claude/skills/credit-card-statement-import/scripts/unattended.py`
- Modify: `.claude/skills/credit-card-statement-import/tests/test_unattended.py`

- [ ] **Step 1: Write RED extraction/OCR boundary tests**

Test that readable `pdftotext` output never invokes OCR; blank/garbled output invokes `pdftoppm` then `tesseract`; password remains stdin-only; OCR output contains page/confidence metadata; missing tools yield `OCR_TOOL_UNAVAILABLE`; low confidence or missing known labels yields `OCR_EVIDENCE_INSUFFICIENT`; decrypted scratch PDFs/images are removed in `finally`.

- [ ] **Step 2: Run extraction tests and confirm RED**

Run: `python3 -m unittest .claude/skills/credit-card-statement-import/tests/test_unattended.py -k Extraction -v`

- [ ] **Step 3: Implement the deterministic quality gate**

Treat text as usable only when it has at least 20 non-empty lines, at least 60% printable characters, and at least one configured layout marker for the matched bank. Otherwise, when `ocr_enabled` is true, render pages at 300 DPI and run Tesseract TSV. Preserve page number and mean word confidence; never pass OCR output directly to a payload.

- [ ] **Step 4: Enforce OCR evidence in parser/common validation**

Critical OCR evidence requires confidence `>= 90`, a page number, and a known bank-specific label. Any failed critical field rejects the whole envelope with `OCR_EVIDENCE_INSUFFICIENT`. OCR is never used to select accounts or reconcile an unequal subtotal.

- [ ] **Step 5: Run all Python tests and commit**

```bash
python3 -m unittest discover -s .claude/skills/credit-card-statement-import/tests -v
git add .claude/skills/credit-card-statement-import/scripts/unattended.py .claude/skills/credit-card-statement-import/scripts/parsers .claude/skills/credit-card-statement-import/tests
git commit -m "feat: add evidence-gated statement OCR fallback" -m "Co-authored-by: BIBIOTA <50495950+BIBIOTA@users.noreply.github.com>"
```

### Task 9: Attachment pipeline and truthful run outcomes

**Files:**
- Create: `.claude/skills/credit-card-statement-import/scripts/pipeline.py`
- Create: `.claude/skills/credit-card-statement-import/tests/test_pipeline.py`
- Modify: `.claude/skills/credit-card-statement-import/scripts/unattended.py`
- Modify: `.claude/skills/credit-card-statement-import/tests/test_unattended.py`

- [ ] **Step 1: Write RED attachment-flow and aggregation tests**

```python
def successful_dependencies():
    deps = mock.MagicMock()
    deps.extract.return_value = "已解密帳單文字"
    deps.parse.return_value = envelope()
    deps.accounts.return_value = [account()]
    deps.validate.return_value = {"entries": [{
        "account_id": "00000000-0000-0000-0000-000000000001",
        "cycle_end": "2026-11-16", "amount_due": "100"}]}
    deps.rollback.return_value = {"ok": True, "rows": [{"disposition": "new"}]}
    deps.commit.return_value = {"ok": True, "rows": [{"disposition": "new"}]}
    return deps

def attachment_result(status):
    return AttachmentResult("message:attachment", "testbank", status, None)

def test_new_attachment_moves_through_validated_to_committed():
    result = process_attachment({"key": "message:attachment", "bank_id": "testbank"},
                                successful_dependencies())
    self.assertEqual(result.status, "committed")

def test_ambiguous_parser_error_is_quarantined_without_batch_call():
    deps = successful_dependencies()
    deps.parse.side_effect = ParserError("AMOUNT_DUE_AMBIGUOUS", "ambiguous")
    self.assertEqual(process_attachment(
        {"key": "message:attachment", "bank_id": "testbank"}, deps).status,
        "quarantined")
    deps.rollback.assert_not_called()
    deps.commit.assert_not_called()

def test_candidates_with_zero_success_is_failed():
    self.assertEqual(aggregate_run([attachment_result("quarantined")]).outcome, "failed")

def test_mixed_success_and_quarantine_is_partial():
    self.assertEqual(aggregate_run([
        attachment_result("committed"), attachment_result("quarantined")]).outcome,
        "partial")
```

- [ ] **Step 2: Run focused tests and confirm RED**

Run: `python3 -m unittest .claude/skills/credit-card-statement-import/tests/test_pipeline.py -v`

- [ ] **Step 3: Implement dependency-injected attachment processing**

The ordered flow is lease → extract → parse → map → validate → rollback batch → `validated` → commit batch → `committed|duplicate`. Parser/mapping/validation/disabled-bank/manual-conflict errors quarantine. Gmail/download/tool timeout/DB deadlock/connection errors become retryable. No exception path may leave the record in `processing` after the top-level handler returns.

Define `AttachmentResult(attachment_key, bank_id, status, error_code)` and `RunResult(outcome, counts, alerts)` as frozen dataclasses. `process_attachment(candidate_metadata, deps)` returns exactly one `AttachmentResult`; `aggregate_run(results)` returns exactly one `RunResult`.

- [ ] **Step 4: Implement run aggregation and safe alert payloads**

`no_data` requires zero candidates. `success` requires every candidate committed or duplicate. `partial` requires at least one committed/duplicate plus unresolved candidates. `failed` covers workflow failure or candidates with zero committed/duplicate. Alert entries contain only bank ID/display name, masked attachment key, safe error code, attempt count, and next action; add a stable dedupe key per attachment/error/day.

- [ ] **Step 5: Expose `run --input candidates.json [--commit]`**

Default is dry-run: execute through rollback and return planned dispositions without changing attachment records to committed. `--commit` is allowed only for banks whose config has `write_enabled=true`. The command emits one JSON run result and exits `0` for `success|no_data`, `2` for `partial`, and `1` for `failed`.

- [ ] **Step 6: Run all Python tests and commit**

```bash
python3 -m unittest discover -s .claude/skills/credit-card-statement-import/tests -v
git add .claude/skills/credit-card-statement-import/scripts/pipeline.py .claude/skills/credit-card-statement-import/scripts/unattended.py .claude/skills/credit-card-statement-import/tests
git commit -m "feat: orchestrate deterministic statement imports" -m "Co-authored-by: BIBIOTA <50495950+BIBIOTA@users.noreply.github.com>"
```

### Task 10: Skill documentation, enablement report, and backfill runbook

**Files:**
- Modify: `.claude/skills/credit-card-statement-import/SKILL.md`
- Modify: `.claude/skills/credit-card-statement-import/tests/test_unattended.py`
- Create: `.claude/skills/credit-card-statement-import/scripts/enablement_report.py`
- Create: `.claude/skills/credit-card-statement-import/tests/test_enablement_report.py`

- [ ] **Step 1: Add RED documentation and enablement-report tests**

Assert the skill names all seven statuses, four run outcomes, state migration, exact reset preview/apply, dry-run-before-commit, per-bank flag, real-PDF gate, OCR boundary, zero-write alert, and backfill backup/verification commands. Report tests require all seven gates: real PDF parse, critical evidence, unique mapping, subtotal check, rollback row set, duplicate replay, and human approval.

- [ ] **Step 2: Run focused tests and confirm RED**

Run: `python3 -m unittest .claude/skills/credit-card-statement-import/tests/test_unattended.py .claude/skills/credit-card-statement-import/tests/test_enablement_report.py -v`

- [ ] **Step 3: Implement local-only enablement evidence reporting**

The report reads a non-repo JSON evidence file and emits one bank row with gate booleans and `eligible`. It refuses `eligible=true` unless all seven gates pass. It never edits `banks.json`; enabling a bank remains a reviewed code/config change. Do not store real PDF paths, extracted text, amounts, passwords, names, or full account/card identifiers in the evidence report.

- [ ] **Step 4: Update `SKILL.md` with exact operational sequence**

Document: prerequisite checks; state migration preview/apply; candidate discovery; extraction/parsing; dry-run; enablement report; reviewed flag change; commit; post-commit query; notification; scoped reset; retry/quarantine handling; and rollback recovery. Preserve the interactive workflow and manual-source protections.

- [ ] **Step 5: Run docs/full tests and commit**

```bash
python3 -m unittest discover -s .claude/skills/credit-card-statement-import/tests -v
git add .claude/skills/credit-card-statement-import/SKILL.md .claude/skills/credit-card-statement-import/scripts/enablement_report.py .claude/skills/credit-card-statement-import/tests
git commit -m "docs: add statement parser rollout runbook" -m "Co-authored-by: BIBIOTA <50495950+BIBIOTA@users.noreply.github.com>"
```

### Task 11: Local real-PDF verification and per-bank activation

**Files:**
- Modify after each approved gate: `.claude/skills/credit-card-statement-import/banks.json`
- Create outside git: `/Users/yuki/openclaw/state/zenbill-credit-card-parser-enablement.json`
- Backup outside git: timestamped state and affected `credit_card_statements` export under `/Users/yuki/openclaw/backups/zenbill-credit-card-statements/`

- [ ] **Step 1: Verify host tools without modifying data**

Run `qpdf --version`, `pdftotext -v`, `pdftoppm -v`, `tesseract --version`, `security help`, and `python3 --version`. If an OCR tool is absent, keep OCR-required banks disabled and report `OCR_TOOL_UNAVAILABLE`; do not weaken the gate.

- [ ] **Step 2: Back up state and affected production rows**

Copy the state file to a timestamped backup and export only the current-period affected rows from `zenbill_prod.credit_card_statements` with account IDs, cycle ends, amounts, source, and timestamps. Verify both backup files are non-empty/readable before any reset or commit.

- [ ] **Step 3: Validate the five current-period banks locally**

For Taishin, Cathay, DBS, Sinopac, and Esun: decrypt the real PDF; run its bank parser; inspect masked evidence; map accounts; run batch rollback; replay to prove duplicate semantics; compare the planned payload with the PDF manually; then record the seven gate booleans in the local enablement file. Real PDFs and extracted text never enter git.

- [ ] **Step 4: Validate historical banks and keep missing samples disabled**

Repeat the seven gates for Mega, Fubon, Ubot, and HNCB using real historical credit-card PDFs. Keep CTBC disabled until an actual credit-card statement exists. Any other bank lacking a valid real sample stays disabled and produces `BANK_WRITE_DISABLED`, not a guessed import.

- [ ] **Step 5: Enable one reviewed bank at a time**

For each eligible bank, change only that bank's `write_enabled` to `true`, run config/parser/full tests, commit, then dry-run the next schedule. Never flip all 10 flags in one change.

```bash
git add .claude/skills/credit-card-statement-import/banks.json
git commit -m "chore: enable <bank-id> statement writes" -m "Co-authored-by: BIBIOTA <50495950+BIBIOTA@users.noreply.github.com>"
```

- [ ] **Step 6: Scoped current-period backfill**

Generate an exact attachment-key list for the affected period, run `state-reset` preview, compare it with the dry-run result, apply only those keys, then execute one transaction commit. Verify DB rows by bank/account/cycle/currency/amount and confirm Taishin/DBS existing records are `duplicate`, not new rows. On any mismatch restore the state backup, retain DB rollback evidence, disable the affected bank, and alert.

### Task 12: Automation outcome wiring and two-run observation

**Files:**
- Modify through OpenClaw automation API: existing `ZenBill 信用卡帳單每日匯入` job
- No repository file unless the job prompt is versioned in this repo.

- [ ] **Step 1: Read and save the current automation definition**

Record the job ID, schedule, timezone, enabled state, prompt, delivery target, and latest run ID before editing. Keep `30 9 * * *` and `Asia/Taipei` unchanged unless separately approved.

- [ ] **Step 2: Update the job to consume the run-result contract**

The job must treat exit/result `success` and `no_data` as successful, surface `partial` as warning, and mark `failed` as failed. It must notify on zero-write-with-candidates, quarantine, retry exhaustion, unknown layout, or rollback/commit mismatch. It must not reduce success to “agent turn returned normally.”

- [ ] **Step 3: Force-run in dry-run mode and verify delivery**

Confirm the run lists each candidate disposition, writes no production statement rows, does not leak sensitive text, and reports `failed` if all candidates quarantine.

- [ ] **Step 4: Enable commit only for approved bank flags**

Force-run once with commit after the scoped backfill is approved. Query production rows and state records afterward. If delivery or DB verification is unavailable, report the result as unverified and leave commit disabled.

- [ ] **Step 5: Observe two scheduled runs before removing the legacy path**

Both runs must have correct outcome classification, no parser/mapping/batch mismatch, no duplicate notifications, and no stuck processing leases. Only then remove the old ad-hoc field-recognition instructions/code in a separate reviewed commit.

### Task 13: Final verification and branch handoff

**Files:** All changed repository files.

- [ ] **Step 1: Run fresh complete checks**

```bash
python3 .claude/skills/credit-card-statement-import/scripts/statement.py self-test
python3 -m unittest discover -s .claude/skills/credit-card-statement-import/tests -v
python3 -m json.tool .claude/skills/credit-card-statement-import/banks.json >/dev/null
git diff --check
```

Expected: self-test prints `ok`; every unit/contract/integration test passes; JSON validation and diff check exit 0.

- [ ] **Step 2: Run leakage and forbidden-path scans**

```bash
rg -n '(?i)(password|secret|identity_number|birth_date).*[:=].+|-[u]pw|\b[A-Z][12][0-9]{8}\b|[0-9]{12,19}' .claude/skills/credit-card-statement-import docs/superpowers
```

Review every match. Expected: only safe field names, documentation, masked/synthetic fixture values, and the explicit prohibition of `-upw`; no credential, identity number, full card number, PDF text, or real-person data.

- [ ] **Step 3: Compare implementation against the approved design**

Check all 10 parser modules/fixtures, seven statuses, four outcomes, v1 migration, five-attempt retry, scoped reset, OCR boundary, exact mapping, feature flags, manual guard, atomic batch, duplicate semantics, alert redaction, enablement gates, current-period backfill, and two-run observation. Record any intentionally disabled bank and the missing gate.

- [ ] **Step 4: Use `superpowers:requesting-code-review`, address findings, and rerun Step 1**

Do not claim completion until the fresh rerun is green and production/backfill verification is either proven or explicitly reported as pending.

- [ ] **Step 5: Use `superpowers:finishing-a-development-branch`**

Present merge/PR/keep/discard options only after tests and review pass. Every new commit must include:

```text
Co-authored-by: BIBIOTA <50495950+BIBIOTA@users.noreply.github.com>
```
