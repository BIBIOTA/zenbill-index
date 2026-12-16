import importlib.util
import unittest
from decimal import Decimal
from pathlib import Path


SKILL_DIR = Path(__file__).resolve().parents[1]
SCRIPT = SKILL_DIR / "scripts" / "taishin_subtotals.py"
SPEC = importlib.util.spec_from_file_location("taishin_subtotals", SCRIPT)
taishin = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(taishin)


class TaishinSubtotalTest(unittest.TestCase):
    def test_sums_2026_12_card_sections_to_declared_total(self):
        text = """
 消費日 入帳起息日 消費明細                                  新臺幣金額 外幣折算日       消費地   幣別    外幣金額
115/11/27 115/11/27 台新銀行帳戶自動轉帳扣繳台新信用             -1,500
                    Richart卡(原@GoGoicash御璽) (卡號末四碼:0101)
115/11/12 115/11/16 全家－ＴＳ＊台新ＰＡＹTAIPEI                    45        TW
115/11/26 115/11/30 全家－ＴＳ＊台新ＰＡＹTAIPEI                    60        TW
115/11/30 115/12/02 全家－ＴＳ＊台新ＰＡＹTAIPEI                    55        TW
                    Richart卡(原FlyGo鈦金商務) (卡號末四碼:0102)
115/11/12 115/11/17 EXAMPLE RENTAL CO TOKYO            1,000 1111    JP   JPY   5,000.00
115/11/12 115/11/17 國外交易服務費－1000.00                      15
115/11/20 115/11/23 台新電子支付TAIPEI                        200        TW
115/11/20 115/11/23 台新電子支付TAIPEI                        150        TW
115/11/21 115/11/23 台新電子支付TAIPEI                        100        TW
115/11/23 115/11/24 台新電子支付TAIPEI                         80        TW
115/11/27 115/12/01 GAME STORE*ONLINE ISTANBUL         1,200 1126   TR    TRY   1,800.00
115/11/27 115/12/01 國外交易服務費－1200.00                      18
115/11/29 115/11/30 某商行TAIPEI                               500        TW
115/12/01 115/12/03 餐廳－某分店TAIPEI                          700        TW
"""

        result = taishin.parse_card_subtotals(text, Decimal("4123"))

        self.assertEqual(
            result["parts"],
            [
                {"card_last4": "0101", "amount_due": "160"},
                {"card_last4": "0102", "amount_due": "3963"},
            ],
        )
        self.assertEqual(result["sum_of_parts"], "4123")
        self.assertTrue(result["matches"])

    def test_rejects_a_single_card_as_not_an_integrated_statement(self):
        text = """
                    Richart卡(原@GoGoicash御璽) (卡號末四碼:0101)
115/11/12 115/11/16 全家－ＴＳ＊台新ＰＡＹTAIPEI                    32        TW
"""

        with self.assertRaises(taishin.TaishinSubtotalError) as raised:
            taishin.parse_card_subtotals(text, Decimal("32"))

        self.assertEqual(raised.exception.code, "FIELD_AMBIGUOUS")

    def test_rejects_duplicate_card_sections(self):
        text = """
                    Richart卡 (卡號末四碼:0101)
115/11/12 115/11/16 全家                                      32        TW
                    Richart卡 (卡號末四碼:0101)
115/11/26 115/11/30 全家                                      59        TW
"""

        with self.assertRaises(taishin.TaishinSubtotalError) as raised:
            taishin.parse_card_subtotals(text, Decimal("91"))

        self.assertEqual(raised.exception.code, "FIELD_AMBIGUOUS")

    def test_rejects_unparseable_dated_row(self):
        text = """
                    Richart卡 (卡號末四碼:0101)
115/11/12 115/11/16 金額欄缺失
                    Richart卡 (卡號末四碼:0102)
115/11/12 115/11/17 商店                                      10        TW
"""

        with self.assertRaises(taishin.TaishinSubtotalError) as raised:
            taishin.parse_card_subtotals(text, Decimal("10"))

        self.assertEqual(raised.exception.code, "FIELD_AMBIGUOUS")

    def test_rejects_subtotals_that_do_not_match_declared_total(self):
        text = """
                    Richart卡 (卡號末四碼:0101)
115/11/12 115/11/16 全家                                      32        TW
                    Richart卡 (卡號末四碼:0102)
115/11/12 115/11/17 商店                                      10        TW
"""

        with self.assertRaises(taishin.TaishinSubtotalError) as raised:
            taishin.parse_card_subtotals(text, Decimal("43"))

        self.assertEqual(raised.exception.code, "COMBINED_SUBTOTAL_MISMATCH")

    def test_sums_2026_11_layout(self):
        text = """
                    Richart卡(原@GoGoicash御璽) (卡號末四碼:0101)
115/10/12 115/10/14 全家－ＴＳ＊台新ＰＡＹTAIPEI                    40        TW
115/10/12 115/10/14 全家－ＴＳ＊台新ＰＡＹTAIPEI                    35        TW
115/10/13 115/10/15 全家－ＴＳ＊台新ＰＡＹTAIPEI                    50        TW
115/10/14 115/10/16 全家－ＴＳ＊台新ＰＡＹTAIPEI                   100        TW
115/10/14 115/10/16 全家－ＴＳ＊台新ＰＡＹTAIPEI                    60        TW
115/10/27 115/10/29 全家－ＴＳ＊台新ＰＡＹTAIPEI                    55        TW
115/10/28 115/10/30 全家－ＴＳ＊台新ＰＡＹTAIPEI                    45        TW
115/11/02 115/11/04 全家－ＴＳ＊台新ＰＡＹTAIPEI                    50        TW
115/11/04 115/11/06 全家－ＴＳ＊台新ＰＡＹTAIPEI                    60        TW
115/11/09 115/11/11 全家－ＴＳ＊台新ＰＡＹTAIPEI                   120        TW
                    Richart卡(原FlyGo鈦金商務) (卡號末四碼:0102)
115/10/20 115/10/22 ONLINE SHOP*EXAMPLE ISTANBUL      1,000 1019   TR    TRY   1,500.00
115/10/20 115/10/22 國外交易服務費－1000.00                      15
"""

        result = taishin.parse_card_subtotals(text, Decimal("1630"))

        self.assertEqual(
            result["parts"],
            [
                {"card_last4": "0101", "amount_due": "615"},
                {"card_last4": "0102", "amount_due": "1015"},
            ],
        )


if __name__ == "__main__":
    unittest.main()
