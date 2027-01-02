const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync, readdirSync } = require('node:fs')
const { PGlite } = require('@electric-sql/pglite')

const u1 = '11111111-1111-4111-8111-111111111111'
const u2 = '22222222-2222-4222-8222-222222222222'

async function setup(t) {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key,email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema public,auth to anon,authenticated,service_role;
    grant execute on function auth.uid() to authenticated, anon, service_role;
    alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
    create schema storage; grant usage on schema storage to authenticated;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text);
    alter table storage.objects enable row level security;
    grant all on storage.objects to authenticated;
    create function storage.foldername(n text) returns text[] language sql immutable as $$ select (string_to_array(n,'/'))[1:cardinality(string_to_array(n,'/'))-1] $$;
  `)
  for (const file of readdirSync('supabase/migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort())
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
  const row = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  const as = async (id, clientId = null) => {
    await db.exec('reset role')
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id ?? ''])
    await db.query("select set_config('request.jwt.claims',$1,false)", [
      JSON.stringify(clientId ? { sub: id, client_id: clientId } : id ? { sub: id } : {}),
    ])
    await db.exec(`set role ${id ? 'authenticated' : 'service_role'}`)
  }
  await db.query('insert into auth.users(id,email) values ($1,$2),($3,$4)', [
    u1,
    'one@example.test',
    u2,
    'two@example.test',
  ])
  const household = async (user, name) => {
    await as(user)
    const id = (await row('select create_household($1) id', [name])).id
    const account = (
      await row(
        "insert into accounts(household_id,name,type) values ($1,'Card','spending') returning id",
        [id]
      )
    ).id
    return { id, account }
  }
  const two = await household(u2, 'Two')
  const one = await household(u1, 'One')
  const tx = async (cents, description, date = '2027-01-01', account = one.account) =>
    (
      await row(
        'insert into transactions(account_id,date,amount_cents,description) values ($1,$2,$3,$4) returning id',
        [account, date, cents, description]
      )
    ).id
  const receipt = async (read = {}) => {
    const { id } = await row(
      'insert into receipts(household_id,created_by,photo_count) values ($1,$2,1) returning id',
      [one.id, u1]
    )
    const item = {
      raw_text: 'MILK 2L',
      name: 'milk',
      quantity: 1,
      amount_cents: 1234,
      kind: 'food',
    }
    await db.query('select save_receipt_read($1,$2)', [
      id,
      JSON.stringify({
        store: 'Test Market North',
        purchased_on: '2027-01-01',
        total_cents: 1234,
        card_last4: '1111',
        review_reason: null,
        items: [item],
        ...read,
      }),
    ])
    return id
  }
  const match = async () => (await row('select match_receipts() n')).n
  const get = (id) => row('select * from receipts where id=$1', [id])
  return { db, row, as, one, two, tx, receipt, match, get }
}

const CARD = (last4) => `Test Market N Card number: 4000 **** **** ${last4}`

test('a clear match files itself; undo sticks and never repeats', async (t) => {
  const { db, tx, receipt, match, get } = await setup(t)
  const id = await receipt()
  assert.equal(await match(), 0, 'waits until the bank shows it')
  const bank = await tx(-1234, CARD('1111'), '2027-01-03')
  assert.equal(await match(), 1)
  let r = await get(id)
  assert.equal(r.transaction_id, bank)
  assert.equal(r.match_source, 'auto')

  await db.query('select link_receipt($1,null)', [id])
  r = await get(id)
  assert.equal(r.transaction_id, null)
  assert.equal(await match(), 0, 'an undone match is not made again')
  await db.query('select link_receipt($1,$2)', [id, bank])
  r = await get(id)
  assert.equal(r.match_source, 'manual')
  assert.deepEqual(r.rejected_transaction_ids, [])

  await db.query('delete from transactions where id=$1', [bank])
  assert.equal((await get(id)).transaction_id, null, 'the receipt outlives its transaction')
})

test('amount and date window must agree', async (t) => {
  const { tx, receipt, match, row } = await setup(t)
  const id = await receipt()
  await tx(-1235, CARD('1111'))
  await tx(1234, CARD('1111'))
  await tx(-1234, CARD('1111'), '2027-01-09')
  await tx(-1234, CARD('1111'), '2026-12-30')
  assert.equal(await match(), 0)
  assert.equal((await row('select count(*)::int n from receipt_suggestions($1)', [id])).n, 0)
})

test('a different card never files itself, but a person can file it', async (t) => {
  const { db, tx, receipt, match, row, get } = await setup(t)
  const id = await receipt({ card_last4: '9876' })
  const bank = await tx(-1234, CARD('1111'), '2027-01-02')
  assert.equal(await match(), 0)
  const suggestion = await row('select * from receipt_suggestions($1)', [id])
  assert.deepEqual(suggestion, { transaction_id: bank, clear: false })
  assert.equal((await row('select receipts_with_suggestions() id')).id, id)
  await db.query('select link_receipt($1,$2)', [id, bank])
  assert.equal((await get(id)).match_source, 'manual')
})

test('a late, failed reading cannot undo a good one, and readings are limited', async (t) => {
  const { db, row, one, receipt, get, as } = await setup(t)
  const start = async (id) => (await row('select start_receipt_read($1) n', [id])).n
  const fail = async (id, n) =>
    (await row('select fail_receipt_read($1,$2::smallint) s', [id, n])).s
  const done = await receipt()
  assert.equal(await fail(done, 1), 'ready')
  assert.equal(await start(done), null, 'a good reading is kept')

  const { id } = await row(
    'insert into receipts(household_id,created_by,photo_count) values ($1,$2,1) returning id',
    [one.id, u1]
  )
  assert.equal(await start(id), null, 'one is already running')
  assert.equal(await fail(id, 1), 'failed')
  assert.equal(await start(id), 2)
  assert.equal(await fail(id, 1), 'reading', 'the first reading reports late')
  await as(null)
  await db.query("update receipts set read_started_at=now() - interval '6 minutes' where id=$1", [
    id,
  ])
  await as(u1)
  assert.equal(await start(id), 3, 'a stuck reading can be replaced')
  for (const n of [4, 5]) {
    await fail(id, n - 1)
    assert.equal(await start(id), n)
  }
  await fail(id, 5)
  assert.equal(await start(id), null, 'five paid tries at most')
  await as(u2)
  assert.equal(await fail(done, 1), null)
  await as(u1)
  assert.equal((await get(id)).status, 'failed')
})

test('the store alone is enough without a card, but an unrelated payee is only a suggestion', async (t) => {
  const { tx, receipt, match, row, get } = await setup(t)
  const id = await receipt({ card_last4: null })
  await tx(-1234, 'Power Company')
  assert.equal(await match(), 0)
  assert.equal((await row('select clear from receipt_suggestions($1)', [id])).clear, false)
  const bank = await tx(-1234, 'TEST-MARKET N')
  assert.equal(await match(), 1)
  assert.equal((await get(id)).transaction_id, bank)
})

test('ambiguity is left to a person, both ways round', async (t) => {
  const { tx, receipt, match, row } = await setup(t)
  const id = await receipt()
  await tx(-1234, CARD('1111'))
  await tx(-1234, CARD('1111'), '2027-01-02')
  assert.equal(await match(), 0, 'two transactions fit one receipt')
  assert.equal((await row('select count(*)::int n from receipt_suggestions($1)', [id])).n, 2)
  await receipt({ total_cents: 500, purchased_on: '2027-01-01' })
  await receipt({ total_cents: 500, purchased_on: '2027-01-02' })
  await tx(-500, CARD('1111'), '2027-01-02')
  assert.equal(await match(), 0, 'two receipts fit one transaction')
})

test('a second scan of the same purchase is flagged and does not block the first', async (t) => {
  const { db, tx, receipt, match, get } = await setup(t)
  const first = await receipt()
  const second = await receipt({ store: 'TEST MARKET' })
  assert.equal((await get(second)).review_reason, 'duplicate')
  const bank = await tx(-1234, CARD('1111'))
  assert.equal(await match(), 1)
  assert.equal((await get(first)).transaction_id, bank)
  await assert.rejects(
    db.query('select link_receipt($1,$2)', [second, bank]),
    /already has a receipt/
  )
  await db.query("select confirm_receipt($1,'Test Market','2027-01-01',1234)", [second])
  assert.equal((await get(second)).review_reason, null)
})

test('a second scan that also misread a line does not block the first', async (t) => {
  const { tx, receipt, match, get } = await setup(t)
  const first = await receipt()
  const second = await receipt({ review_reason: 'total' })
  assert.equal((await get(second)).review_reason, 'duplicate')
  const bank = await tx(-1234, CARD('1111'))
  assert.equal(await match(), 1)
  assert.equal((await get(first)).transaction_id, bank)
  assert.equal((await get(second)).transaction_id, null)
})

test('correcting a receipt moves an automatic match, but keeps one made by hand', async (t) => {
  const { db, tx, receipt, match, get } = await setup(t)
  const id = await receipt()
  const wrong = await tx(-1234, CARD('1111'))
  const right = await tx(-2134, CARD('1111'))
  await match()
  assert.equal((await get(id)).transaction_id, wrong)
  const confirm = (total) =>
    db.query("select confirm_receipt($1,'Test Market North','2027-01-01',$2)", [id, total])
  await confirm(1234)
  assert.equal((await get(id)).transaction_id, wrong, 'nothing changed')
  await confirm(2134)
  assert.equal((await get(id)).transaction_id, right)
  await confirm(9999)
  assert.equal((await get(id)).transaction_id, null, 'nothing fits any more')
  await db.query('select link_receipt($1,$2)', [id, wrong])
  await confirm(5000)
  assert.equal((await get(id)).transaction_id, wrong)
})

test('a person can change, add and remove lines, and the others keep their ids', async (t) => {
  const { db, row, as, two, receipt, get } = await setup(t)
  const line = (name, amount_cents, kind = 'food') => ({
    raw_text: name,
    name,
    quantity: 1,
    amount_cents,
    kind,
  })
  const id = await receipt({
    review_reason: 'total',
    items: [line('milk', 400), { ...line('wipes', 500), unsure: true }, line('bag', 100, 'other')],
  })
  const lines = async () =>
    (
      await db.query(
        'select id, name, amount_cents, kind, unsure from receipt_items where receipt_id=$1 order by position',
        [id]
      )
    ).rows
  const save = (items, removed = [], receiptId = id) =>
    db.query("select save_receipt_edit($1,'Test Market North','2027-01-01',1234,$2,$3)", [
      receiptId,
      JSON.stringify(items),
      removed,
    ])
  const [milk, wipes, bag] = await lines()

  await save(
    [
      { id: wipes.id, name: ' Baby wipes ', amount_cents: 699 },
      { id: null, name: 'Bread', amount_cents: 235 },
      { id: null, name: 'Saving', amount_cents: -100 },
    ],
    [bag.id]
  )
  const after = await lines()
  assert.deepEqual(after[0], milk)
  assert.deepEqual(after[1], { ...wipes, name: 'Baby wipes', amount_cents: 699, unsure: false })
  assert.deepEqual(
    after.slice(2).map((l) => [l.name, l.amount_cents, l.kind]),
    [
      ['Bread', 235, 'food'],
      ['Saving', -100, 'discount'],
    ]
  )
  assert.equal((await get(id)).review_reason, null)

  await assert.rejects(save([{ id: bag.id, name: 'Bag', amount_cents: 1 }]), /has changed/)
  await assert.rejects(save([{ id: null, name: '', amount_cents: 1 }]))
  await assert.rejects(save([{ id: null, name: 'x', amount_cents: null }]), /Invalid receipt items/)
  const other = await receipt({ total_cents: 999 })
  await assert.rejects(
    save([{ id: milk.id, name: 'Stolen', amount_cents: 1 }], [], other),
    /has changed/
  )
  await save([], [milk.id], other)
  assert.deepEqual(
    await lines(),
    after,
    'a failed edit, or one on another receipt, changes nothing'
  )

  await as('11111111-1111-4111-8111-111111111111', 'claude')
  await assert.rejects(save([{ id: milk.id, name: 'App', amount_cents: 1 }]), /read-only/)
  await as('22222222-2222-4222-8222-222222222222')
  assert.ok(two.id)
  await assert.rejects(save([{ id: milk.id, name: 'Other house', amount_cents: 1 }]), /not found/)
  await db.exec('reset role')
  assert.equal((await row('select name from receipt_items where id=$1', [milk.id])).name, 'milk')
})

test('the daily limit counts every reading, even of deleted receipts', async (t) => {
  const { db, as, row, one } = await setup(t)
  const add = () =>
    row('insert into receipts(household_id,created_by,photo_count) values ($1,$2,1) returning id', [
      one.id,
      u1,
    ])
  const { id } = await add()
  await db.query('select fail_receipt_read($1,1::smallint)', [id])
  assert.equal((await row('select start_receipt_read($1) n', [id])).n, 2)
  await db.query('select fail_receipt_read($1,2::smallint)', [id])
  for (let i = 0; i < 38; i++)
    await db.query('delete from receipts where id=$1', [(await add()).id])
  await assert.rejects(add(), /Too many receipts today/)
  await assert.rejects(row('select start_receipt_read($1) n', [id]), /Too many receipts today/)
  assert.equal((await row('select status from receipts where id=$1', [id])).status, 'failed')
  await assert.rejects(db.query('delete from receipt_reads'), /permission denied/)
  await as(null)
  await db.query("update receipt_reads set started_at=now() - interval '25 hours'")
  await as(u1)
  assert.equal((await row('select start_receipt_read($1) n', [id])).n, 3)
})

test('a transaction the bank replaced is released and the new one is found', async (t) => {
  const { db, as, one, tx, receipt, match, get, row } = await setup(t)
  const id = await receipt()
  const pending = await tx(-1234, CARD('1111'))
  assert.equal(await match(), 1)
  await as(null)
  await db.query('update transactions set bank_removed_at=now() where id=$1', [pending])
  await as(u1)
  const settled = await tx(-1234, CARD('1111'), '2027-01-02')
  await as(null)
  assert.equal((await row('select match_receipts($1) n', [one.id])).n, 1, 'as the bank sync job')
  assert.equal((await get(id)).transaction_id, settled)
})

test('households are separate, and connector tokens can only read', async (t) => {
  const { db, as, one, two, tx, receipt, match, row } = await setup(t)
  const id = await receipt()
  const theirs = await (async () => {
    await as(u2)
    return tx(-1234, CARD('1111'), '2027-01-01', two.account)
  })()
  assert.equal((await row('select count(*)::int n from receipts')).n, 0)
  assert.equal((await row('select count(*)::int n from receipt_items')).n, 0)
  await assert.rejects(db.query('select link_receipt($1,$2)', [id, theirs]), /not found/)
  await db.query('select match_receipts($1)', [one.id])
  await assert.rejects(
    db.query("insert into storage.objects values ('receipts',$1)", [`${one.id}/x/0.jpg`]),
    /row-level security/
  )
  await as(u1)
  assert.equal(await match(), 0, 'never files against another household')
  await assert.rejects(db.query('select link_receipt($1,$2)', [id, theirs]), /not found/)
  await assert.rejects(
    db.query('update receipts set transaction_id=$1 where id=$2', [theirs, id]),
    /permission denied/
  )
  await db.query("insert into storage.objects values ('receipts',$1)", [`${one.id}/x/0.jpg`])

  await as(u1, 'connector')
  assert.equal((await row('select count(*)::int n from receipts')).n, 1)
  assert.equal((await row('select count(*)::int n from storage.objects')).n, 0)
  await assert.rejects(db.query('delete from receipts where id=$1', [id]), /read-only/)
  await assert.rejects(
    db.query("insert into storage.objects values ('receipts',$1)", [`${one.id}/x/1.jpg`]),
    /row-level security/
  )
  await as(u1)
  await db.query('delete from receipts where id=$1', [id])
  assert.equal((await row('select count(*)::int n from receipt_items')).n, 0)
})

test('the connector can add, file and undo a receipt, and do nothing else', async (t) => {
  const { db, as, row, tx, get, two } = await setup(t)
  const bank = await tx(-1234, CARD('1111'))
  const read = (extra = {}) =>
    JSON.stringify({
      store: 'Test Market North',
      purchased_on: '2027-01-01',
      total_cents: 1234,
      card_last4: '1111',
      review_reason: null,
      items: [{ raw_text: 'MILK', name: 'milk', quantity: 1, amount_cents: 1234, kind: 'food' }],
      ...extra,
    })
  const add = (r) => row('select * from connector_add_receipt($1)', [r])
  await assert.rejects(add(read()), /Not a connector session/, 'the app has its own way in')

  // A connection approved as read-only stays that way until the person turns receipts on.
  await as(u1, 'claude')
  const off = /not turned on/
  await assert.rejects(add(read()), off)
  await assert.rejects(db.query('select connector_link_receipt(gen_random_uuid(),null)'), off)
  assert.equal((await row('select count(*)::int n from transactions')).n, 1, 'reading still works')
  const allow = (client) =>
    db.query('insert into connector_receipt_access(user_id,client_id) values ($1,$2)', [u1, client])
  await assert.rejects(allow('claude'), /read-only/, 'an app cannot allow itself')
  await as(u1)
  await allow('another app')
  await as(u1, 'claude')
  await assert.rejects(add(read()), off, 'permission is for one app')
  await as(u1)
  await allow('claude')

  await as(u1, 'claude')
  const added = await add(read())
  assert.equal(added.outcome, 'saved')
  assert.equal((await get(added.receipt_id)).transaction_id, bank, 'a clear match files itself')
  assert.deepEqual(await add(read({ store: 'TEST MARKET' })), {
    receipt_id: added.receipt_id,
    outcome: 'already_saved',
  })

  // The same shop, day and total with other things in the basket.
  const fruit = read({
    card_last4: '2222',
    items: [{ raw_text: 'FRUIT', name: 'fruit', quantity: 1, amount_cents: 1234, kind: 'food' }],
  })
  assert.deepEqual(await add(fruit), {
    receipt_id: added.receipt_id,
    outcome: 'possible_duplicate',
  })
  assert.equal((await row('select count(*)::int n from receipts')).n, 1)
  const second = await row('select * from connector_add_receipt($1,true)', [fruit])
  assert.equal(second.outcome, 'saved')
  assert.notEqual(second.receipt_id, added.receipt_id)
  assert.equal((await get(second.receipt_id)).review_reason, null)
  const veg = read({
    review_reason: 'total',
    items: [{ raw_text: 'VEG', name: 'veg', quantity: 1, amount_cents: 1000, kind: 'food' }],
  })
  const third = await row('select * from connector_add_receipt($1,true)', [veg])
  assert.equal((await get(third.receipt_id)).review_reason, 'total', 'its own warning is kept')
  for (const [again, id] of [
    [read(), added.receipt_id],
    [fruit, second.receipt_id],
  ])
    assert.deepEqual(await add(again), { receipt_id: id, outcome: 'already_saved' })
  await db.query('select connector_link_receipt($1,null)', [added.receipt_id])
  assert.equal((await get(added.receipt_id)).transaction_id, null)
  await db.query('select connector_link_receipt($1,$2)', [added.receipt_id, bank])
  assert.equal((await get(added.receipt_id)).match_source, 'manual')

  // The door closes behind each call, and setting the flag by hand does not open it.
  for (const flag of ['', 'on']) {
    await db.query("select set_config('tide.connector_receipt',$1,false)", [flag])
    for (const [sql, args] of [
      ['delete from receipts where id=$1', [added.receipt_id]],
      ['insert into receipts(household_id,created_by,photo_count) values ($1,$2,1)', [two.id, u1]],
      ["select confirm_receipt($1,'Changed','2027-01-01',5)", [added.receipt_id]],
      ['select link_receipt($1,null)', [added.receipt_id]],
      ['select key from connector_private.receipt_key', []],
      ['update transactions set notes=$1 where id=$2', ['hi', bank]],
      ['delete from transactions where id=$1', [bank]],
    ])
      await assert.rejects(
        db.query(sql, args),
        /read-only|row-level security|permission denied/,
        sql
      )
  }
  await db.query("select set_config('tide.connector_receipt','',false)")
  await db.query("select log_mcp_call('save_receipt','{}','ok',1,1)")

  await as(u2)
  await db.query("insert into connector_receipt_access(user_id,client_id) values ($1,'claude')", [
    u2,
  ])
  await as(u2, 'claude')
  await assert.rejects(
    db.query('select connector_link_receipt($1,null)', [added.receipt_id]),
    /not found/
  )
  assert.equal((await add(read())).outcome, 'saved', "another household's receipt is not seen")
  await as(u2)
  await db.query('delete from connector_receipt_access')
  await as(u2, 'claude')
  await assert.rejects(add(read()), off, 'turning it off takes effect at once')
})
