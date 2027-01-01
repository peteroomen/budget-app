const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync, readdirSync } = require('node:fs')
const { PGlite } = require('@electric-sql/pglite')

test('an app sets a cap only with permission, from its current value, and through one function', async (t) => {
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
  const row = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  const u1 = '11111111-1111-4111-8111-111111111111'
  const u2 = '22222222-2222-4222-8222-222222222222'
  const as = async (id, clientId = null) => {
    await db.exec('reset role')
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id])
    await db.query("select set_config('request.jwt.claims',$1,false)", [
      JSON.stringify(clientId ? { sub: id, client_id: clientId } : { sub: id }),
    ])
    await db.exec('set role authenticated')
  }
  const expense = async () =>
    (await row("select id from categories where type='expense' order by name limit 1")).id
  const set = (category, cents, expected) =>
    db.query('select connector_set_budget_cap($1,$2,$3)', [category, cents, expected])
  const cap = async (category) =>
    (await row('select amount_cents from budgets where category_id=$1', [category]))?.amount_cents
  const allow = (user, client) =>
    db.query('insert into connector_budget_access(user_id,client_id) values ($1,$2)', [
      user,
      client,
    ])

  await db.query('insert into auth.users(id,email) values ($1,$2),($3,$4)', [
    u1,
    'one@example.test',
    u2,
    'two@example.test',
  ])
  await as(u2)
  const two = (await row("select create_household('Two') id")).id
  const theirs = await expense()
  await as(u1)
  const one = (await row("select create_household('One') id")).id
  const category = await expense()
  const incomeCategory = (await row("select id from categories where type='income' limit 1")).id
  await db.query('insert into budgets(household_id,category_id,amount_cents) values ($1,$2,5000)', [
    one,
    category,
  ])
  await assert.rejects(set(category, 15000, 5000), /Not a connector session/)

  const off = /not turned on/
  await db.query("insert into connector_receipt_access(user_id,client_id) values ($1,'claude')", [
    u1,
  ])
  await as(u1, 'claude')
  await assert.rejects(set(category, 15000, 5000), off, 'receipts permission is not enough')
  await assert.rejects(allow(u1, 'claude'), /read-only/, 'an app cannot allow itself')
  await as(u1)
  await allow(u1, 'another app')
  await as(u1, 'claude')
  await assert.rejects(set(category, 15000, 5000), off, 'permission is for one app')
  await as(u1)
  await allow(u1, 'claude')

  await as(u1, 'claude')
  for (const expected of [4000, null])
    await assert.rejects(set(category, 15000, expected), /The cap has changed/)
  for (const cents of [0, -1, null, 100000001])
    await assert.rejects(set(category, cents, 5000), /Invalid cap/)
  for (const wrong of [theirs, incomeCategory])
    await assert.rejects(set(wrong, 15000, null), /Category not found/)
  assert.equal(await cap(category), 5000)

  await set(category, 15000, 5000)
  await set(category, 15000, 15000)
  assert.equal(await cap(category), 15000)
  const log = (await db.query('select * from connector_budget_changes')).rows
  assert.equal(log.length, 1, 'setting the same cap again is not a change')
  assert.deepEqual(
    [log[0].household_id, log[0].user_id, log[0].client_id, log[0].old_cents, log[0].new_cents],
    [one, u1, 'claude', 5000, 15000]
  )
  const uncapped = (
    await row("select id from categories where type='expense' order by name offset 1 limit 1")
  ).id
  await set(uncapped, 2000, null)
  assert.equal(await cap(uncapped), 2000)

  for (const flag of ['', 'on'])
    for (const name of ['tide.connector_budget', 'tide.connector_receipt']) {
      await db.query('select set_config($1,$2,false)', [name, flag])
      for (const [sql, args] of [
        ['update budgets set amount_cents=1 where category_id=$1', [category]],
        ['delete from budgets where category_id=$1', [category]],
        [
          'insert into budgets(household_id,category_id,amount_cents) values ($1,$2,1) on conflict (household_id,category_id) do update set amount_cents=1',
          [one, category],
        ],
        ['truncate budgets', []],
        ['delete from connector_budget_changes', []],
        ['update connector_budget_changes set old_cents=1', []],
        ['delete from connector_budget_access', []],
      ])
        await assert.rejects(db.query(sql, args), /read-only|permission denied/, sql)
    }
  assert.equal(await cap(category), 15000)
  await db.query("select log_mcp_call('set_budget_cap','{}','ok',1,1)")

  await as(u1)
  await db.query('update budgets set amount_cents=5000 where category_id=$1', [category])
  await db.query('delete from connector_budget_access')
  await as(u1, 'claude')
  await assert.rejects(set(category, 15000, 5000), off, 'turning it off takes effect at once')

  await as(u2)
  assert.equal((await row('select count(*)::int n from connector_budget_changes')).n, 0)
  assert.notEqual(two, one)
})
