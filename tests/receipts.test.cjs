const { test } = require('node:test')
const assert = require('node:assert/strict')
const { parseReceiptRead } = require('../src/lib/receipts/parse.ts')
const { photoType, photosFromForm } = require('../src/lib/receipts/photos.ts')
const { RECEIPT_SCHEMA } = require('../src/lib/receipts/read.ts')
const { scanReceipt, rereadReceipt } = require('../src/lib/receipts/scan.ts')

const today = '2027-01-02'
const line = (raw_text, amount, extra = {}) => ({
  raw_text,
  name: raw_text.toLowerCase(),
  quantity: 1,
  size_amount: null,
  size_unit: null,
  amount,
  kind: 'food',
  unsure: false,
  ...extra,
})
const reading = (extra = {}) => ({
  store: 'Test Market North',
  purchased_on: '2027-01-01',
  purchase_total: 10.59,
  card_charged: 10.59,
  card_last4: '1111',
  items: [
    line('APPLES', 6.09, { size_amount: 813, size_unit: 'g' }),
    line('CORN', 5.5, { quantity: 5 }),
    line('SPECIAL CORN', -1, { kind: 'discount' }),
  ],
  ...extra,
})

const { movePhoto, parseGroups, splitGroup } = require('../src/lib/receipts/groups.ts')
const { byMonth, searchReceipts } = require('../src/lib/receipts/browse.ts')
const { difference, lineChanges } = require('../src/components/receipts/edit-state.ts')

test('a reading that adds up is accepted in whole cents', () => {
  const r = parseReceiptRead(reading(), today)
  assert.equal(r.review_reason, null)
  assert.equal(r.total_cents, 1059)
  assert.deepEqual(
    r.items.map((i) => i.amount_cents),
    [609, 550, -100]
  )
  assert.equal(r.items[1].quantity, 5)
})

test('a missed, repeated or misread line is flagged', () => {
  const r = reading()
  assert.equal(parseReceiptRead({ ...r, items: r.items.slice(1) }, today).review_reason, 'total')
  assert.equal(
    parseReceiptRead({ ...r, items: [...r.items, r.items[0]] }, today).review_reason,
    'total'
  )
  const broken = parseReceiptRead({ ...r, items: [...r.items, line('SMUDGE', NaN)] }, today)
  assert.equal(broken.review_reason, 'total', 'an unreadable line is not silently dropped')
  assert.equal(broken.items.length, 3)
})

test('prices printed without GST add up once GST is in each line', () => {
  const invoice = (purchase_total, amounts) =>
    parseReceiptRead(
      reading({
        purchase_total,
        card_charged: purchase_total,
        items: amounts.map((a, i) => line(`PART ${i}`, a)),
      }),
      today
    )
  const r = invoice(26.63, [8.69, 8.69, 5.78])
  assert.equal(r.review_reason, null)
  assert.deepEqual(
    r.items.map((i) => i.amount_cents),
    [999, 999, 665]
  )
  const discounted = invoice(103.5, [33.33, 33.33, 33.34, -10])
  assert.equal(discounted.review_reason, null)
  assert.equal(
    discounted.items.reduce((sum, i) => sum + i.amount_cents, 0),
    10350
  )

  const wrong = invoice(27.63, [8.69, 8.69, 5.78])
  assert.equal(wrong.review_reason, 'total')
  assert.equal(wrong.items[0].amount_cents, 869, 'prices stay as printed')
  assert.equal(invoice(26.63, [8.69, 8.69, 5.78, NaN]).review_reason, 'total')
})

test('a part payment matches the bank on the card amount', () => {
  const r = parseReceiptRead(reading({ card_charged: 5 }), today)
  assert.equal(r.total_cents, 500)
  assert.equal(r.review_reason, null)
})

test('unreadable or impossible details ask for a person', () => {
  for (const extra of [
    { store: ' ' },
    { purchased_on: '2027-02-30' },
    { purchased_on: '2027-12-01' },
    { purchase_total: null, card_charged: null },
  ])
    assert.equal(parseReceiptRead(reading(extra), today).review_reason, 'missing')
  assert.equal(parseReceiptRead(reading({ card_last4: '11x1' }), today).card_last4, null)
  for (const bad of [null, {}, { items: [] }, { items: [null] }])
    assert.equal(parseReceiptRead(bad, today), null)
})

test('a size needs both an amount and a known unit', () => {
  const item = (extra) =>
    parseReceiptRead(reading({ items: [line('OIL', 1, extra)] }), today).items[0]
  assert.equal(item({ size_amount: 2, size_unit: 'gallon' }).size_amount, null)
  assert.equal(item({ size_amount: null, size_unit: 'ml' }).size_unit, null)
})

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8])

test('photos are checked by content, count and size', async () => {
  assert.equal(photoType(JPEG), 'image/jpeg')
  assert.equal(photoType(new TextEncoder().encode('<svg onload=x>')), null)
  const form = (...files) => {
    const f = new FormData()
    files.forEach((b) => f.append('photos', new File([b], 'x.jpg', { type: 'image/jpeg' })))
    return f
  }
  assert.equal((await photosFromForm(form(JPEG, JPEG))).photos.length, 2)
  assert.match((await photosFromForm(form())).error, /at least one/)
  assert.match((await photosFromForm(form(new TextEncoder().encode('hello')))).error, /JPEG/)
  assert.match((await photosFromForm(form(...Array(7).fill(JPEG)))).error, /6 photos/)
  assert.match((await photosFromForm(form(new Uint8Array(4_000_001)))).error, /too large/)
})

const LIMIT = { message: 'Too many receipts today' }

/** A stand-in for the Supabase client that records what was asked of it. */
function fakeDb({
  limited = false,
  uploadError = null,
  row = null,
  attempt = 2,
  after = 'failed',
} = {}) {
  const log = []
  const query = (table) => {
    const q = {
      select: () => q,
      insert: async (v) => (log.push(['insert', v.photo_count]), { error: limited ? LIMIT : null }),
      update: (v) => (log.push(['update', v.status]), q),
      delete: () => (log.push(['delete', table]), q),
      eq: () => q,
      maybeSingle: async () => ({ data: row }),
      then: (resolve) => resolve({ error: null }),
    }
    return q
  }
  return {
    log,
    from: query,
    rpc: async (name, args) => {
      if (name === 'get_my_household_id') return { data: 'house', error: null }
      if (name === 'start_receipt_read')
        return limited ? { data: null, error: LIMIT } : { data: attempt, error: null }
      if (name === 'fail_receipt_read')
        return (log.push([name, args.p_read]), { data: after, error: null })
      log.push([name, args?.p_read?.review_reason])
      return { error: null }
    },
    storage: {
      from: () => ({
        upload: async (path) => (
          log.push(['upload', path.split('/').at(-1)]),
          { error: uploadError }
        ),
        remove: async () => log.push(['remove']),
        download: async () => ({ data: new Blob([JPEG]) }),
      }),
    },
  }
}
const photos = [{ bytes: JPEG, type: 'image/jpeg' }]
const names = (db) => db.log.map((l) => l[0])

test('scanning saves the photo, the reading, then looks for a match', async () => {
  const db = fakeDb()
  const result = await scanReceipt(db, 'user', photos, async () => reading())
  assert.equal(result.data.status, 'ready')
  assert.deepEqual(names(db), ['insert', 'upload', 'save_receipt_read', 'match_receipts'])
})

test('a failed reading keeps the photos so it can be read again', async (t) => {
  t.mock.method(console, 'error', () => {})
  const db = fakeDb()
  const result = await scanReceipt(db, 'user', photos, async () => {
    throw new Error('overloaded')
  })
  assert.equal(result.data.status, 'failed')
  assert.deepEqual(db.log.at(-1), ['fail_receipt_read', 1])
  assert.ok(!names(db).includes('remove'))

  const again = fakeDb({ row: { household_id: 'house', photo_count: 1, status: 'failed' } })
  const retried = await rereadReceipt(again, 'id', async (p) => {
    assert.equal(p.length, 1)
    return reading()
  })
  assert.equal(retried.data.status, 'ready')
})

test('two readings of one receipt: one is refused, and a late failure reports the good one', async (t) => {
  t.mock.method(console, 'error', () => {})
  const row = { household_id: 'house', photo_count: 1, status: 'reading' }
  const busy = await rereadReceipt(fakeDb({ row, attempt: null }), 'id', async () =>
    assert.fail('must not read')
  )
  assert.match(busy.error, /being read now/)
  const late = await rereadReceipt(fakeDb({ row, after: 'ready' }), 'id', async () => {
    throw new Error('slow and wrong')
  })
  assert.equal(late.data.status, 'ready')
})

test('no reading is paid for when saving fails or the daily limit is reached', async () => {
  const reader = async () => assert.fail('must not read')
  const upload = fakeDb({ uploadError: { message: 'no' } })
  assert.match((await scanReceipt(upload, 'user', photos, reader)).error, /photos/)
  assert.deepEqual(names(upload).slice(-2), ['remove', 'delete'])
  const full = fakeDb({ limited: true })
  assert.match((await scanReceipt(full, 'user', photos, reader)).error, /tomorrow/)
  assert.deepEqual(names(full), ['insert'], 'nothing is uploaded either')
  const row = { household_id: 'house', photo_count: 1, status: 'failed' }
  assert.match(
    (await rereadReceipt(fakeDb({ limited: true, row }), 'id', reader)).error,
    /tomorrow/
  )
})

test('the scan endpoint refuses a missing or malformed token before anything else', async () => {
  const { POST } = require('../src/app/api/receipts/scan/route.ts')
  for (const authorization of [undefined, 'Bearer nope', 'Basic a.b.c'])
    assert.equal(
      (
        await POST(
          new Request('https://fixture.test/api/receipts/scan', {
            method: 'POST',
            headers: authorization ? { authorization } : {},
          })
        )
      ).status,
      401
    )
})

test('a receipt says what it is waiting for', () => {
  const { filedWithWarning, receiptState } = require('../src/lib/receipts/state.ts')
  const filed = { status: 'ready', transaction_id: 't', review_reason: null }
  assert.equal(filedWithWarning(filed), false)
  assert.equal(filedWithWarning({ ...filed, review_reason: 'total' }), true)
  const now = new Date('2027-01-05T00:00:00Z')
  const state = (extra) =>
    receiptState(
      {
        status: 'ready',
        purchased_on: '2027-01-01',
        review_reason: null,
        transaction_id: null,
        match_source: null,
        created_at: '2027-01-01T00:00:00Z',
        read_started_at: '2027-01-01T00:00:00Z',
        ...extra,
      },
      now
    )
  assert.equal(state(), 'waiting')
  assert.equal(state({ purchased_on: '2026-12-20' }), 'unmatched')
  assert.equal(state({ review_reason: 'total' }), 'check')
  assert.equal(
    state({ review_reason: 'total', transaction_id: 't', match_source: 'auto' }),
    'filed_auto'
  )
  assert.equal(state({ status: 'reading' }), 'failed', 'a reading that never finished')
  assert.equal(state({ status: 'reading', read_started_at: '2027-01-04T23:59:00Z' }), 'reading')
  assert.equal(state({ has_suggestions: true }), 'check')
})

test('no enum in the reading schema has a list of types, which the Claude API refuses', () => {
  const enums = []
  const walk = (node) => {
    if (typeof node !== 'object' || node === null) return
    if (Array.isArray(node.enum)) enums.push(node)
    Object.values(node).forEach(walk)
  }
  walk(RECEIPT_SCHEMA)
  assert.equal(enums.length, 2)
  for (const node of enums) assert.equal(node.type, 'string')
})

const row = (over) => ({
  id: 'a',
  status: 'ready',
  store: 'Shop',
  purchased_on: '2027-01-02',
  total_cents: 1000,
  review_reason: null,
  transaction_id: 't',
  match_source: 'auto',
  created_at: '2027-01-02T00:00:00Z',
  items: [{ count: 1 }],
  ...over,
})

test('receipts are listed by month, and a second copy is not counted twice', () => {
  const months = byMonth([
    row({ id: 'old', purchased_on: '2026-12-29' }),
    row({ id: 'copy', review_reason: 'duplicate' }),
    row({ id: 'new', purchased_on: '2027-01-03' }),
    row({
      id: 'undated',
      purchased_on: null,
      total_cents: null,
      created_at: '2026-12-31T12:00:00Z',
    }),
  ])
  assert.deepEqual(
    months.map((m) => [m.month, m.totalCents, m.receipts.map((r) => r.id)]),
    [
      ['2027-01', 1000, ['new', 'copy', 'undated']],
      ['2026-12', 1000, ['old']],
    ]
  )
})

test('a search finds a shop or an item', () => {
  const rows = [row({ id: 'a', store: 'Kmart' }), row({ id: 'b' }), row({ id: 'c', store: null })]
  const hits = [{ receipt_id: 'b', name: 'milk', amount_cents: 400 }]
  assert.deepEqual(
    searchReceipts(rows, [], ' kma ').map((r) => r.id),
    ['a']
  )
  assert.deepEqual(
    searchReceipts(rows, hits, 'milk').map((r) => r.id),
    ['b']
  )
})

test('an edit sends only what changed, and shows how far the lines are from the total', () => {
  const line = (key, name, amount) => ({ key, id: key, name, amount, removed: false })
  const before = [line('a', 'milk', '4.00'), line('b', 'wipes', '5.00'), line('c', 'bag', '1.00')]
  const after = [
    before[0],
    { ...before[1], amount: '6.99' },
    { ...before[2], removed: true },
    { ...line('n', 'bread', '$2.35'), id: null },
  ]
  assert.deepEqual(lineChanges(before, before), { items: [], removed: [] })
  assert.deepEqual(lineChanges(after, before), {
    items: [
      { id: 'b', name: 'wipes', amount: '6.99' },
      { id: null, name: 'bread', amount: '$2.35' },
    ],
    removed: ['c'],
  })
  assert.equal(difference(after, '15.34'), -200)
  assert.equal(difference([{ ...before[0], amount: '' }], '4.00'), null)
})

test('every chosen photo ends up in exactly one receipt, whatever Claude says', () => {
  const g = (store, photos, sure = true) => ({ store, photos, sure })
  const sorted = (receipts, count) => parseGroups({ receipts }, count)
  assert.deepEqual(sorted([g("PAK'nSAVE", [3, 1]), g('Kmart', [2], false)], 3), [
    g("PAK'nSAVE", [2, 0]),
    g('Kmart', [1], false),
  ])
  const odd = sorted([g('A', [1, 1, 9, 0, 'x']), g('B', [1]), null], 3)
  assert.deepEqual(odd, [g('A', [0]), g(null, [1]), g(null, [2])])
  assert.deepEqual(parseGroups(null, 2), [g(null, [0]), g(null, [1])])
  const long = sorted([g('A', [1, 2, 3, 4, 5, 6, 7])], 7)
  assert.deepEqual(
    long.map((x) => [x.photos.length, x.sure]),
    [
      [6, false],
      [1, false],
    ]
  )
})

test('a person can move a photo, or split a receipt', () => {
  const groups = [
    { store: 'A', photos: [0, 1], sure: false },
    { store: 'B', photos: [2], sure: true },
  ]
  const photos = (list) => list.map((x) => x.photos)
  assert.deepEqual(photos(movePhoto(groups, 1, 1)), [[0], [2, 1]])
  assert.deepEqual(photos(movePhoto(groups, 2, 0)), [[0, 1, 2]], 'an empty receipt goes away')
  assert.deepEqual(photos(movePhoto(groups, 0, null)), [[1], [2], [0]])
  assert.deepEqual(photos(splitGroup(groups, 0)), [[0], [1], [2]])
})
