"""Explicit bank parser registry without fallback parser selection."""

from .base import ParserError
from . import ctbc


BANK_PARSERS = {
    bank_id: None
    for bank_id in (
        "ctbc",
        "mega",
        "taishin",
        "cathay",
        "fubon",
        "dbs",
        "sinopac",
        "esun",
        "ubot",
        "hncb",
    )
}
BANK_PARSERS["ctbc"] = ctbc


class RegistryError(ParserError):
    """A parser registry failure with a stable, machine-readable code."""


class DenyOnlyParser:
    """Executable quarantine contract for a known, unimplemented bank."""

    WRITE_CAPABLE = False

    def __init__(self, bank_id):
        self.BANK_ID = bank_id

    def parse(self, _text):
        raise ParserError(
            "UNKNOWN_LAYOUT",
            f"no implemented {self.BANK_ID} statement layout",
        )


for _bank_id, _parser in tuple(BANK_PARSERS.items()):
    if _parser is None:
        BANK_PARSERS[_bank_id] = DenyOnlyParser(_bank_id)


def is_write_capable(parser):
    """Fail closed unless a concrete parser explicitly opts into writes."""

    return getattr(parser, "WRITE_CAPABLE", False) is True


def get_parser(bank_id):
    if bank_id not in BANK_PARSERS:
        raise RegistryError("BANK_NOT_SUPPORTED", "unsupported bank parser")
    return BANK_PARSERS[bank_id]
