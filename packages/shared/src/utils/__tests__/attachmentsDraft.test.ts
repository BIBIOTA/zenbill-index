import { describe, expect, it } from 'vitest'
import {
  attachmentsDraft,
  attachmentsDraftReducer,
  initAttachmentsDraft,
  type AttachmentsDraftAction,
  type AttachmentsDraftState,
} from '../attachmentsDraft'
import type { SharedExpenseImage, StagedImage } from '../../types'

const img = (id: string): SharedExpenseImage => ({
  id,
  url: `https://x/${id}`,
  thumb_url: `https://x/${id}?v=thumb`,
  width: 1600,
  height: 1200,
  uploaded_by_user_id: 'u1',
  uploaded_by_name: '小明',
  created_at: '2026-11-29T00:00:00Z',
})

const staged = (uploadId: string): StagedImage => ({
  upload_id: uploadId,
  url: `https://x/${uploadId}`,
  thumb_url: `https://x/${uploadId}?v=thumb`,
  width: 800,
  height: 600,
})

const add = (...ids: string[]): AttachmentsDraftAction => ({
  type: 'addStaged',
  items: ids.map((id) => ({ local_id: id, preview_uri: `blob:${id}` })),
})

const run = (state: AttachmentsDraftState, ...actions: AttachmentsDraftAction[]) =>
  actions.reduce(attachmentsDraftReducer, state)

const summary = (s: AttachmentsDraftState) => ({
  existing: s.existing.map((e) => `${e.image.id}${e.removed ? ':removed' : ''}`),
  staged: s.staged.map((x) => `${x.local_id}:${x.status}`),
  remaining: attachmentsDraft.remaining(s),
  activeCount: attachmentsDraft.activeCount(s),
  canSubmit: attachmentsDraft.canSubmit(s),
  payload: attachmentsDraft.toPayload(s),
})

const empty = () => initAttachmentsDraft()
const withTwo = () => initAttachmentsDraft([img('e1'), img('e2')])

describe('initAttachmentsDraft', () => {
  it('starts empty for a new expense', () => {
    expect(summary(empty())).toEqual({
      existing: [],
      staged: [],
      remaining: 5,
      activeCount: 0,
      canSubmit: true,
      payload: { image_upload_ids: [], remove_image_ids: [] },
    })
  })

  it('loads the bound images, none marked removed', () => {
    expect(summary(withTwo())).toMatchObject({ existing: ['e1', 'e2'], remaining: 3, activeCount: 2 })
  })

  it('treats undefined images (list responses omit them) as none', () => {
    expect(initAttachmentsDraft(undefined).existing).toEqual([])
  })
})

describe('attachmentsDraftReducer', () => {
  it.each<[string, () => AttachmentsDraftState, AttachmentsDraftAction[], Partial<ReturnType<typeof summary>>]>([
    [
      'addStaged puts items in uploading and blocks submit',
      empty,
      [add('a', 'b')],
      { staged: ['a:uploading', 'b:uploading'], remaining: 3, canSubmit: false },
    ],
    [
      'addStaged drops items beyond the remaining slots',
      withTwo,
      [add('a', 'b', 'c', 'd')],
      { staged: ['a:uploading', 'b:uploading', 'c:uploading'], remaining: 0 },
    ],
    ['addStaged when full is a no-op', withTwo, [add('a', 'b', 'c'), add('d')], { activeCount: 5, remaining: 0 }],
    [
      'addStaged ignores a duplicate local_id',
      empty,
      [add('a'), add('a')],
      { staged: ['a:uploading'] },
    ],
    [
      'uploadSucceeded makes it ready and adds it to the payload',
      empty,
      [add('a'), { type: 'uploadSucceeded', local_id: 'a', image: staged('up-a') }],
      { staged: ['a:ready'], canSubmit: true, payload: { image_upload_ids: ['up-a'], remove_image_ids: [] } },
    ],
    [
      'uploadSucceeded for an item removed mid-upload is ignored',
      empty,
      [add('a'), { type: 'removeStaged', local_id: 'a' }, { type: 'uploadSucceeded', local_id: 'a', image: staged('up-a') }],
      { staged: [], payload: { image_upload_ids: [], remove_image_ids: [] } },
    ],
    [
      'uploadFailed: failed does not block submit, but is not sent',
      empty,
      [
        add('a', 'b'),
        { type: 'uploadSucceeded', local_id: 'a', image: staged('up-a') },
        { type: 'uploadFailed', local_id: 'b', error: 'network' },
      ],
      {
        staged: ['a:ready', 'b:failed'],
        canSubmit: true,
        payload: { image_upload_ids: ['up-a'], remove_image_ids: [] },
      },
    ],
    [
      'failed items still take a slot until removed',
      empty,
      [add('a'), { type: 'uploadFailed', local_id: 'a' }],
      { remaining: 4, activeCount: 1 },
    ],
    [
      'retry moves a failed item back to uploading',
      empty,
      [add('a'), { type: 'uploadFailed', local_id: 'a' }, { type: 'retry', local_id: 'a' }],
      { staged: ['a:uploading'], canSubmit: false },
    ],
    [
      'retry on a ready item is a no-op',
      empty,
      [add('a'), { type: 'uploadSucceeded', local_id: 'a', image: staged('up-a') }, { type: 'retry', local_id: 'a' }],
      { staged: ['a:ready'] },
    ],
    [
      'retry then succeed',
      empty,
      [
        add('a'),
        { type: 'uploadFailed', local_id: 'a' },
        { type: 'retry', local_id: 'a' },
        { type: 'uploadSucceeded', local_id: 'a', image: staged('up-a') },
      ],
      { staged: ['a:ready'], payload: { image_upload_ids: ['up-a'], remove_image_ids: [] } },
    ],
    [
      'uploadFailed on a ready item is a no-op',
      empty,
      [add('a'), { type: 'uploadSucceeded', local_id: 'a', image: staged('up-a') }, { type: 'uploadFailed', local_id: 'a' }],
      { staged: ['a:ready'] },
    ],
    [
      'removeStaged frees the slot',
      withTwo,
      [add('a', 'b', 'c'), { type: 'removeStaged', local_id: 'b' }],
      { staged: ['a:uploading', 'c:uploading'], remaining: 1 },
    ],
    [
      'toggleRemoveExisting marks for removal and frees the slot',
      withTwo,
      [{ type: 'toggleRemoveExisting', image_id: 'e1' }],
      { existing: ['e1:removed', 'e2'], remaining: 4, activeCount: 1, payload: { image_upload_ids: [], remove_image_ids: ['e1'] } },
    ],
    [
      'toggleRemoveExisting twice restores it',
      withTwo,
      [{ type: 'toggleRemoveExisting', image_id: 'e1' }, { type: 'toggleRemoveExisting', image_id: 'e1' }],
      { existing: ['e1', 'e2'], remaining: 3, payload: { image_upload_ids: [], remove_image_ids: [] } },
    ],
    [
      'restoring a removed image is refused when its slot was taken by a staged one',
      withTwo,
      [{ type: 'toggleRemoveExisting', image_id: 'e1' }, add('a', 'b', 'c', 'd'), { type: 'toggleRemoveExisting', image_id: 'e1' }],
      { existing: ['e1:removed', 'e2'], activeCount: 5, remaining: 0 },
    ],
    [
      'toggleRemoveExisting with an unknown id is a no-op',
      withTwo,
      [{ type: 'toggleRemoveExisting', image_id: 'nope' }],
      { existing: ['e1', 'e2'] },
    ],
    [
      'reset with images reloads from the server and drops staged items',
      withTwo,
      [add('a'), { type: 'toggleRemoveExisting', image_id: 'e1' }, { type: 'reset', images: [img('e3')] }],
      { existing: ['e3'], staged: [], remaining: 4 },
    ],
    [
      'reset without images clears everything',
      withTwo,
      [add('a'), { type: 'reset' }],
      { existing: [], staged: [], remaining: 5 },
    ],
  ])('%s', (_name, init, actions, expected) => {
    expect(summary(run(init(), ...actions))).toMatchObject(expected)
  })

  it('keeps staged order in image_upload_ids and existing order in remove_image_ids', () => {
    const s = run(
      initAttachmentsDraft([img('e1'), img('e2'), img('e3')]),
      { type: 'toggleRemoveExisting', image_id: 'e3' },
      { type: 'toggleRemoveExisting', image_id: 'e1' },
      add('a', 'b'),
      { type: 'uploadSucceeded', local_id: 'b', image: staged('up-b') },
      { type: 'uploadSucceeded', local_id: 'a', image: staged('up-a') },
    )
    expect(attachmentsDraft.toPayload(s)).toEqual({ image_upload_ids: ['up-a', 'up-b'], remove_image_ids: ['e1', 'e3'] })
  })

  it('stores the server thumb_url and upload_id on a ready item', () => {
    const s = run(empty(), add('a'), { type: 'uploadSucceeded', local_id: 'a', image: staged('up-a') })
    expect(s.staged[0]).toMatchObject({ status: 'ready', upload_id: 'up-a', thumb_url: 'https://x/up-a?v=thumb', preview_uri: 'blob:a' })
  })

  it('keeps the error on a failed item', () => {
    const s = run(empty(), add('a'), { type: 'uploadFailed', local_id: 'a', error: 'boom' })
    expect(s.staged[0]).toMatchObject({ status: 'failed', error: 'boom' })
  })

  it('does not mutate the previous state', () => {
    const s0 = withTwo()
    const snapshot = JSON.stringify(s0)
    run(s0, add('a'), { type: 'toggleRemoveExisting', image_id: 'e1' })
    expect(JSON.stringify(s0)).toBe(snapshot)
  })

  it('respects a custom max', () => {
    const s = run(initAttachmentsDraft([], 2), add('a', 'b', 'c'))
    expect(summary(s)).toMatchObject({ staged: ['a:uploading', 'b:uploading'], remaining: 0 })
  })
})

describe('attachmentsDraft.acceptable', () => {
  it('returns only the items that fit, so callers upload exactly what the reducer keeps', () => {
    const items = ['a', 'b', 'c', 'd'].map((id) => ({ local_id: id, preview_uri: id }))
    expect(attachmentsDraft.acceptable(withTwo(), items).map((i) => i.local_id)).toEqual(['a', 'b', 'c'])
  })
})
