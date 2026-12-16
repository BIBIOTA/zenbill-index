# Taishin Integrated Subtotal Fallback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Taishin consolidated-statement card subtotals deterministic instead of relying on an agent's ad-hoc arithmetic.

**Architecture:** A focused parser reads only Taishin card-section headers and TWD amount columns from already-extracted layout text. `unattended.py` exposes it as a CLI; the skill and saved automation require the helper before batch creation.

**Tech Stack:** Python standard library, `unittest`, existing OpenClaw automation.

---

### Task 1: Parse and validate Taishin card sections

**Files:**
- Create: `.claude/skills/credit-card-statement-import/scripts/taishin_subtotals.py`
- Create: `.claude/skills/credit-card-statement-import/tests/test_taishin_subtotals.py`

- [ ] Write failing tests for the 2026-12 and 2026-11 layouts, then run them and confirm failure because the module is missing.
- [ ] Implement card-section and TWD-amount parsing with fixed error codes.
- [ ] Add failing tests for duplicate card sections, unparseable dated rows, and total mismatch; implement the minimal checks.
- [ ] Run the focused test file and confirm all tests pass.

### Task 2: Expose the helper and pin account mapping

**Files:**
- Modify: `.claude/skills/credit-card-statement-import/scripts/unattended.py`
- Modify: `.claude/skills/credit-card-statement-import/tests/test_unattended.py`
- Modify: `.claude/skills/credit-card-statement-import/banks.json`

- [ ] Write failing CLI and Taishin last-four mapping tests.
- [ ] Add `taishin-subtotals --input --total` and configure `0101`/`0102`.
- [ ] Run focused unattended tests and confirm they pass.

### Task 3: Update the scheduled workflow and verify

**Files:**
- Modify: `.claude/skills/credit-card-statement-import/SKILL.md`
- Modify: OpenClaw automation `684a090c-261a-486c-b338-5935bff5bf6c`

- [ ] Add a contract test requiring the helper in the unattended workflow.
- [ ] Update the skill text and saved automation payload.
- [ ] Run the full Python test suite and a real-text helper replay with no retained PDF or statement text.
- [ ] Commit with the required co-author trailer.

