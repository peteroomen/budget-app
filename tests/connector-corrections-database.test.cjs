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
    alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
  `)
  for (const file of readdirSync('supabase/migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort())
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
  const rows = async (sql, args = []) => (await db.query(sql, args)).rows
  const row = async (sql, args = []) => (await rows(sql, args))[0]
  const as = async (id, clientId = null) => {
    await db.exec('reset role')
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id])
    await db.query("select set_config('request.jwt.claims',$1,false)", [
      JSON.stringify(clientId ? { sub: id, client_id: clientId } : { sub: id }),
    ])
    await db.exec('set role authenticated')
  }
  const household = async (id, name) => {
    await as(id)
    const home = (await row('select create_household($1) id', [name])).id
    const account = (
      await row(
        "insert into accounts(household_id,name,type) values ($1,'ANZ','spending') returning id",
        [home]
      )
    ).id
    const cats = await rows("select id from categories where type='expense' order by name limit 3")
    return { home, account, cats: cats.map((c) => c.id) }
  }
  const add = async (account, merchant, category = null, source = null) =>
    (
      await row(
        "insert into transactions(account_id,date,amount_cents,description,merchant_name,category_id,category_source) values ($1,'2027-01-02',-1000,'RAW',$2,$3,$4) returning id",
        [account, merchant, category, source]
      )
    ).id
  await db.query('insert into auth.users(id,email) values ($1,$2),($3,$4)', [
    u1,
    'one@example.test',
    u2,
    'two@example.test',
  ])
  const two = await household(u2, 'Two')
  const one = await household(u1, 'One')
  const allow = (table) =>
    db.query(`insert into ${table}(user_id,client_id) values ($1,'claude')`, [u1])
  const undo = async (id) => row('select * from undo_connector_change($1)', [id])
  const lastChange = () =>
    row('select * from connector_changes order by created_at desc, id limit 1')
  return { db, rows, row, as, one, two, add, allow, undo, lastChange }
}

test('an app sets categories and notes only with permission, from current values, and a person can undo it', async (t) => {
  const { db, rows, row, as, one, two, add, allow, undo, lastChange } = await setup(t)
  const [a, b, c] = one.cats
  const kmart = await add(one.account, 'KMART', a, 'map')
  const shop = await add(one.account, 'NEW SHOP')
  const nameless = await add(one.account, null)
  const removed = await add(one.account, 'GONE')
  await as(u2)
  const theirs = await add(two.account, 'KMART')
  await db.exec('reset role')
  await db.query('update transactions set bank_removed_at=now() where id=$1', [removed])
  await as(u1)
  await db.query(
    "insert into merchant_category_map(household_id,merchant_name,category_id) values ($1,'KMART',$2)",
    [one.home, a]
  )

  const change = (transaction_id, category_id, expected_category_id = null, remember = false) => ({
    transaction_id,
    category_id,
    expected_category_id,
    remember,
  })
  const set = async (...changes) =>
    (await row('select connector_set_categories($1) r', [JSON.stringify(changes)])).r
  const note = (id, text, expected = null) =>
    db.query('select connector_set_note($1,$2,$3)', [id, text, expected])
  const tx = (id) =>
    row('select category_id, category_source, notes from transactions where id=$1', [id])
  const rule = (name) =>
    row('select category_id, is_manual from merchant_category_map where merchant_name=$1', [name])

  await assert.rejects(set(change(shop, a)), /Not a connector session/)
  await allow('connector_receipt_access')
  await allow('connector_budget_access')
  await as(u1, 'claude')
  for (const attempt of [() => set(change(shop, a)), () => note(shop, 'hi')])
    await assert.rejects(attempt(), /not turned on/, 'other permissions are not enough')
  await assert.rejects(allow('connector_transaction_access'), /read-only/)
  await as(u1)
  await allow('connector_transaction_access')
  await as(u1, 'claude')

  for (const [changes, error] of [
    [[change(shop, a), change(kmart, b, b)], /The category has changed/],
    [[change(shop, a), change(theirs, a)], /Transaction not found/],
    [[change(shop, a), change(removed, a)], /Transaction not found/],
    [[change(shop, a), change(kmart, two.cats[0], a)], /Category not found/],
    [[change(shop, a), change(kmart, null, a)], /Category not found/],
    [[change(shop, a), change(shop, b)], /Each transaction once/],
    [[change(shop, a), change(nameless, a, null, true)], /No shop name to remember/],
    [[], /Invalid changes/],
  ])
    await assert.rejects(set(...changes), error)
  assert.equal((await tx(shop)).category_id, null, 'one refusal changes nothing')
  assert.equal((await rows('select id from connector_changes')).length, 0)
  const twin = await (async () => {
    await as(u1)
    const id = await add(one.account, 'NEW SHOP')
    await as(u1, 'claude')
    return id
  })()
  await assert.rejects(
    set(change(shop, a, null, true), change(twin, b, null, true)),
    /Two categories for one shop/
  )

  const done = await set(
    change(shop, b, null, true),
    change(twin, b, null, true),
    change(kmart, b, a, true),
    change(nameless, c)
  )
  assert.equal(done.transactions.length, 4)
  assert.deepEqual(done.rules.map((r) => r.shop).sort(), ['KMART', 'NEW SHOP'])
  assert.deepEqual(await tx(kmart), { category_id: b, category_source: 'manual', notes: null })
  assert.deepEqual(await rule('KMART'), { category_id: b, is_manual: true })
  const sorted = await lastChange()
  assert.deepEqual(
    [sorted.household_id, sorted.user_id, sorted.client_id, sorted.summary],
    [one.home, u1, 'claude', '4 transactions sorted, 2 shops remembered']
  )
  assert.deepEqual(await set(change(kmart, b, b, true)), { transactions: [], rules: [] })
  assert.equal((await rows('select id from connector_changes')).length, 1, 'no change, no history')
  await assert.rejects(undo(sorted.id), /Not allowed/, 'an app cannot undo')

  await assert.rejects(note(shop, 'x', 'old'), /The note has changed/)
  for (const bad of ['', '   ', null, 'x'.repeat(501)])
    await assert.rejects(note(shop, bad), /Invalid note/)
  await assert.rejects(note(theirs, 'x'), /Transaction not found/)
  await note(shop, 'Volleyball')
  await note(shop, 'Netball', 'Volleyball')
  const netball = await lastChange()

  for (const flag of ['tide.connector_transaction', 'tide.connector_change'])
    for (const value of ['', 'on']) {
      await db.query('select set_config($1,$2,false)', [flag, value])
      for (const [sql, args] of [
        ['update transactions set amount_cents=1 where id=$1', [shop]],
        ['delete from transactions where id=$1', [shop]],
        ['select set_transaction_category($1,$2)', [shop, a]],
        ['update merchant_category_map set category_id=$1', [a]],
        ['delete from merchant_category_map', []],
        ['delete from connector_changes', []],
        ['delete from connector_transaction_access', []],
        ['truncate connector_changes', []],
        ["select record_connector_change($1,'note','x','{}')", [one.home]],
      ])
        await assert.rejects(db.query(sql, args), /read-only|permission denied/, sql)
    }
  await db.query("select log_mcp_call('set_transaction_categories','{}','ok',1,1)")

  await as(u2)
  await assert.rejects(undo(sorted.id), /Change not found/)
  assert.equal((await rows('select id from connector_changes')).length, 0)
  await as(u1)
  assert.deepEqual(await undo(netball.id), { restored: 1, kept: 0 })
  assert.equal((await tx(shop)).notes, 'Volleyball')
  await assert.rejects(undo(netball.id), /Change not found/, 'once only')

  await db.query('select set_transaction_category($1,$2)', [nameless, a])
  assert.deepEqual(await undo(sorted.id), { restored: 5, kept: 1 })
  assert.deepEqual(await tx(kmart), { category_id: a, category_source: 'map', notes: null })
  assert.equal((await tx(shop)).category_id, null)
  assert.equal((await tx(nameless)).category_id, a, 'a later change by a person stays')
  assert.deepEqual(await rule('KMART'), { category_id: a, is_manual: false })
  assert.equal(await rule('NEW SHOP'), undefined)

  const order = async (...merchants) => {
    await as(u1)
    const ids = []
    for (const m of merchants) ids.push(await add(one.account, m))
    await as(u1, 'claude')
    return ids.sort()
  }
  const [x, y] = await order('OVERLAP', 'OVERLAP')
  await set(change(x, a, null, true), change(y, a))
  const first = await lastChange()
  await set(change(x, b, a, true))
  const second = await lastChange()
  assert.equal(
    second.summary,
    'OVERLAP → ' +
      (await row('select name from categories where id=$1', [b])).name +
      ', shop remembered'
  )
  await as(u1)
  assert.deepEqual(await undo(first.id), { restored: 1, kept: 2 }, 'oldest first')
  assert.deepEqual(await undo(first.id), { restored: 0, kept: 2 })
  assert.deepEqual(await undo(second.id), { restored: 2, kept: 0 })
  assert.deepEqual(await undo(first.id), { restored: 2, kept: 0 }, 'the rest can go back later')
  assert.equal((await tx(x)).category_id, null)
  assert.equal(await rule('OVERLAP'), undefined)

  const [p, q] = await order('SAVED', 'SAVED')
  await as(u1)
  await db.query(
    "insert into merchant_category_map(household_id,merchant_name,category_id,is_manual) values ($1,'SAVED',$2,true)",
    [one.home, a]
  )
  await as(u1, 'claude')
  for (const [one_, two_] of [
    [a, b],
    [b, a],
  ])
    await assert.rejects(
      set(change(p, one_, null, true), change(q, two_, null, true)),
      /Two categories for one shop/,
      'also when one of them is already saved'
    )

  await as(u1, 'claude')
  await set(change(kmart, c, a, true))
  await as(u1)
  const moved = await lastChange()
  await db.query('delete from categories where id=$1', [a])
  assert.deepEqual(await undo(moved.id), { restored: 2, kept: 0 })
  assert.deepEqual(await tx(kmart), { category_id: null, category_source: null, notes: null })
  assert.equal(await rule('KMART'), undefined, 'a rule for a deleted category goes')

  await db.query('delete from connector_transaction_access')
  await as(u1, 'claude')
  await assert.rejects(note(kmart, 'x'), /not turned on/, 'turning it off takes effect at once')
})

test('an app corrects receipt lines only so that they still add up, and a person can undo it', async (t) => {
  const { db, rows, row, as, one, allow, undo, lastChange } = await setup(t)
  await db.exec('reset role')
  const receipt = async (total, reason, amounts) => {
    const id = (
      await row(
        "insert into receipts(household_id,created_by,photo_count,status,store,purchased_on,total_cents,review_reason) values ($1,$2,0,'ready','PB Tech','2027-01-02',$3,$4) returning id",
        [one.home, u1, total, reason]
      )
    ).id
    const lines = []
    for (const [n, cents] of amounts.entries())
      lines.push(
        (
          await row(
            "insert into receipt_items(receipt_id,position,raw_text,name,amount_cents,kind) values ($1,$2,'RAW',$3,$4,'other') returning id",
            [id, n + 1, `line ${n + 1}`, cents]
          )
        ).id
      )
    return { id, lines }
  }
  const gst = await receipt(2663, 'total', [869, 869, 578])
  const giftCard = await receipt(5000, null, [4000, 3000])
  const line = (r, n, old, cents, name = `line ${n}`) => ({
    line_id: r.lines[n - 1],
    old_name: `line ${n}`,
    old_amount_cents: old,
    name,
    amount_cents: cents,
  })
  const correct = (r, ...lines) =>
    db.query('select connector_correct_receipt($1,$2)', [r.id, JSON.stringify(lines)])
  const amounts = async (r) =>
    (
      await rows('select amount_cents from receipt_items where receipt_id=$1 order by position', [
        r.id,
      ])
    ).map((i) => i.amount_cents)
  const reason = async (r) =>
    (await row('select review_reason from receipts where id=$1', [r.id])).review_reason

  await as(u1)
  await allow('connector_transaction_access')
  await as(u1, 'claude')
  await assert.rejects(correct(gst, line(gst, 1, 869, 999)), /not turned on/)
  await as(u1)
  await allow('connector_receipt_access')
  await as(u1, 'claude')

  await assert.rejects(correct(gst, line(gst, 1, 869, 999)), /do not add up: 2446/)
  await assert.rejects(correct(gst, line(gst, 1, 800, 999)), /The receipt has changed/)
  await assert.rejects(correct(gst, line(giftCard, 1, 4000, 1)), /The receipt has changed/)
  await assert.rejects(correct(gst, line(gst, 1, 869, 869, ' ')), /Invalid receipt lines/)
  await assert.rejects(
    correct(gst, line(gst, 1, 869, 869, 'a'), { ...line(gst, 1, 869, 869, 'b'), old_name: 'a' }),
    /Invalid receipt lines/
  )
  assert.deepEqual(await amounts(gst), [869, 869, 578])

  await correct(gst, line(gst, 1, 869, 999), line(gst, 2, 869, 999), line(gst, 3, 578, 665))
  assert.deepEqual(await amounts(gst), [999, 999, 665])
  assert.equal(await reason(gst), null)
  const change = await lastChange()
  assert.equal(change.summary, 'PB Tech: 3 lines')

  await correct(giftCard, line(giftCard, 1, 4000, 4500), line(giftCard, 2, 3000, 2500, 'bread'))
  assert.deepEqual(await amounts(giftCard), [4500, 2500], 'the sum did not change')
  const split = await lastChange()
  await assert.rejects(
    db.query("update receipt_items set name='x' where receipt_id=$1", [gst.id]),
    /read-only|permission denied/
  )

  await as(u1)
  assert.deepEqual(await undo(change.id), { restored: 3, kept: 0 })
  assert.deepEqual(await amounts(gst), [869, 869, 578])
  assert.equal(await reason(gst), 'total')
  await db.exec('reset role')
  await db.query("update receipt_items set name='toast' where id=$1", [giftCard.lines[1]])
  await as(u1)
  assert.deepEqual(await undo(split.id), { restored: 0, kept: 2 }, 'whole, or not at all')
  assert.deepEqual(await amounts(giftCard), [4500, 2500])
})
