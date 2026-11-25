"""Bank-independent line, evidence, and candidate helpers."""

import re
from typing import Any, Iterable, Tuple

from .base import Evidence, ParserError


_LONG_DIGIT_RUN = re.compile(r"\d{5,}")
_GROUPED_LONG_IDENTIFIER = re.compile(r"(?<!\d)(?:\d{4}[ -]){2,}\d{4}(?!\d)")


def split_pages(text: str) -> Tuple[Tuple[str, ...], ...]:
    """Split extracted PDF text into pages and their lines."""

    return tuple(tuple(page.splitlines()) for page in text.split("\f"))


def index_lines(text: str) -> Tuple[Tuple[int, int, str], ...]:
    """Return ``(page, line, text)`` tuples with one-based positions."""

    return tuple(
        (page_number, line_number, line)
        for page_number, lines in enumerate(split_pages(text), start=1)
        for line_number, line in enumerate(lines, start=1)
    )


def _mask_digit_run(match: re.Match) -> str:
    digits = match.group(0)
    return ("*" * (len(digits) - 4)) + digits[-4:]


def _mask_grouped_identifier(match: re.Match) -> str:
    digits = re.sub(r"\D", "", match.group(0))
    return ("*" * (len(digits) - 4)) + digits[-4:]


def make_evidence(
    page: int,
    line_start: int,
    line_end: int,
    label: str,
    snippet: str,
    *,
    source: str = "text",
    confidence: float = None,
) -> Evidence:
    """Create bounded evidence without retaining long identifying numbers."""

    masked = _GROUPED_LONG_IDENTIFIER.sub(_mask_grouped_identifier, snippet)
    masked = _LONG_DIGIT_RUN.sub(_mask_digit_run, masked)
    return Evidence(
        page=page,
        line_start=line_start,
        line_end=line_end,
        label=label,
        snippet=masked[:120],
        source=source,
        confidence=confidence,
    )


def require_unique(field: str, values: Iterable[Any]) -> Any:
    """Return the sole distinct non-None value or raise a stable error."""

    unique = tuple(dict.fromkeys(value for value in values if value is not None))
    if len(unique) != 1:
        suffix = "MISSING" if not unique else "AMBIGUOUS"
        raise ParserError(
            f"{field.upper()}_{suffix}",
            f"{field} must have exactly one evidenced value",
        )
    return unique[0]
