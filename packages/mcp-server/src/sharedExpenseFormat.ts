/**
 * Plain-text rendering of shared expenses for tool output.
 *
 * Kept free of the MCP SDK so it can be tested on its own.
 */

import { dayOf, type SharedExpense } from './client.js'

/** Longest 共同備註 excerpt shown in a list line, in Unicode code points. */
export const NOTE_PREVIEW_MAX = 80

/**
 * First non-blank line of a 共同備註, trimmed; '' when there is none.
 *
 * Mirrors `noteFirstLine` in `@zenbill/shared` (utils/sharedExpenseNote.ts),
 * which a Node ESM build cannot import (see the note on wire shapes in
 * client.ts). Keep the two in step.
 */
export function noteFirstLine(note: string): string {
  for (const line of note.split(/\r\n|\n|\r/)) {
    const trimmed = line.trim()
    if (trimmed) return trimmed
  }
  return ''
}

/** First line of the note, cut to NOTE_PREVIEW_MAX code points with '…' when longer. */
export function notePreview(note: string | undefined): string {
  const first = noteFirstLine(note ?? '')
  const chars = [...first]
  return chars.length > NOTE_PREVIEW_MAX ? `${chars.slice(0, NOTE_PREVIEW_MAX).join('')}…` : first
}

/** One line of list_shared_expenses output. */
export function formatSharedExpenseLine(e: SharedExpense): string {
  const settled = e.settled_at ? ' [settled]' : ''
  const byAgent = e.created_by_actor === 'agent' ? ' [recorded by agent]' : ''
  const images = e.image_count && e.image_count > 0 ? `  images ${e.image_count}` : ''
  const preview = notePreview(e.note)
  const note = preview ? `  note: ${preview}` : ''
  return (
    `${e.id}  ${dayOf(e.date)}  ${e.description} (${e.category})  ` +
    `${e.total_amount} paid by ${e.payer_name}  ` +
    `split ${e.owner_amount}/${e.partner_amount}${settled}${byAgent}${images}${note}`
  )
}
