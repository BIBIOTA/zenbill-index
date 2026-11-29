import { describe, expect, it } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import * as shared from '../../index'
import { sharedExpenseKeys } from '../useSharedLedgers'

function captureClient() {
  const calls: Array<{ method: string; path: string; body: unknown }> = []
  const record = (method: string) => async (path: string, body?: unknown) => {
    calls.push({ method, path, body })
    return { code: 200, message: 'success', data: { upload_id: 'up-1', url: 'u', thumb_url: 't', width: 1, height: 1 } }
  }
  shared.setApiClient({ post: record('POST'), patch: record('PATCH') } as unknown as shared.ApiClient)
  return calls
}

describe('uploadSharedImage', () => {
  it('POSTs multipart to /shared-ledgers/:id/images with a Web Blob under "file" and unwraps data', async () => {
    const calls = captureClient()
    const blob = new Blob(['x'], { type: 'image/jpeg' })
    await expect(shared.uploadSharedImage('L1', blob)).resolves.toMatchObject({ upload_id: 'up-1' })
    expect(calls).toHaveLength(1)
    expect(calls[0].method).toBe('POST')
    expect(calls[0].path).toBe('/shared-ledgers/L1/images')
    const form = calls[0].body as FormData
    expect(form).toBeInstanceOf(FormData)
    const file = form.get('file') as File
    expect(file).toBeInstanceOf(Blob)
    expect(file.name).toBe('image.jpg')
  })

  it('keeps a File\'s own name', async () => {
    const calls = captureClient()
    await shared.uploadSharedImage('L1', new File(['x'], 'receipt.png', { type: 'image/png' }))
    expect(((calls[0].body as FormData).get('file') as File).name).toBe('receipt.png')
  })

  it('appends a React Native { uri, name, type } object as-is', async () => {
    const calls = captureClient()
    const appended: unknown[] = []
    const RealFormData = globalThis.FormData
    // Node's FormData stringifies non-Blob values; spy on append to see what RN would get.
    const spy = class extends RealFormData {
      append(name: string, value: unknown, filename?: string) {
        appended.push([name, value, filename])
        super.append(name, String(value))
      }
    }
    globalThis.FormData = spy as typeof FormData
    try {
      const rnFile = { uri: 'file:///tmp/a.jpg', name: 'a.jpg', type: 'image/jpeg' }
      await shared.uploadSharedImage('L1', rnFile)
      expect(appended).toEqual([['file', rnFile, undefined]])
      expect(calls[0].path).toBe('/shared-ledgers/L1/images')
    } finally {
      globalThis.FormData = RealFormData
    }
  })
})

describe('updateSharedExpenseAttachments', () => {
  it('PATCHes /shared-ledgers/:id/expenses/:eid/attachments with the payload', async () => {
    const calls = captureClient()
    const input: shared.UpdateSharedExpenseAttachmentsInput = {
      note: '含服務費',
      image_upload_ids: ['up-1'],
      remove_image_ids: ['img-9'],
    }
    await shared.updateSharedExpenseAttachments('L1', 'E1', input)
    expect(calls).toEqual([{ method: 'PATCH', path: '/shared-ledgers/L1/expenses/E1/attachments', body: input }])
  })
})

describe('invalidateAfterSharedExpenseAttachmentsUpdate', () => {
  it('refreshes this ledger\'s expense lists, detail and receivables only', async () => {
    const qc = new QueryClient()
    const hit = [
      sharedExpenseKeys.list('L1', 1, 20),
      sharedExpenseKeys.infinite('L1', { q: '服務費' }, 20),
      sharedExpenseKeys.detail('L1', 'E1'),
      ['shared-ledgers', 'L1', 'receivables'],
    ]
    const miss = [
      sharedExpenseKeys.list('L2', 1, 20),
      ['shared-ledgers', 'L1', 'summary'],
      ['accounts'],
      ['transactions', {}],
    ]
    for (const k of [...hit, ...miss]) qc.setQueryData(k, {})
    await shared.invalidateAfterSharedExpenseAttachmentsUpdate(qc, 'L1')
    for (const k of hit) expect(qc.getQueryState(k)?.isInvalidated, JSON.stringify(k)).toBe(true)
    for (const k of miss) expect(qc.getQueryState(k)?.isInvalidated, JSON.stringify(k)).toBe(false)
  })
})

describe('package index', () => {
  it('exports the note and image API', () => {
    for (const name of [
      'uploadSharedImage',
      'updateSharedExpenseAttachments',
      'useUploadSharedImage',
      'useUpdateSharedExpenseAttachments',
      'invalidateAfterSharedExpenseAttachmentsUpdate',
      'SHARED_EXPENSE_NOTE_MAX',
      'SHARED_EXPENSE_NOTE_WARN',
      'SHARED_EXPENSE_IMAGES_MAX',
      'CLIENT_IMAGE_MAX_EDGE',
      'noteFirstLine',
      'noteCount',
      'attachmentsDraft',
      'attachmentsDraftReducer',
      'initAttachmentsDraft',
      'formatInvoiceNote',
    ]) {
      expect(shared).toHaveProperty(name)
    }
  })
})
