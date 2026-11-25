#!/usr/bin/env python3
"""Create a repository-safe text fixture from caller-supplied extracted text."""

import argparse
import errno
import json
import os
import re
import sys
import tempfile
from pathlib import Path

from parsers import common

GROUPED_DIGITS = common.GROUPED_IDENTIFIER_CANDIDATE
LONG_DIGITS = re.compile(
    r"(?<!\d)(?:\d{12,}(?!\d)|\d{5,11}(?!\d|\.\d{1,2}(?!\d)))"
)
RESIDUAL_SENSITIVE_PATTERNS = (
    re.compile(r"(?i)\b[A-Z][12]\d{8}\b"),
    re.compile(r"(?i)\b[\w.+-]+@[\w.-]+\.[A-Z]{2,}\b"),
    re.compile(r"(?:地址|住址)\s*[:：]?\s*\S+"),
    re.compile(
        r"(?:臺北|台北|新北|桃園|臺中|台中|臺南|台南|高雄|基隆|新竹|嘉義|"
        r"彰化|苗栗|南投|雲林|屏東|宜蘭|花蓮|臺東|台東|澎湖|金門|連江)"
        r"[市縣].{0,40}(?:路|街|大道|巷|弄).{0,20}(?:號|樓)"
    ),
    re.compile(
        r"(?i)\b(?:statement recipient|mailing address|billing address|address|"
        r"residence)\s*[:：]\s*[^\r\n]+"
    ),
    re.compile(
        r"(?i)\b\d{1,6}\s+(?:[A-Z][A-Z.'-]*\s+){0,5}"
        r"(?:Street|St|Road|Rd|Avenue|Ave|Boulevard|Blvd|Lane|Ln|Drive|Dr|Way)\b"
    ),
)


class SafeCliError(Exception):
    def __init__(self, code):
        self.code = code
        super().__init__(code)


class SafeArgumentParser(argparse.ArgumentParser):
    def error(self, message):
        raise SafeCliError("INVALID_ARGUMENTS")


def _parse_args(argv):
    parser = SafeArgumentParser(add_help=True)
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--replace", action="append", default=[])
    return parser.parse_args(argv)


def _parse_replacements(values):
    replacements = []
    for value in values:
        if "=" not in value:
            raise SafeCliError("INVALID_REPLACEMENT")
        old, token = value.split("=", 1)
        if not old:
            raise SafeCliError("INVALID_REPLACEMENT")
        replacements.append((old, token))
    return replacements


def _mask_identifier(match):
    digits = "".join(character for character in match.group(0) if character.isdigit())
    if len(digits) <= 4:
        return match.group(0)
    return ("*" * (len(digits) - 4)) + digits[-4:]


def is_grouped_identifier(value):
    return common.is_grouped_identifier(value)


def sanitize(text, replacements):
    for old, token in replacements:
        text = text.replace(old, token)
    text = common.mask_grouped_identifiers(text)
    text = LONG_DIGITS.sub(_mask_identifier, text)
    if any(pattern.search(text) for pattern in RESIDUAL_SENSITIVE_PATTERNS):
        raise SafeCliError("SENSITIVE_DATA_REMAINS")
    return text


def _write_atomic(output_path, text):
    output_path.parent.mkdir(parents=True, exist_ok=True)
    temporary_path = None
    try:
        descriptor, name = tempfile.mkstemp(
            prefix=".sanitize-fixture-", dir=str(output_path.parent)
        )
        temporary_path = Path(name)
        os.fchmod(descriptor, 0o600)
        with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
            handle.write(text)
            handle.flush()
            os.fsync(handle.fileno())
        try:
            os.link(str(temporary_path), str(output_path))
        except FileExistsError as error:
            raise SafeCliError("OUTPUT_EXISTS") from error
        temporary_path.unlink()
        temporary_path = None
    except OSError as error:
        raise SafeCliError("OUTPUT_WRITE_FAILED") from error
    finally:
        if temporary_path is not None:
            try:
                temporary_path.unlink()
            except OSError:
                pass


def run(argv):
    args = _parse_args(argv)
    input_path = Path(args.input)
    output_path = Path(args.output)
    if input_path.is_symlink():
        raise SafeCliError("SYMLINK_INPUT_REFUSED")
    if input_path.suffix.lower() == ".pdf":
        raise SafeCliError("UNSUPPORTED_INPUT")
    if input_path.resolve() == output_path.resolve():
        raise SafeCliError("SOURCE_OVERWRITE_REFUSED")
    if output_path.exists():
        raise SafeCliError("OUTPUT_EXISTS")
    replacements = _parse_replacements(args.replace)
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    try:
        descriptor = os.open(input_path, flags)
    except OSError as error:
        if error.errno == errno.ELOOP:
            raise SafeCliError("SYMLINK_INPUT_REFUSED") from error
        raise SafeCliError("INPUT_READ_FAILED") from error
    try:
        with os.fdopen(descriptor, "rb") as handle:
            prefix = handle.read(1024)
            if b"%PDF-" in prefix:
                raise SafeCliError("UNSUPPORTED_INPUT")
            source_bytes = prefix + handle.read()
        source_text = source_bytes.decode("utf-8")
    except (OSError, UnicodeError) as error:
        raise SafeCliError("INPUT_READ_FAILED") from error
    sanitized = sanitize(source_text, replacements)
    _write_atomic(output_path, sanitized)
    return {"ok": True, "output": args.output}


def main(argv=None):
    try:
        result = run(sys.argv[1:] if argv is None else argv)
        status = 0
    except SafeCliError as error:
        result = {"ok": False, "error_code": error.code}
        status = 1
    except Exception:
        result = {"ok": False, "error_code": "SANITIZE_FAILED"}
        status = 1
    sys.stdout.write(json.dumps(result, ensure_ascii=False, sort_keys=True) + "\n")
    return status


if __name__ == "__main__":
    raise SystemExit(main())
