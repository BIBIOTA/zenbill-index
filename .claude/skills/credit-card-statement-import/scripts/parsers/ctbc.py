"""CTBC parser quarantine until a real statement layout is verified."""

from .base import ParserError

WRITE_CAPABLE = False


def parse(text):
    """Reject synthetic and unknown CTBC layouts without inferring fields."""

    raise ParserError("UNKNOWN_LAYOUT", "no verified CTBC statement layout")
