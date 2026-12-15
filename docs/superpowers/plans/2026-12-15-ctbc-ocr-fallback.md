# CTBC Statement OCR Fallback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a fail-closed, local Vision OCR fallback that makes CTBC statement field labels readable without weakening the existing unattended import safeguards.

**Architecture:** Keep `pdftotext -layout` as the primary path. When a confirmed CTBC statement lacks the required Chinese summary labels, rasterize the first two decrypted pages into the run-scoped temporary directory and invoke a fixed Swift/Vision helper compiled into that same directory; append its recognized text to the normal extraction output so the existing agent workflow can retain page/snippet evidence and apply all current ambiguity gates.

**Tech Stack:** Python 3 standard library, macOS Vision/ImageIO/CoreGraphics via Swift, Poppler `pdftoppm`, existing `unittest` suite.

---

## File Structure

- Create `.claude/skills/credit-card-statement-import/scripts/vision_ocr.swift`: local image OCR helper; reads only image paths and emits recognized lines.
- Modify `.claude/skills/credit-card-statement-import/scripts/unattended.py`: CTBC text-quality gate, page rasterization, helper compilation/execution, and safe error codes.
- Modify `.claude/skills/credit-card-statement-import/tests/test_unattended.py`: red/green coverage for selection, command boundaries, failures, and non-CTBC behavior.
- Modify `.claude/skills/credit-card-statement-import/SKILL.md`: document the CTBC-only fallback and temporary-file/security rules.

### Task 1: Lock the fallback boundary with failing tests

**Files:**
- Modify: `.claude/skills/credit-card-statement-import/tests/test_unattended.py`

- [ ] **Step 1: Add a failing quality-gate test**

```python
def test_ctbc_text_layer_requires_summary_labels(self):
    self.assertFalse(unattended.ctbc_text_layer_usable("115 12 5,280"))
    self.assertTrue(
        unattended.ctbc_text_layer_usable(
            "本期應繳總額 5,280\n結帳日 115/12/07\n卡號末四碼 0202"
        )
    )
```

- [ ] **Step 2: Add failing selection tests**

```python
def test_ctbc_broken_text_layer_uses_ocr(self):
    with mock.patch.object(unattended, "_decrypt_pdf") as decrypt, \
            mock.patch.object(unattended, "_extract_text_layer", return_value="broken"), \
            mock.patch.object(unattended, "extract_ctbc_ocr", return_value="本期應繳總額") as ocr:
        decrypt.return_value.__enter__.return_value = Path("decrypted.pdf")
        result = unattended.extract_pdf_text(Path("statement.pdf"), "secret", bank_id="ctbc")
    self.assertIn("本期應繳總額", result)
    ocr.assert_called_once()

def test_non_ctbc_never_uses_ctbc_ocr(self):
    with mock.patch.object(unattended, "_decrypt_pdf") as decrypt, \
            mock.patch.object(unattended, "_extract_text_layer", return_value="broken"), \
            mock.patch.object(unattended, "extract_ctbc_ocr") as ocr:
        decrypt.return_value.__enter__.return_value = Path("decrypted.pdf")
        unattended.extract_pdf_text(Path("statement.pdf"), "secret", bank_id="taishin")
    ocr.assert_not_called()
```

- [ ] **Step 3: Run the focused tests and verify RED**

Run: `python3 -m unittest .claude/skills/credit-card-statement-import/tests/test_unattended.py -v`

Expected: FAIL because `ctbc_text_layer_usable` and `extract_ctbc_ocr` do not exist and the extraction API does not select OCR.

- [ ] **Step 4: Commit the failing tests**

```bash
git add .claude/skills/credit-card-statement-import/tests/test_unattended.py
git commit -m "test: define CTBC OCR fallback boundary" \
  -m "Co-authored-by: BIBIOTA <50495950+BIBIOTA@users.noreply.github.com>"
```

### Task 2: Implement the local Vision OCR helper

**Files:**
- Create: `.claude/skills/credit-card-statement-import/scripts/vision_ocr.swift`
- Modify: `.claude/skills/credit-card-statement-import/scripts/unattended.py`
- Modify: `.claude/skills/credit-card-statement-import/tests/test_unattended.py`

- [ ] **Step 1: Add failing subprocess-boundary tests**

Test that `extract_ctbc_ocr`:

```python
@mock.patch("subprocess.run")
@mock.patch("shutil.which")
def test_ctbc_ocr_rasterizes_two_pages_and_runs_fixed_helper(self, which, run):
    which.side_effect = lambda name: f"/usr/bin/{name}"
    run.side_effect = [
        mock.Mock(returncode=0, stdout="", stderr=""),
        mock.Mock(returncode=0, stdout="", stderr=""),
        mock.Mock(returncode=0, stdout="本期應繳總額 5,280", stderr=""),
    ]
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        (root / "ctbc-1.png").touch()
        (root / "ctbc-2.png").touch()
        text = unattended.extract_ctbc_ocr(Path("decrypted.pdf"), root)
    self.assertIn("本期應繳總額", text)
    self.assertIn("-f", run.call_args_list[0].args[0])
    self.assertIn("2", run.call_args_list[0].args[0])
    self.assertNotIn("password", repr(run.call_args_list))
```

Also add cases mapping rasterizer, compiler, and OCR failures to `CTBC_OCR_FAILED` without exposing stderr.

- [ ] **Step 2: Run the new tests and verify RED**

Run: `python3 -m unittest .claude/skills/credit-card-statement-import/tests/test_unattended.py -v`

Expected: FAIL because the helper and orchestration do not exist.

- [ ] **Step 3: Add the fixed Swift helper**

Implement `vision_ocr.swift` with `VNRecognizeTextRequest`, `.accurate` recognition, `usesLanguageCorrection = true`, and recognition languages `zh-Hant` and `en-US`. Load each supplied PNG with ImageIO, perform OCR, sort observations top-to-bottom, and print only recognized text. Return nonzero for unreadable images or Vision failures; never log image bytes or metadata.

- [ ] **Step 4: Add minimal Python orchestration**

Implement:

```python
CTBC_REQUIRED_TEXT_MARKERS = ("本期應繳", "結帳日")

def ctbc_text_layer_usable(text):
    return all(marker in text for marker in CTBC_REQUIRED_TEXT_MARKERS)

def extract_ctbc_ocr(decrypted_pdf, directory):
    # Require pdftoppm and swiftc; rasterize pages 1-2 at 300 DPI.
    # Compile the fixed repository helper into directory.
    # Run the helper only on generated PNG paths.
    # Raise UnattendedError("CTBC_OCR_FAILED", ...) on any failure or empty output.
```

Refactor decryption into `_decrypt_pdf(pdf_path, password)`, a private context manager that keeps `decrypted.pdf` alive only inside the existing `TemporaryDirectory`, and split `pdftotext` into `_extract_text_layer(decrypted)`. Change `extract_pdf_text` to accept `bank_id=None`; after `pdftotext`, invoke OCR only when `bank_id == "ctbc"` and the quality gate fails. Return normal text plus a page-delimited OCR section. Keep the password only on qpdf/PDFKit stdin and clear it before rasterization. `extract_bank_pdf_text` passes its verified bank ID into this API.

- [ ] **Step 5: Run the focused suite and verify GREEN**

Run: `python3 -m unittest .claude/skills/credit-card-statement-import/tests/test_unattended.py -v`

Expected: all tests PASS.

- [ ] **Step 6: Commit the helper and orchestration**

```bash
git add .claude/skills/credit-card-statement-import/scripts/vision_ocr.swift \
  .claude/skills/credit-card-statement-import/scripts/unattended.py \
  .claude/skills/credit-card-statement-import/tests/test_unattended.py
git commit -m "feat: add CTBC Vision OCR fallback" \
  -m "Co-authored-by: BIBIOTA <50495950+BIBIOTA@users.noreply.github.com>"
```

### Task 3: Document and regression-test safety invariants

**Files:**
- Modify: `.claude/skills/credit-card-statement-import/SKILL.md`
- Modify: `.claude/skills/credit-card-statement-import/tests/test_unattended.py`

- [ ] **Step 1: Add a failing skill-contract assertion**

Add required markers for `CTBC_OCR_FAILED`, CTBC-only fallback, first two pages, run-scoped temporary files, and normal text extraction remaining primary.

- [ ] **Step 2: Run the contract test and verify RED**

Run: `python3 -m unittest .claude/skills/credit-card-statement-import/tests/test_unattended.py -v`

Expected: FAIL because the skill documentation lacks the new contract.

- [ ] **Step 3: Update the workflow documentation**

Document that only confirmed CTBC card statements may use local Vision OCR, only after the normal text layer fails its marker gate; images, decrypted PDFs, and OCR output stay in the run-scoped directory; `CTBC_OCR_FAILED` stops with zero writes.

- [ ] **Step 4: Run all credit-card statement tests**

Run: `python3 -m unittest discover -s .claude/skills/credit-card-statement-import/tests -p 'test_*.py' -v`

Expected: all tests PASS with zero failures and errors.

- [ ] **Step 5: Commit documentation**

```bash
git add .claude/skills/credit-card-statement-import/SKILL.md \
  .claude/skills/credit-card-statement-import/tests/test_unattended.py
git commit -m "docs: define CTBC OCR safety contract" \
  -m "Co-authored-by: BIBIOTA <50495950+BIBIOTA@users.noreply.github.com>"
```

### Task 4: Validate and import the real statement

**Files:**
- Runtime-only: `/tmp/zenbill-ctbc-*`
- Runtime state: `/Users/yuki/openclaw/state/zenbill-credit-card-statement-import.json`

- [ ] **Step 1: Re-fetch the exact CTBC attachment into a run-scoped temporary directory**

Use the already verified Gmail message ID and MIME part ID. Do not persist the PDF in the repository.

- [ ] **Step 2: Run credentials, exact header matching, and extraction**

Run `credentials-check`, `match-bank`, and `extract-text --bank ctbc --statement-month 2026-12`. Confirm OCR output contains the required labels and no password or full identity value is logged.

- [ ] **Step 3: Build the batch from unambiguous evidence only**

Extract amount due, statement date, currency, and card last-four evidence; resolve exactly one configured CTBC account; run `cycle`; stop on any missing/duplicate candidate or cycle gap greater than seven days.

- [ ] **Step 4: Run rollback validation**

Run: `python3 .claude/skills/credit-card-statement-import/scripts/statement.py batch --input "$BATCH_JSON" --rollback`

Expected: successful validation with zero committed row changes. Any safe error ends the task without a formal write.

- [ ] **Step 5: Run the formal atomic import**

Only after Step 4 succeeds, run the same batch without `--rollback`, then mark the source `imported` before creating the idempotent ZenBill notification.

- [ ] **Step 6: Verify state and ZenBill**

Read the state record and query the imported statement through `statement.py estimate`. Confirm the stored account, cycle, amount, source, and notification state match the validated batch, without printing sensitive statement contents.

- [ ] **Step 7: Clean up temporary files**

Delete the run-scoped directory and verify no PDF, decrypted PDF, PNG, OCR text, or batch JSON remains.

### Task 5: Final verification

**Files:**
- Verify only

- [ ] **Step 1: Run the complete focused test suite again**

Run: `python3 -m unittest discover -s .claude/skills/credit-card-statement-import/tests -p 'test_*.py' -v`

Expected: all tests PASS.

- [ ] **Step 2: Inspect repository changes and sensitive-file exclusions**

Run: `git status --short && git diff HEAD~3 --check && git status --ignored --short | rg 'statement|\.pdf|\.png' || true`

Expected: no uncommitted source changes, no whitespace errors, and no statement artifacts under the repository.

- [ ] **Step 3: Record the verified result**

Report whether the import committed or stopped safely, including only bank, masked card, statement period, amount, and safe error code.
