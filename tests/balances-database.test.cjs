const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync, readdirSync } = require('node:fs')
const { PGlite } = require('@electric-sql/pglite')

test('account balances: household isolation, manual-only client writes, service-only bank rows', async (t) => {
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
    await value(
      "insert into accounts(household_id,name,type) values ($1,'ANZ','spending') returning id",
      [household]
    )
  ).id
  await asUser(other)
  await value("select create_household('Two') id")
  const manual = (date, cents, by = user, acct = account, source = 'manual') =>
    db.query(
      `insert into account_balances(account_id,as_of,as_of_date,balance_cents,source,created_by)
       values ($1,$2,$3,$4,$5,$6) returning id`,
      [acct, `${date}T10:59:59Z`, date, cents, source, by]
    )

  await asUser()
  const own = (await manual('2026-07-31', 123456)).rows[0].id
  await assert.rejects(manual('2026-07-31', 1)) // one manual row per account and day
  await assert.rejects(manual('2026-08-31', 1, other)) // created_by must be the caller
  await assert.rejects(manual('2026-08-31', 1, user, account, 'akahu')) // bank rows are service-only
  await assert.rejects(
    db.query('update account_balances set source=$1 where id=$2', ['akahu', own])
  )
  await assert.rejects(db.query('select record_bank_balance(gen_random_uuid(),now(),1,null)'))

  await asUser(other)
  assert.equal((await value('select count(*)::int n from account_balances')).n, 0)
  await assert.rejects(manual('2026-08-31', 1, other)) // not their account
  assert.equal(
    (await db.query('delete from account_balances where id=$1 returning id', [own])).rows.length,
    0
  )

  await service()
  const link = (
    await value("select link_bank_account($1,$2,$3,'user_one','acc_one','ANZ',$4) id", [
      user,
      household,
      account,
      '2026-12-01',
    ])
  ).id
  const record = (asOf, cents, available = null) =>
    db.query('select record_bank_balance($1,$2,$3,$4)', [link, asOf, cents, available])
  await record('2026-12-07T20:00:00Z', 5000, 4000) // 9am 8 Dec NZDT
  await record('2026-12-08T01:00:00Z', 6000, 6000) // later the same NZ day: replaces
  await record('2026-12-07T19:00:00Z', 1, 1) // older reading the same day: ignored
  await assert.rejects(record(new Date(Date.now() + 7200000).toISOString(), 1))
  const bank = await value(
    "select as_of_date::text as nz_day, balance_cents, available_cents from account_balances where source='akahu'"
  )
  assert.equal(bank.nz_day, '2026-12-08')
  assert.equal(Number(bank.balance_cents), 6000)
  assert.equal(Number(bank.available_cents), 6000)

  await asUser()
  assert.equal((await value('select count(*)::int n from account_balances')).n, 2)
  assert.equal(
    (await db.query("delete from account_balances where source='akahu' returning id")).rows.length,
    0
  )
  assert.equal(
    (await db.query('delete from account_balances where id=$1 returning id', [own])).rows.length,
    1
  )
})
