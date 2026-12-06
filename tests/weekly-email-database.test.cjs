const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync, readdirSync } = require('node:fs')
const { PGlite } = require('@electric-sql/pglite')

test('weekly email schema: snapshot scope, prefs RLS, send-log dedupe', async (t) => {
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

  const value = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  const user = '11111111-1111-4111-8111-111111111111'
  const other = '22222222-2222-4222-8222-222222222222'
  const asUser = async (id = user) => {
    await db.exec('reset role')
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id])
    await db.exec('set role authenticated')
  }
  const service = () => db.exec('reset role; set role service_role')

  await db.query('insert into auth.users(id,email) values ($1,$2),($3,$4)', [
    user,
    'one@example.test',
    other,
    'two@example.test',
  ])

  await asUser()
  const household = (await value("select create_household('One') id")).id
  const account = (
    await value("insert into accounts(household_id,name,type) values ($1,'ANZ','spending') returning id", [
      household,
    ])
  ).id
  await asUser(other)
  await value("select create_household('Two') id")

  await service()
  const expenseCat = (
    await value("select id from categories where household_id=$1 and type='expense' limit 1", [household])
  ).id
  await db.query('insert into budgets(household_id,category_id,amount_cents) values ($1,$2,20000)', [
    household,
    expenseCat,
  ])
  await db.query(
    "insert into transactions(account_id,date,amount_cents,description,category_id) values ($1,'2026-12-05',-25000,'KEEP',$2)",
    [account, expenseCat]
  )
  await db.query(
    "insert into transactions(account_id,date,amount_cents,description,bank_removed_at) values ($1,'2026-12-06',-5000,'REMOVED',now())",
    [account]
  )
  await db.query(
    "insert into transactions(account_id,date,amount_cents,description) values ($1,'2026-10-01',-9999,'OUTOFRANGE')",
    [account]
  )

  await t.test('service role gets a household-scoped, bank-aware snapshot', async () => {
    const snap = (
      await value("select public.household_financial_snapshot($1,'2026-11-01','2026-12-31') r", [household])
    ).r
    assert.equal(snap.transactions.length, 1)
    assert.equal(snap.transactions[0].description, 'KEEP')
    assert.deepEqual(snap.bankLinks, [])
    assert.equal(snap.household.id, household)
    assert.equal(snap.budgets.length, 1)
  })

  await t.test('authenticated cannot execute the service-only snapshot', async () => {
    await asUser()
    await assert.rejects(
      db.query("select public.household_financial_snapshot($1,'2026-11-01','2026-12-31')", [household]),
      /permission denied/
    )
    await service()
  })

  await t.test('a member manages only their own email pref row', async () => {
    await asUser()
    await db.query('insert into email_prefs(household_id,user_id) values ($1,$2)', [household, user])
    await db.query('update email_prefs set weekly_opt_in=false where user_id=$1', [user])
    assert.equal(
      (await value('select weekly_opt_in from email_prefs where user_id=$1', [user])).weekly_opt_in,
      false
    )

    await asUser(other)
    assert.equal((await db.query('select * from email_prefs')).rows.length, 0)
    await assert.rejects(
      db.query('insert into email_prefs(household_id,user_id) values ($1,$2)', [household, other]),
      /row-level security/
    )
  })

  await t.test('send log is unique per household, kind and week; upsert updates', async () => {
    await service()
    await db.query(
      "insert into email_send_log(household_id,kind,period_key,status) values ($1,'weekly','2026-W51','sent')",
      [household]
    )
    await assert.rejects(
      db.query(
        "insert into email_send_log(household_id,kind,period_key,status) values ($1,'weekly','2026-W51','sent')",
        [household]
      ),
      /unique|duplicate/
    )
    await db.query(
      "insert into email_send_log(household_id,kind,period_key,status) values ($1,'weekly','2026-W51','partial') on conflict (household_id,kind,period_key) do update set status=excluded.status",
      [household]
    )
    assert.equal(
      (await value("select status from email_send_log where household_id=$1 and period_key='2026-W51'", [household]))
        .status,
      'partial'
    )
  })
})
