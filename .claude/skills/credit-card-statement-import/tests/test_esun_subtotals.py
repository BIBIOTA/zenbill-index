import importlib.util
import unittest
from decimal import Decimal
from pathlib import Path


SKILL_DIR = Path(__file__).resolve().parents[1]
SCRIPT = SKILL_DIR / "scripts" / "esun_subtotals.py"
SPEC = importlib.util.spec_from_file_location("esun_subtotals", SCRIPT)
esun = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(esun)

# Layout text shaped like a 玉山 整合帳單: per payment currency, the payment row
# (one date), bank-level 回饋 rows that name their card, then one section per
# card, closed by 本期合計. Card numbers, merchants and amounts are examples.
STATEMENT = """
        繳款幣別               上期未繳餘額               本期新增款項               本期應繳總金額                 本期最低應繳金額
         TWD                         0                  2,803                 2,803                     1,000
         JPY                       0.00            16,586.00               16,586.00              1,994.00

消費日        入帳日 消費明細                       消費地      外幣折算日             幣別         金額 繳款幣別         金額 行動支付

                   上期應繳金額：                                           TWD       3,624

12/07              感謝您辦理本行自動轉帳繳款！                                    TWD      -3,624

                   本期回饋／費用明細：

12/21      12/21   熊本熊卡日本消費2.5%現金回饋                                                    TWD        -84

12/21      12/21   熊本熊卡日本指定通路6%回饋                                                      TWD       -190

                   本期消費明細：

                   卡號：1234-XXXX-XXXX-0001（熊本熊－範例－正卡）

11/25      11/27   範例Ｗａｌｌｅｔ－支付                                                         TWD        888

                   卡號：1234-XXXX-XXXX-0002（Unicard－正卡）

09/16      12/07   範例旅遊                                     退貨                     TWD       -942

11/29      12/03   範例拉麵                                                                   TWD        160

                                                -- 續下頁 --
                                                   2/4
 消費日     入帳日 消費明細                          消費地               外幣折算日    幣別          金額 繳款幣別          金額 行動支付

 12/06   12/10   範例訂房                                                                       TWD       1,684

 12/08   12/11   範例外送           範例分店                                                    TWD         196

 12/13   12/16   範例加油站（Ｄ０００１）                                                         TWD         218

 12/18   12/21   範例超市                                                                      TWD         873

                 本期合計：                                                TWD        2,803

                 本期應繳總金額：                                                                TWD       2,803

                 上期應繳金額：                                              JPY     7,886.00

 12/07           感謝您辦理本行自動轉帳繳款！                                       JPY    -7,886.00

                 本期消費明細：

                 卡號：1234-XXXX-XXXX-0001（熊本熊－範例－正卡）

 11/20   11/26   EXAMPLE APP               JP   SHIBUYA-KU    11/23   JPY       200.00   JPY      200.00

 11/20   11/26   國外交易服務費                                                                 JPY        3.00

 11/22   11/27   EXAMPLE STORE             JP   EXAMPLE-SHI   11/24   JPY   16,240.00    JPY   16,240.00

 11/22   11/27   國外交易服務費                                                                 JPY      143.00

                 本期合計：                                                JPY   16,586.00

                 本期應繳總金額：                                                                JPY   16,586.00
"""

TOTALS = {"TWD": Decimal("2803"), "JPY": Decimal("16586")}


class EsunSubtotalTest(unittest.TestCase):
    def test_splits_each_currency_per_card(self):
        result = esun.parse_card_subtotals(STATEMENT, TOTALS)
        self.assertTrue(result["matches"])
        self.assertEqual(result["parts"], [
            {"currency": "TWD", "card_last4": "0001", "amount_due": "614"},
            {"currency": "TWD", "card_last4": "0002", "amount_due": "2189"},
            {"currency": "JPY", "card_last4": "0001", "amount_due": "16586"},
        ])

    def test_rebate_rows_go_to_the_card_they_name(self):
        result = esun.parse_card_subtotals(STATEMENT, TOTALS)
        twd_0001 = result["parts"][0]
        # 888 spent on the card, minus the two 回饋 rows printed before the card sections.
        self.assertEqual(twd_0001["amount_due"], str(888 - 84 - 190))

    def test_payment_rows_are_left_out(self):
        result = esun.parse_card_subtotals(STATEMENT, TOTALS)
        self.assertEqual(result["currencies"]["TWD"]["sum_of_parts"], "2803")
        self.assertEqual(result["currencies"]["JPY"]["sum_of_parts"], "16586")

    def test_declared_total_mismatch_is_rejected(self):
        with self.assertRaises(esun.EsunSubtotalError) as raised:
            esun.parse_card_subtotals(STATEMENT, {"TWD": Decimal("2804"), "JPY": Decimal("16586")})
        self.assertEqual(raised.exception.code, "COMBINED_SUBTOTAL_MISMATCH")

    def test_printed_period_total_must_match_the_rows(self):
        text = STATEMENT.replace("TWD        2,803\n\n                 本期應繳", "TWD        2,900\n\n                 本期應繳")
        with self.assertRaises(esun.EsunSubtotalError) as raised:
            esun.parse_card_subtotals(text, {"TWD": Decimal("2900"), "JPY": Decimal("16586")})
        self.assertEqual(raised.exception.code, "COMBINED_SUBTOTAL_MISMATCH")

    def test_totals_must_cover_exactly_the_statement_currencies(self):
        with self.assertRaises(esun.EsunSubtotalError) as raised:
            esun.parse_card_subtotals(STATEMENT, {"TWD": Decimal("2803")})
        self.assertEqual(raised.exception.code, "FIELD_AMBIGUOUS")

    def test_bank_level_row_naming_no_card_is_rejected(self):
        text = STATEMENT.replace("熊本熊卡日本指定通路6%回饋", "年費               ")
        with self.assertRaises(esun.EsunSubtotalError) as raised:
            esun.parse_card_subtotals(text, TOTALS)
        self.assertEqual(raised.exception.code, "CARD_MAPPING_AMBIGUOUS")

    def test_bank_level_row_naming_two_cards_is_rejected(self):
        text = STATEMENT.replace("熊本熊卡日本指定通路6%回饋", "熊本熊卡與Unicard回饋")
        with self.assertRaises(esun.EsunSubtotalError) as raised:
            esun.parse_card_subtotals(text, TOTALS)
        self.assertEqual(raised.exception.code, "CARD_MAPPING_AMBIGUOUS")

    def test_unpaid_previous_balance_is_rejected(self):
        text = STATEMENT.replace(
            "TWD                         0                  2,803                 2,803",
            "TWD                       100                  2,803                 2,903",
        )
        with self.assertRaises(esun.EsunSubtotalError) as raised:
            esun.parse_card_subtotals(text, TOTALS)
        self.assertEqual(raised.exception.code, "COMBINED_CARRYOVER")

    def test_single_date_row_inside_a_card_section_is_rejected(self):
        text = STATEMENT.replace(
            " 12/18   12/21   範例超市",
            " 12/18           範例超市",
        )
        with self.assertRaises(esun.EsunSubtotalError) as raised:
            esun.parse_card_subtotals(text, TOTALS)
        self.assertEqual(raised.exception.code, "FIELD_AMBIGUOUS")

    def test_dated_row_without_amount_is_rejected(self):
        text = STATEMENT.replace("範例拉麵                                                                   TWD        160", "範例拉麵")
        with self.assertRaises(esun.EsunSubtotalError) as raised:
            esun.parse_card_subtotals(text, TOTALS)
        self.assertEqual(raised.exception.code, "FIELD_AMBIGUOUS")

    def test_text_without_card_sections_is_rejected(self):
        with self.assertRaises(esun.EsunSubtotalError) as raised:
            esun.parse_card_subtotals("本期應繳總金額\n1,234\n", {"TWD": Decimal("1234")})
        self.assertEqual(raised.exception.code, "FIELD_MISSING")


if __name__ == "__main__":
    unittest.main()
