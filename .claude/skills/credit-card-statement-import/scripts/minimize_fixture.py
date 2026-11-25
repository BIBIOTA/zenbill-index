#!/usr/bin/env python3
"""Reduce local statement text to observed labels and fixed synthetic values."""

import argparse
import json
import sys
from pathlib import Path

import sanitize_fixture


SANITIZER_VERSION = "2"

BANK_TITLES = {
    "mega": ("兆豐國際商業銀行", "兆豐銀行"),
    "taishin": ("台新銀行", "台新國際商業銀行"),
    "cathay": ("國泰世華銀行", "國泰世華商業銀行"),
    "fubon": ("台北富邦銀行", "台北富邦商業銀行"),
    "dbs": ("星展銀行", "DBS"),
    "sinopac": ("永豐銀行", "永豐商業銀行"),
    "esun": ("玉山銀行", "玉山商業銀行"),
    "ubot": ("聯邦銀行", "聯邦商業銀行"),
    "hncb": ("華南銀行", "華南商業銀行"),
}

FIELD_LABELS = (
    ("信用卡電子帳單", None),
    ("信用卡帳單", None),
    ("電子帳單", None),
    ("帳單摘要", None),
    ("帳單資訊", None),
    ("ACCOUNT SUMMARY", None),
    ("STATEMENT SUMMARY", None),
    ("帳單結帳日", "2026/01/15"),
    ("結帳日", "2026/01/15"),
    ("Statement Date", "2026/01/15"),
    ("繳款截止日", "2026/02/05"),
    ("繳款期限", "2026/02/05"),
    ("Payment Due Date", "2026/02/05"),
    ("本期應繳總額", "TWD 1,234.00"),
    ("本期應繳金額", "TWD 1,234.00"),
    ("本期帳單金額", "TWD 1,234.00"),
    ("全部應繳金額", "TWD 1,234.00"),
    ("應繳總金額", "TWD 1,234.00"),
    ("應繳金額", "TWD 1,234.00"),
    ("Total Amount Due", "TWD 1,234.00"),
    ("New Balance", "TWD 1,234.00"),
    ("最低應繳金額", "TWD 123.00"),
    ("最低應繳", "TWD 123.00"),
    ("Minimum Payment Due", "TWD 123.00"),
    ("信用卡號", "****1234"),
    ("卡號", "****1234"),
    ("Card Number", "****1234"),
    ("上期應繳金額", "TWD 900.00"),
    ("上期帳單金額", "TWD 900.00"),
    ("Previous Balance", "TWD 900.00"),
    ("本期付款", "TWD -900.00"),
    ("已繳款金額", "TWD -900.00"),
    ("Payments", "TWD -900.00"),
    ("本期新增款項", "TWD 1,234.00"),
    ("本期新增消費", "TWD 1,234.00"),
    ("New Charges", "TWD 1,234.00"),
    ("循環信用利息", "TWD 0.00"),
    ("幣別", "TWD"),
    ("新臺幣", "TWD"),
    ("新台幣", "TWD"),
    ("外幣", "JPY 5,000"),
    ("Currency", "TWD"),
)


def _find_occurrences(text, bank_id):
    pages = text.split("\f")
    labels = tuple((title, None) for title in BANK_TITLES[bank_id]) + FIELD_LABELS
    found = []
    seen = set()
    offset = 0
    for page_number, page in enumerate(pages, start=1):
        folded = page.casefold()
        candidates = []
        for label, synthetic_value in labels:
            needle = label.casefold()
            position = folded.find(needle)
            while position >= 0:
                candidates.append(
                    (position, -len(label), position + len(label), label, synthetic_value)
                )
                position = folded.find(needle, position + 1)
        selected_spans = []
        for position, _negative_length, end, label, synthetic_value in sorted(
            candidates
        ):
            key = label.casefold()
            if key in seen or any(
                position < selected_end and end > selected_start
                for selected_start, selected_end in selected_spans
            ):
                continue
            seen.add(key)
            selected_spans.append((position, end))
            found.append((offset + position, page_number, label, synthetic_value))
        offset += len(page) + 1
    return tuple(sorted(found))


def minimize(text, bank_id):
    if bank_id not in BANK_TITLES:
        raise ValueError("unsupported bank")
    occurrences = _find_occurrences(text, bank_id)
    lines = ["[SYNTHETIC_VALUES]", f"[BANK_ID: {bank_id}]"]
    current_page = None
    for _position, page_number, label, synthetic_value in occurrences:
        if page_number != current_page:
            lines.append(f"--- PAGE {page_number} ---")
            current_page = page_number
        if synthetic_value is None:
            lines.append(label)
        else:
            lines.append(f"{label}: {synthetic_value}")
    return "\n".join(lines) + "\n"


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--bank", required=True, choices=sorted(BANK_TITLES))
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args(argv)
    source = Path(args.input).read_text(encoding="utf-8")
    minimized = minimize(source, args.bank)
    output = Path(args.output)
    if output.exists():
        raise SystemExit("output exists")
    sanitize_fixture._write_atomic(output, minimized)
    label_count = sum(
        1
        for line in minimized.splitlines()
        if line and not line.startswith("[") and not line.startswith("---")
    )
    sys.stdout.write(
        json.dumps(
            {
                "bank_id": args.bank,
                "label_count": label_count,
                "ok": True,
                "sanitizer_version": SANITIZER_VERSION,
            },
            sort_keys=True,
        )
        + "\n"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
