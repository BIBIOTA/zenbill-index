# Automated Credit Card Statement Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an unattended, idempotent Gmail-to-ZenBill credit-card statement workflow that preserves manual statements, writes combined statements atomically, and creates one ZenBill notification with best-effort Expo push.

**Architecture:** Keep Gmail discovery and bank-PDF interpretation in the existing repo-owned skill, while moving all deterministic and dangerous operations into testable Python CLIs. `statement.py batch` owns transactional validation/upsert; `unattended.py` owns candidate keys, durable state, notification summaries, macOS Keychain password retrieval, and safe PDF text extraction. OpenClaw schedules an isolated agent turn at 09:30 and enables it only after Keychain credentials and a rollback force-run succeed.

**Tech Stack:** Python 3 stdlib (`argparse`, `json`, `unittest`, `subprocess`, atomic file replacement), PostgreSQL via `psql`, macOS Keychain, qpdf, macOS PDFKit/clang compatibility fallback, Poppler `pdftotext`, Go notification domain constants, TypeScript shared types, OpenClaw automations.

---

## File map

- `.claude/skills/credit-card-statement-import/scripts/statement.py`: add stable JSON errors and an atomic batch import command.
- `.claude/skills/credit-card-statement-import/scripts/unattended.py`: pure scheduling/state/summary helpers plus secure Keychain-to-qpdf extraction.
- `.claude/skills/credit-card-statement-import/banks.json`: non-secret bank IDs, Gmail hints, and Keychain service names.
- `.claude/skills/credit-card-statement-import/tests/test_statement.py`: batch payload and SQL behavior tests.
- `.claude/skills/credit-card-statement-import/tests/test_unattended.py`: date window, state transitions, redaction, summary, and subprocess argument tests.
- `.claude/skills/credit-card-statement-import/SKILL.md`: add the unattended workflow and stop conditions without weakening the interactive workflow.
- `packages/shared/src/types/index.ts`: expose `CREDIT_CARD_STATEMENT_IMPORTED` to clients.
- `backend/internal/domain/notification.go` (independent backend repository): define the same notification type constant.
- `docs/superpowers/specs/2026-10-24-automated-credit-card-statement-import-design.md`: record the Keychain substitution forced by current OpenClaw Secret Store limitations.

### Task 1: Atomic batch import contract

**Files:**
- Create: `.claude/skills/credit-card-statement-import/tests/test_statement.py`
- Modify: `.claude/skills/credit-card-statement-import/scripts/statement.py`

- [ ] **Step 1: Write failing tests for payload validation and transactional SQL**

```python
ACCOUNT_ID = "00000000-0000-0000-0000-000000000001"

def entry():
    return {"account_id": ACCOUNT_ID, "cycle_end": "2026-10-16", "amount_due": "11750"}

def test_validate_batch_rejects_duplicate_account_cycle(self):
    payload = {"entries": [entry(), entry()]}
    with self.assertRaises(statement.BatchInputError) as raised:
        statement.validate_batch_payload(payload)
    self.assertEqual(raised.exception.code, "DUPLICATE_ENTRY")

def test_batch_sql_guards_manual_rows_before_any_upsert(self):
    sql = statement.batch_sql({"entries": [entry()]}, rollback=False)
    self.assertIn("MANUAL_CONFLICT", sql)
    self.assertIn("jsonb_to_recordset", sql)
    self.assertTrue(sql.rstrip().endswith("COMMIT;"))
```

- [ ] **Step 2: Run tests and confirm RED**

Run: `python3 -m unittest discover -s .claude/skills/credit-card-statement-import/tests -p 'test_statement.py' -v`

Expected: failures because `validate_batch_payload`, `BatchInputError`, and `batch_sql` do not exist.

- [ ] **Step 3: Implement the minimal batch contract**

Add `BatchInputError(code, message)`, strict top-level `entries` validation, duplicate `(account_id, cycle_end)` rejection, supported optional fields only, and one SQL transaction using `jsonb_to_recordset`. The SQL must compute a problem code before `INSERT`, skip all inserts when any problem exists, reject existing `source='manual'`, enforce one user, CREDIT account type, non-null closing day, and legal cycle end, and return one JSON object:

```json
{"ok":true,"error_code":null,"rows":[],"rolled_back":false}
```

or:

```json
{"ok":false,"error_code":"MANUAL_CONFLICT","rows":[],"rolled_back":false}
```

- [ ] **Step 4: Add and verify `batch --input FILE`**

The parser reads JSON from a path or `-`, keeps `--db`, `--rollback`, and `--print-sql`, prints JSON for both success and stable failures, and exits non-zero on failure. Run the focused tests until green, then run `statement.py self-test`.

- [ ] **Step 5: Commit**

```bash
git add .claude/skills/credit-card-statement-import/scripts/statement.py .claude/skills/credit-card-statement-import/tests/test_statement.py
git commit -m "feat: add atomic statement batch import" -m "Co-authored-by: BIBIOTA <50495950+BIBIOTA@users.noreply.github.com>"
```

### Task 2: Durable unattended state and safe PDF extraction

**Files:**
- Create: `.claude/skills/credit-card-statement-import/scripts/unattended.py`
- Create: `.claude/skills/credit-card-statement-import/banks.json`
- Create: `.claude/skills/credit-card-statement-import/tests/test_unattended.py`

- [ ] **Step 1: Write failing tests for the pure state machine**

```python
def test_month_window_crosses_year():
    assert unattended.gmail_window(date(2027, 1, 4)) == (date(2027, 1, 1), date(2027, 2, 1))

def test_imported_with_failed_notification_retries_only_notification():
    record = {"status": "imported", "notification_status": "failed"}
    assert unattended.next_action(record) == "notify"

def test_manual_conflict_is_terminal():
    assert unattended.next_action({"status": "manual_conflict"}) == "skip"
```

- [ ] **Step 2: Run tests and confirm RED**

Run: `python3 -m unittest discover -s .claude/skills/credit-card-statement-import/tests -p 'test_unattended.py' -v`

Expected: import failure because `unattended.py` does not exist.

- [ ] **Step 3: Implement pure helpers and atomic state writes**

Implement `gmail_window`, `attachment_key`, `next_action`, once-per-day error notification decisions, a versioned state document, and `os.replace` atomic persistence. State records may contain IDs, status, timestamps, safe error codes, statement references, and notification IDs, but never PDF text, complete card numbers, or password material.

- [ ] **Step 4: Write RED tests for secure extraction, then implement it**

The test stubs subprocesses and asserts the password is sent only on stdin to qpdf, never appears in argv/output/state. Production flow:

```text
security find-generic-password -w -s <service> -a <account>
  -> qpdf --password-file=- --decrypt encrypted.pdf decrypted.pdf
  -> if qpdf rejects the same valid password for a PDF compatibility reason:
       compile run-scoped PDFKit helper and pass the same password on stdin
  -> pdftotext -layout decrypted.pdf -
  -> unlink decrypted.pdf in finally
```

Fail with stable codes `PASSWORD_NOT_CONFIGURED`, `PDF_PASSWORD_REJECTED`, or `PDF_TEXT_EXTRACTION_FAILED`. Require qpdf and never fall back to `pdftotext -upw` because that exposes the password in the process list. PDFKit is an engine fallback only: it must receive the same password on stdin and must not try any alternate password rule.

- [ ] **Step 5: Add non-secret bank metadata and CLI commands**

Define `cathay`, `sinopac`, `taishin`, `ctbc`, and `esun` with sender/subject hints and Keychain service names. Add commands `window`, `key`, `state-action`, `state-mark`, `extract-text`, and `summary`; every command emits machine-readable JSON except `extract-text`, which emits statement text to stdout only for the parsing agent.

- [ ] **Step 6: Commit**

```bash
git add .claude/skills/credit-card-statement-import/banks.json .claude/skills/credit-card-statement-import/scripts/unattended.py .claude/skills/credit-card-statement-import/tests/test_unattended.py
git commit -m "feat: add unattended statement state machine" -m "Co-authored-by: BIBIOTA <50495950+BIBIOTA@users.noreply.github.com>"
```

### Task 3: Idempotent ZenBill notification command

**Files:**
- Modify: `.claude/skills/credit-card-statement-import/scripts/statement.py`
- Modify: `.claude/skills/credit-card-statement-import/tests/test_statement.py`
- Modify: `packages/shared/src/types/index.ts`
- Modify in backend worktree: `internal/domain/notification.go`
- Create in backend worktree: `internal/domain/notification_test.go`

- [ ] **Step 1: Write RED tests for notification identity and summary**

Test that a supplied UUID is used as the notification primary key, `ON CONFLICT (id) DO NOTHING` prevents duplicate rows, the type is `CREDIT_CARD_STATEMENT_IMPORTED`, `resource_type` is `notifications`, and a retry reports the same notification ID.

- [ ] **Step 2: Implement `notify --input FILE`**

Input contains `notification_id`, `user_id`, `title`, and `body`. Insert idempotently, read the user push token, then POST one Expo message with `{resource_type:"notifications"}`. Return:

```json
{"ok":true,"notification_id":"...","notification_created":true,"push_status":"sent"}
```

Push failure returns `ok:true`, keeps the DB row, and uses `push_status:"failed"`; DB failure returns `ok:false` and a stable code. Never print the push token.

- [ ] **Step 3: Add frontend/backend notification constants with tests**

Add the string literal to the shared TypeScript union. In the backend repo, add `NotificationTypeCreditCardStatementImported` and a unit test asserting its wire value.

- [ ] **Step 4: Run focused Python, Go, and TypeScript checks**

Run:

```bash
python3 -m unittest discover -s .claude/skills/credit-card-statement-import/tests -v
go test ./internal/domain/... -v
pnpm --filter @zenbill/shared typecheck
```

- [ ] **Step 5: Commit both repositories**

Use separate commits in the outer and backend worktrees, each with the required BIBIOTA co-author trailer.

### Task 4: Unattended skill workflow

**Files:**
- Modify: `.claude/skills/credit-card-statement-import/SKILL.md`
- Modify: `.claude/skills/credit-card-statement-import/tests/test_unattended.py`
- Modify: `docs/superpowers/specs/2026-10-24-automated-credit-card-statement-import-design.md`

- [ ] **Step 1: Add a failing documentation contract test**

Read `SKILL.md` and assert it distinguishes interactive and unattended modes, names the state path, prohibits manual overwrite, requires whole-batch validation, requires marking imported before notification, and forbids password argv/logging.

- [ ] **Step 2: Run the contract test and confirm RED**

Expected: missing unattended workflow markers.

- [ ] **Step 3: Add the minimal unattended section**

Document exact commands, state transitions, stop conditions, bank metadata, Keychain/qpdf requirement, scratch cleanup, and retry semantics. Keep Steps 1–8 unchanged for interactive imports.

- [ ] **Step 4: Amend the design constraint**

Record that OpenClaw Secret Store cannot currently reveal values to a local PDF decoder and that macOS Keychain is the approved host-local substitute. Preserve the invariant that secrets never enter prompt, repo, logs, state, or argv.

- [ ] **Step 5: Run docs contract and all Python tests, then commit**

Commit with the required co-author trailer.

### Task 5: Rollback proof and deployment preparation

**Files:**
- Create outside git: `/Users/yuki/openclaw/state/zenbill-credit-card-statement-import.json` only after code tests pass.
- Create through OpenClaw automation API: disabled `zenbill-credit-card-statements-daily` job.

- [ ] **Step 1: Install/verify host prerequisites**

Verify `gog`, `security`, `qpdf`, and `pdftotext`. If qpdf is absent, install it with Homebrew and verify `qpdf --version`.

- [ ] **Step 2: Create an empty versioned state atomically**

Use `unattended.py state-action` against the final workspace state path, allowing the helper to create `{ "version": 1, "attachments": {} }`.

- [ ] **Step 3: Create the automation disabled**

Create cron `30 9 * * *`, timezone `Asia/Taipei`, isolated agent turn, ZenBill workdir, with a prompt that loads this skill, searches only the current-month window, uses the state CLI, and force-runs `batch --rollback` until activation. Completion delivery is silent on no-op; failure delivery goes to the current user.

- [ ] **Step 4: Configure Keychain passwords via local masked entry**

Use `security add-generic-password -U -a "$USER" -s <service> -w` from an interactive local terminal for each bank actually present. Do not accept passwords in chat or command arguments.

- [ ] **Step 5: Force-run rollback validation**

Verify candidate discovery, attachment identity, extraction, parsing, account mapping, batch rollback, state safety, and generated notification summary. Confirm no production statement or notification row changed.

- [ ] **Step 6: Enable only after proof**

Switch the prompt from rollback to commit and enable the automation only if the rollback proof and a test notification succeed. Otherwise leave it disabled and report the exact blocker.

### Task 6: Final verification and handoff

**Files:** All changed files in both worktrees.

- [ ] **Step 1: Run fresh full checks**

```bash
python3 .claude/skills/credit-card-statement-import/scripts/statement.py self-test
python3 -m unittest discover -s .claude/skills/credit-card-statement-import/tests -v
pnpm --filter @zenbill/shared typecheck
go test ./internal/domain/... ./internal/usecase/... -v
```

- [ ] **Step 2: Inspect diffs and secret leakage**

Run `git diff --check`, review both repository diffs, and search changed files for credential-like values and forbidden `-upw` usage.

- [ ] **Step 3: Verify automation state**

Read the automation record and latest force-run. Report whether it is disabled (credentials/proof pending) or enabled (proof passed), next run time, and recovery steps.

- [ ] **Step 4: Use finishing-a-development-branch**

Present merge/PR/keep-worktree options only after all verification evidence is fresh.
