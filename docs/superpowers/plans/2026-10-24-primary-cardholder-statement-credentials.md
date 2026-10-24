# Primary Cardholder Statement Credentials Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace per-bank PDF passwords with one validated `primary` cardholder identity profile, derive each bank password only in memory, and expand unattended matching to all 10 ZenBill card issuers.

**Architecture:** Keep two secrets in macOS Keychain under fixed service names and account `primary`. `unattended.py` validates the identity data, selects one explicit strategy from non-secret `banks.json`, derives the PDF password in memory, and sends it only to qpdf stdin. Bank selection uses exact sender addresses plus anchored credit-card subject patterns; account mapping uses non-secret account-name patterns and must be unique.

**Tech Stack:** Python 3 stdlib, `unittest`, macOS Keychain `/usr/bin/security`, qpdf, Poppler `pdftotext`, JSON bank configuration, OpenClaw automation.

---

## File map

- `.claude/skills/credit-card-statement-import/scripts/unattended.py`: identity validation, strategy derivation, bank matching, Keychain reads, safe extraction, and credential-check CLI.
- `.claude/skills/credit-card-statement-import/banks.json`: 10 issuers with exact sender, anchored subject pattern, strategy, effective date, and account-name patterns.
- `.claude/skills/credit-card-statement-import/tests/test_unattended.py`: RED/GREEN tests for credentials, security boundaries, config matching, all 24 account names, and skill contract.
- `.claude/skills/credit-card-statement-import/SKILL.md`: document the single-profile setup, supported strategies, error codes, and removal of per-bank password services.
- `docs/superpowers/specs/2026-10-24-automated-credit-card-statement-import-design.md`: already approved source of truth; change only if implementation uncovers a contradiction.
- `/Users/yuki/openclaw/state/zenbill-credit-card-statement-import.json`: preserve existing attachment keys and statuses; no schema migration is required.
- OpenClaw automation `684a090c-261a-486c-b338-5935bff5bf6c`: remain disabled and rollback-only until real PDFs pass.

### Task 1: Identity validation and password derivation

**Files:**
- Modify: `.claude/skills/credit-card-statement-import/tests/test_unattended.py`
- Modify: `.claude/skills/credit-card-statement-import/scripts/unattended.py`

- [ ] **Step 1: Write failing validation tests**

Add table-driven tests that require `normalize_identity_number()` to uppercase and validate the Taiwan citizen-ID checksum, and `normalize_birth_date()` to accept only a real Gregorian `YYYYMMDD` date. Tests must use published synthetic examples rather than Yuki's values.

```python
def test_identity_is_uppercased_and_checksum_validated(self):
    self.assertEqual(unattended.normalize_identity_number("a123456789"), "A123456789")

def test_invalid_identity_uses_safe_error(self):
    with self.assertRaises(unattended.UnattendedError) as raised:
        unattended.normalize_identity_number("A123456788")
    self.assertEqual(raised.exception.code, "IDENTITY_INVALID_FORMAT")
    self.assertNotIn("A123456788", str(raised.exception))

def test_birth_date_must_be_real_yyyymmdd(self):
    with self.assertRaises(unattended.UnattendedError) as raised:
        unattended.normalize_birth_date("20260229")
    self.assertEqual(raised.exception.code, "BIRTH_DATE_INVALID_FORMAT")
```

- [ ] **Step 2: Run the focused tests and confirm RED**

Run:

```bash
python3 -m unittest .claude.skills.credit-card-statement-import.tests.test_unattended.CredentialValidationTest -v
```

Expected: failures because the normalization functions do not exist.

- [ ] **Step 3: Implement the minimal validators**

Add constants for account `primary` and services `zenbill.statement.identity-number` / `zenbill.statement.birth-date`. Implement the standard Taiwan citizen-ID letter mapping/checksum and strict `datetime.strptime(value, "%Y%m%d")` round-trip. Error messages name only the safe error class, never the rejected value.

- [ ] **Step 4: Write RED tests for the three explicit strategies**

```python
CASES = {
    "identity_full_upper": "A123456789",
    "identity_suffix_2_birth_mmdd": "890203",
    "identity_suffix_4_birth_mmdd": "67890203",
}
```

Test that birth date is not required for `identity_full_upper`, unsupported strategies return `PASSWORD_RULE_UNSUPPORTED`, and statement months earlier than `effective_from` return the same safe code.

- [ ] **Step 5: Implement `derive_pdf_password()` and verify GREEN**

The function accepts one validated bank config and a `YYYY-MM` statement month, calls a supplied secret reader only for required services, and returns the derived password in memory. It must not try a fallback strategy.

- [ ] **Step 6: Run all Python tests and commit**

```bash
python3 -m unittest discover -s .claude/skills/credit-card-statement-import/tests -v
git add .claude/skills/credit-card-statement-import/scripts/unattended.py .claude/skills/credit-card-statement-import/tests/test_unattended.py
git commit -m "feat: derive statement passwords from cardholder profile" -m "Co-authored-by: BIBIOTA <50495950+BIBIOTA@users.noreply.github.com>"
```

### Task 2: Ten-bank configuration and deterministic matching

**Files:**
- Modify: `.claude/skills/credit-card-statement-import/banks.json`
- Modify: `.claude/skills/credit-card-statement-import/tests/test_unattended.py`
- Modify: `.claude/skills/credit-card-statement-import/scripts/unattended.py`

- [ ] **Step 1: Write a failing bank-schema contract**

Require exactly these IDs: `ctbc`, `mega`, `taishin`, `cathay`, `fubon`, `dbs`, `sinopac`, `esun`, `ubot`, `hncb`. Every record must have `display_name`, non-empty `sender_addresses`, anchored `subject_patterns`, one supported `password_strategy`, optional `effective_from`, and non-empty `account_name_patterns`. Reject `keychain_service`, unknown fields, invalid regexes, and duplicate sender+subject matches.

- [ ] **Step 2: Add failing real-header and exclusion fixtures**

Use only sender/subject metadata observed in Gmail. Positive examples include:

```python
("service@pxbillrc01.cathaybk.com.tw", "國泰世華銀行信用卡2026年10月電子帳單", "cathay")
("webmaster@bhurecv.taishinbank.com.tw", "台新信用卡電子帳單 2026年10月", "taishin")
("ebillservice@newebill.banksinopac.com.tw", "永豐銀行信用卡2026年10月份電子帳單通知", "sinopac")
```

Negative fixtures must include similarly addressed bank/general statements such as `台新銀行綜合對帳單`, `國泰世華銀行綜合對帳單`, `玉山銀行...綜合對帳單`, `兆豐銀行對帳單`, and payment/marketing notices.

- [ ] **Step 3: Add the 24-account mapping contract**

Store the non-secret account names returned by `statement.py accounts` in the test and assert every name matches exactly one bank. Include `中華電信聯名卡` in CTBC and both JPY account names in their issuer groups.

- [ ] **Step 4: Run tests and confirm RED**

Expected: current five-bank config fails count/schema/mapping tests and general subject keywords admit false positives.

- [ ] **Step 5: Implement config validation and matchers**

Implement `validate_bank_config()`, `match_bank(sender, subject)`, and `match_account_bank(account_name)`. Parse display-name email headers with `email.utils.parseaddr`, lowercase the address, and require exactly one match or return `BANK_NOT_SUPPORTED` / `BANK_MATCH_AMBIGUOUS`.

- [ ] **Step 6: Replace `banks.json` with the 10 verified issuers**

Use exact observed statement senders and anchored patterns. Strategies are `identity_full_upper` for CTBC, Mega, Cathay, Fubon, Sinopac, Esun, Ubot, HNCB; `identity_suffix_2_birth_mmdd` for Taishin with `effective_from: "2024-12"`; and `identity_suffix_4_birth_mmdd` for DBS.

- [ ] **Step 7: Verify and commit**

Run all skill tests, `python3 .../unattended.py match-bank` positive/negative smoke cases, then commit with the required co-author trailer.

### Task 3: Keychain profile and safe PDF extraction

**Files:**
- Modify: `.claude/skills/credit-card-statement-import/tests/test_unattended.py`
- Modify: `.claude/skills/credit-card-statement-import/scripts/unattended.py`

- [ ] **Step 1: Write failing Keychain-call tests**

Assert `/usr/bin/security find-generic-password -w -s <fixed-service> -a primary` is used. Full-identity banks must read only the identity service; Taishin/DBS must read identity and birth-date services. Missing items map to `IDENTITY_NOT_CONFIGURED` or `BIRTH_DATE_NOT_CONFIGURED` without stdout/stderr leakage.

- [ ] **Step 2: Write failing extraction security tests**

Call `extract_bank_pdf_text(pdf, bank_id, statement_month)`. Assert derived password appears only in qpdf `input`, never argv, exception text, JSON, `repr(call_args)` for later processes, or bank config. Assert qpdf rejection maps to `PDF_PASSWORD_REJECTED` and `TemporaryDirectory` cleanup happens on qpdf and pdftotext failures.

- [ ] **Step 3: Run focused tests and confirm RED**

Expected: signature mismatch and old `keychain_service` lookup behavior.

- [ ] **Step 4: Implement profile reads and integrated extraction**

Split responsibilities into `read_keychain_secret()`, `derive_bank_password()`, and `extract_bank_pdf_text()`. Clear local password references immediately after qpdf returns. Keep downloaded/encrypted and decrypted files inside the caller's run-scoped temporary directory contract.

- [ ] **Step 5: Add `credentials-check` and update `extract-text` CLI**

`credentials-check` returns only:

```json
{"ok":true,"identity":{"configured":true,"valid":true},"birth_date":{"configured":true,"valid":true}}
```

`extract-text` requires `--bank`, `--statement-month YYYY-MM`, and `--input`; remove `--keychain-account`. No CLI output may contain secret material.

- [ ] **Step 6: Verify and commit**

Run focused tests, all Python tests, CLI `--help`, and a fake-subprocess security scan before committing.

### Task 4: Skill contract and migration documentation

**Files:**
- Modify: `.claude/skills/credit-card-statement-import/tests/test_unattended.py`
- Modify: `.claude/skills/credit-card-statement-import/SKILL.md`

- [ ] **Step 1: Extend the failing documentation contract**

Require the two fixed Keychain services, account `primary`, all three strategy names, `--statement-month`, safe error codes, and a statement that old `zenbill.credit-card-statement.<bank>` entries are neither read nor deleted automatically. Assert the old phrase `Keychain service name` and `keychain_service` are absent.

- [ ] **Step 2: Run the contract and confirm RED**

Expected: current unattended section still documents per-bank Keychain services.

- [ ] **Step 3: Update only the unattended credential sections**

Preserve the interactive workflow and atomic import/notification rules. Document masked setup commands exactly, credential check, strategy table, Taishin effective date, no fallback guessing, and the rollback-only activation gate.

- [ ] **Step 4: Verify skill mechanically**

Run the documentation contract and all Python tests. Subagent pressure tests are omitted because this session is explicitly not authorized to spawn subagents; the repository contract test is the allowed deterministic substitute.

- [ ] **Step 5: Commit**

Commit the skill and contract test with the required co-author trailer.

### Task 5: Safe migration proof and automation gate

**Files:**
- No secret values or generated PDFs in git.
- Read/update OpenClaw automation only after code verification.

- [ ] **Step 1: Run fresh static and unit verification**

```bash
python3 .claude/skills/credit-card-statement-import/scripts/statement.py self-test
python3 -m unittest discover -s .claude/skills/credit-card-statement-import/tests -v
pnpm --filter @zenbill/shared typecheck
git diff --check
```

- [ ] **Step 2: Scan for forbidden credential design remnants**

Verify changed production files contain no `keychain_service`, per-bank service names, `pdftotext -upw`, identity values, birthdays, or password fixtures outside test-only synthetic values.

- [ ] **Step 3: Inspect Keychain configuration without printing values**

Run `credentials-check`. If either item is missing, stop before real PDF extraction and present the two masked `security add-generic-password ... -w` commands. Never ask for values in chat.

- [ ] **Step 4: Force-run real current-month rollback only when configured**

For each current candidate, verify unique bank match, password derivation, PDF extraction, parsing, account mapping, `statement.py batch --rollback`, safe state behavior, and notification summary. Confirm production statement/notification row counts are unchanged.

- [ ] **Step 5: Keep automation disabled unless every activation condition passes**

Read automation `684a090c-261a-486c-b338-5935bff5bf6c`. Update its rollback prompt to the new CLI only after tests pass. Do not switch to commit mode or enable it unless current Cathay/Taishin PDFs and notification delivery pass.

- [ ] **Step 6: Complete branch verification**

Use `superpowers:verification-before-completion`, inspect every commit and diff, then use `superpowers:finishing-a-development-branch` to present integration choices.
