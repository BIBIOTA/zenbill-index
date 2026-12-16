# CTBC Statement OCR Fallback Design

## Problem

The December 2026 CTBC credit-card statement matches the confirmed sender,
subject, and filename rules and decrypts successfully. Its PDF text layer does
not preserve the Chinese field labels, so unattended extraction cannot prove
the meaning of values such as amount due and statement date. The existing
fail-closed behavior correctly records `FIELD_AMBIGUITY` and writes nothing to
ZenBill.

## Scope

Add a CTBC-only OCR fallback for statement field extraction. Keep the existing
sender, subject, filename, password, account-mapping, cycle, atomic-write, and
notification rules unchanged. Do not add general OCR for other issuers or relax
any ambiguity check.

## Data Flow

1. Decrypt the statement using the existing in-memory password derivation and
   stdin-only decryptor.
2. Attempt the current text extraction first.
3. If the CTBC text layer lacks the required labeled fields, rasterize only the
   pages needed for the statement summary and card identity.
4. Run local OCR on those images. Temporary images, decrypted PDFs, and OCR text
   remain in the run-scoped temporary directory and are deleted at exit.
5. Parse OCR output into candidates that retain page and snippet evidence.
6. Continue through the existing strict normalizers, unique account mapping,
   cycle validation, atomic batch write, state transition, and idempotent
   notification flow.

## Safety Rules

- OCR is enabled only for bank ID `ctbc` and only after exact mail-header and
  attachment-name matching has already succeeded.
- The current text path remains primary; OCR is a fallback, not a replacement.
- `amount_due`, `statement_date`, currency, and card identity each require one
  unambiguous candidate with evidence. Multiple or missing candidates stop with
  a specific safe error and zero database writes.
- OCR output, decrypted documents, passwords, full identity numbers, and full
  card numbers are never persisted in repository files, state, prompts, or logs.
- Existing `source=manual`, subtotal, and cycle-gap protections remain intact.

## Components

- A focused CTBC extraction module owns summary-page selection, local OCR, and
  labeled-field candidate parsing.
- `unattended.py` selects the CTBC fallback only when the normal text-layer
  quality gate fails.
- Tests use synthetic statement images/text fixtures with no real personal or
  financial data.

## Testing

Use test-driven development:

1. A failing test proves a CTBC statement with a broken text layer selects OCR.
2. Tests prove a valid synthetic OCR result yields exactly one amount, date,
   currency, and card identity with evidence.
3. Negative tests cover duplicate amounts, missing dates, unknown card identity,
   OCR failure, and non-CTBC statements; each must fail closed.
4. Existing unattended and statement test suites must remain green.
5. Run the real CTBC statement through rollback mode first. Only a fully
   validated rollback result may be repeated as a formal atomic import.

## Completion Criteria

- No sensitive data is added to Git or durable logs.
- The new tests and the full related suites pass.
- The real CTBC statement passes rollback validation without ambiguity.
- The formal import either commits once and records the imported state, or stops
  with a specific safe error and leaves ZenBill unchanged.
