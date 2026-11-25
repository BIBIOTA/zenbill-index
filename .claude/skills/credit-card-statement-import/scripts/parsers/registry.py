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

def get_parser(bank_id):
    if bank_id not in BANK_PARSERS:
        raise RegistryError("BANK_NOT_SUPPORTED", "unsupported bank parser")
    parser = BANK_PARSERS[bank_id]
    if parser is None:
        raise RegistryError("PARSER_DISABLED", "bank parser is not implemented")
    return parser
