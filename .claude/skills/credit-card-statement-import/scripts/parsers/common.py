"""Bank-independent line, evidence, and candidate helpers."""

import re
from typing import Any, Iterable, Tuple

from .base import Evidence, ParserError


_LONG_DIGIT_RUN = re.compile(r"\d{5,}")
GROUPED_IDENTIFIER_CANDIDATE = re.compile(
    r"(?<!\d)(?:"
    r"\d{1,8}(?:(?:[^\S\r\n])+\d{1,8})+"
    r"|\d{1,8}(?:[-‐‑‒–—−./]+\d{1,8})+"
    r")(?!\d)"
)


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


def is_grouped_identifier(value: str) -> bool:
    return (
        GROUPED_IDENTIFIER_CANDIDATE.fullmatch(value) is not None
        and sum(character.isdigit() for character in value) >= 12
    )


def _mask_grouped_identifier(match: re.Match) -> str:
    if not is_grouped_identifier(match.group(0)):
        return match.group(0)
    digits = "".join(
        character for character in match.group(0) if character.isdigit()
    )
    return ("*" * (len(digits) - 4)) + digits[-4:]


def mask_grouped_identifiers(text: str) -> str:
    """Mask identifier-like grouped digits without conflating adjacent values."""

    return GROUPED_IDENTIFIER_CANDIDATE.sub(_mask_grouped_identifier, text)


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

    masked = mask_grouped_identifiers(snippet)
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
