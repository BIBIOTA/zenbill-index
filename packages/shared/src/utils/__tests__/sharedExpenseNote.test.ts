import { describe, expect, it } from 'vitest'
import {
  CLIENT_IMAGE_MAX_EDGE,
  SHARED_EXPENSE_IMAGES_MAX,
  SHARED_EXPENSE_NOTE_MAX,
  SHARED_EXPENSE_NOTE_WARN,
  noteCount,
  noteFirstLine,
} from '../sharedExpenseNote'

describe('shared expense note constants', () => {
  it('match the spec', () => {
    expect(SHARED_EXPENSE_NOTE_MAX).toBe(1000)
    expect(SHARED_EXPENSE_NOTE_WARN).toBe(900)
    expect(SHARED_EXPENSE_IMAGES_MAX).toBe(5)
    expect(CLIENT_IMAGE_MAX_EDGE).toBe(1600)
  })
})

describe('noteFirstLine', () => {
  it.each([
    ['empty', '', ''],
    ['whitespace only', '  \n\t\n ', ''],
    ['single line', '含 10% 服務費', '含 10% 服務費'],
    ['trims the line', '  含服務費  ', '含服務費'],
    ['takes the first line', '含服務費\n小籠包另算', '含服務費'],
    ['skips leading blank lines', '\n\n   \n  小籠包另算 \n第三行', '小籠包另算'],
    ['handles CRLF', '\r\n第一行\r\n第二行', '第一行'],
  ])('%s', (_name, input, expected) => {
    expect(noteFirstLine(input)).toBe(expected)
  })
})

describe('noteCount', () => {
  it.each([
    ['empty', '', 0],
    ['ascii', 'abc', 3],
    ['CJK', '服務費', 3],
    ['newline counts as one', 'a\nb', 3],
    ['emoji outside the BMP counts as one code point', '🍜', 1],
    ['mixed', '拉麵🍜x2', 5],
  ])('%s', (_name, input, expected) => {
    expect(noteCount(input)).toBe(expected)
  })

  it('differs from UTF-16 length for astral characters', () => {
    expect('🍜🍣'.length).toBe(4)
    expect(noteCount('🍜🍣')).toBe(2)
  })
})
