# Credit Card Statement Import Reliability Implementation Plan

> 2026-11-25 rewrite. The previous "parser hardening" plan (per-bank deterministic parsers, anonymous fixture corpus, Tesseract OCR fallback, per-bank activation gates) is cancelled: the user decided the agent reads each PDF itself. Its Tasks 1–3 code (parser contract, registry, fixtures, sanitizer/minimizer) has been deleted; strict normalizers and exact account mapping were kept and moved onto `scripts/statement_types.py`.
>
> Spec: `docs/superpowers/specs/2026-11-25-credit-card-statement-import-reliability-design.md`
>
> **For agentic workers:** execute task by task with TDD (RED → GREEN), one commit per task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** The unattended job processes each Gmail statement exactly once, turns the agent's reading of the PDF into a write/quarantine decision by fixed program rules (so the same PDF always yields the same result), allocates combined-statement differences without asking, retries only transient failures, and reports truthful run outcomes.

**Architecture:** The agent extracts values plus evidence into a candidate JSON. `unattended.py validate` owns every decision after that: normalization, exact account mapping, cycle gap, combined subtotal, carryover/reward allocation, fixed error codes. `statement.py batch` stays the only write boundary. Attachment state v2 owns retry, quarantine, reset, and run aggregation.

**Tech Stack:** Python 3 stdlib (`argparse`, `dataclasses`, `decimal`, `json`, `unittest`), PostgreSQL via the existing `psql` boundary, Poppler `pdftotext`, qpdf + macOS PDFKit fallback, macOS Keychain, OpenClaw automation. No OCR engine.

---

## File map

- `scripts/statement_types.py` — `Evidence`, `StatementCandidate`, `StatementDataError` (exists).
- `scripts/normalizers.py` — strict money/date/currency/last-4 parsing (exists).
- `scripts/account_mapping.py` — exact bank/last-4/currency/alias mapping (exists).
- `scripts/validation.py` — new: candidate JSON → validated batch payload or one fixed error code.
- `scripts/allocation.py` — new: combined-statement reward and carryover allocation.
- `scripts/unattended.py` — CLI, state v2, error-code whitelist, run aggregation.
- `scripts/statement.py` — DB boundary; adds read-only queries allocation needs.
- `banks.json` — adds `reward_host_account`; fills confirmed `card_last4`.
- `SKILL.md` — agent workflow, candidate JSON contract, per-bank reading notes.

All paths are under `.claude/skills/credit-card-statement-import/`.

---

### Task 1: Stable attachment key and locked-keychain error — DONE

- [x] `attachment_key(message_id, part_id)`; `--part-id` required on `state-action` / `state-mark`; `attachmentId` stored only as a note.
- [x] Legacy `message_id:attachmentId` records inherited per message by strongest status (`imported` > `manual_conflict` > `permanent_error` > `retryable_error`), including notification identity on retry.
- [x] `security` exit 36 → `KEYCHAIN_LOCKED` instead of `IDENTITY_NOT_CONFIGURED`.
- [x] SKILL.md Unattended Workflow uses `--part-id`.

### Task 2: Remove parser/OCR scaffolding — DONE

- [x] Delete `scripts/parsers/`, `minimize_fixture.py`, `sanitize_fixture.py`, `tests/fixture_manifest.json`, `tests/fixtures/`, `tests/test_parsers.py`.
- [x] Move `Evidence`, `StatementCandidate`, `StatementDataError` to `scripts/statement_types.py`; drop `StatementEnvelope`.
- [x] Remove `parser_layouts` and `ocr_enabled` from `banks.json` and its validation.

### Task 3: Remove `write_enabled` — DONE

- [x] User decided to delete it (every bank was `false` and nothing read it). Removed from `banks.json` and config validation; config validation now rejects it as an unknown field.

### Task 4: Confirmed card last-4 hints — DONE (12 of 23)

- [x] User confirmed 12 last-4 values from the 國泰, 永豐, 玉山, 兆豐, 聯邦 statements (玉山熊本熊 TWD/JPY share 0502, 永豐幣倍 TWD/JPY share 0402; currency disambiguates).
- [x] Filled in `banks.json`; tests pin the exact confirmed set and check each hint maps exactly one account.
- [ ] Remaining 11 (台新 ×2, 星展, 富邦, 華南 ×2, 國泰台朔, 永豐 Green, 中信 ×3 + 中華電信): OpenClaw fills them from statements it reads, then the user confirms. Until then a card shown only by last-4 quarantines as `ACCOUNT_MAPPING_MISSING`.

### Task 5: Candidate JSON contract and `validate`

- [ ] RED tests: one test per error code in the spec's whitelist; positive cases for single card, multi-currency (玉山 TWD+JPY), combined statement.
- [ ] Implement `validation.py` and `unattended.py validate --input FILE`: schema → `normalizers` → evidence present for every required field → `account_mapping` → `statement.py cycle` gap ≤ 7 → combined subtotal + `bank_carryover` = `declared_total`. Output a batch payload, or `{"ok": false, "error_code": ...}`.
- [ ] Agent-supplied overrides (account id, note, allocation) are rejected.
- [ ] Commit.

### Task 6: Combined-statement allocation rules

- [ ] RED golden tests built from the 2026-11 manual imports, using synthetic card numbers and illustrative amounts that keep the same relationships:
  - 永豐: subtotals 0402 −200 / 0401 5,000 / 0403 1,500 / 0404 2,000 / 0405 −2, total 8,300, previous period fully paid in ZenBill → Sports 4,800, 大戶 1,500, Daway 2,000, JCB 0, 幣倍 0, Green 0.
  - 玉山 TWD: Unicard 5,000, 熊本熊 −200, carryover 20, total 4,820 → Unicard 5,020, 熊本熊 −200.
  - A case where ZenBill shows exactly one underpaid card → carryover lands there.
  - A case with no host and no underpaid card → `CARRYOVER_UNALLOCATED`.
- [ ] Add `reward_host_account` to `banks.json` (永豐 → 永豐Sports信用卡); add a read-only `statement.py` query returning previous-period due vs. paid per account.
- [ ] Implement `allocation.py`; generate each row's `note`; commit.

### Task 7: Fixed error-code whitelist

- [ ] RED: `state-mark` rejects an error code outside the spec list; every code the scripts can raise is in the list.
- [ ] Implement; commit.

### Task 8: State v2 migration, leases, retry backoff, scoped reset

- [ ] RED tests: v1 → v2 migration (`imported→committed`, `manual_conflict→quarantined`, `permanent_error→quarantined`, merge legacy keys per message); expired `processing` lease → `retryable_error`; 5th retry → `quarantined` with `RETRY_EXHAUSTED`; reset preview/apply, rejects wildcard, empty, or >50 keys.
- [ ] Implement: write `.v1.bak` before atomically replacing the state; backoff 15 min / 1 h / 4 h / 12 h; 30-minute lease; `state-reset --input FILE [--apply]`.
- [ ] Commit.

### Task 9: Truthful run outcomes and alerts

- [ ] RED: four outcomes, especially "candidates but zero committed/duplicate" = `failed`; alert payload has no PDF text, full card number, ID, birth date, or password.
- [ ] Implement `run-summary --input FILE`: exits 0 for `success|no_data`, 2 for `partial`, 1 for `failed`; stable dedupe key per attachment/error/day.
- [ ] Commit.

### Task 10: SKILL.md workflow and per-bank reading notes

- [ ] Rewrite the Unattended Workflow: decrypt → agent reads text layer, or looks at the page image when labels are images or garbled → candidate JSON → `validate` → `batch` → `state-mark` → `run-summary`.
- [ ] Add the per-bank reading notes from the spec (兆豐, 聯邦, 國泰, 永豐, 玉山), plus 台新/星展/富邦/華南/中信 as they are observed.
- [ ] Contract test pins the key markers; commit.

### Task 11: Rollback replay of 2026-11 and two-run observation

- [ ] With `batch --rollback`, replay the 2026-11 statements (國泰, 永豐, 玉山, 台新, 星展). The planned rows must equal what is already in `zenbill_prod`; any difference stops the rollout.
- [ ] Watch two scheduled runs: no reprocessing of seen mail, no codes outside the whitelist, correct outcome. Record the results in the PR.

### Task 12: Final verification and handoff

- [ ] Full test suite green; `git status` clean apart from intended files.
- [ ] Hand the branch to the user for merge. The deploy hook builds the main checkout's working tree (not the pushed commit), so confirm with the user before any push.
