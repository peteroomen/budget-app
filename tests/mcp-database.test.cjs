const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync, readdirSync } = require('node:fs')
const { PGlite } = require('@electric-sql/pglite')

test('connector tokens read but never write; audit log and archived caps are household-scoped', async (t) => {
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
  const as = async (id, clientId = null) => {
    await db.exec('reset role')
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id])
    await db.query("select set_config('request.jwt.claims',$1,false)", [
      JSON.stringify(clientId ? { sub: id, client_id: clientId } : { sub: id }),
    ])
    await db.exec('set role authenticated')
  }
  await db.query('insert into auth.users(id,email) values ($1,$2),($3,$4)', [
    user,
    'one@example.test',
    other,
    'two@example.test',
  ])
  await as(user)
  const household = (await value("select create_household('One') id")).id
  const account = (
    await value(
      "insert into accounts(household_id,name,type) values ($1,'ANZ','spending') returning id",
      [household]
    )
  ).id
  const category = (await value("select id from categories where type='expense' limit 1")).id
  const tx = (
    await value(
      "insert into transactions(account_id,date,amount_cents,description,category_id) values ($1,'2026-11-02',-100,'SHOP',$2) returning id",
      [account, category]
    )
  ).id
  await as(other)
  const otherHousehold = (await value("select create_household('Two') id")).id

  // Connector session: reads work.
  await as(user, 'claude-client')
  const snap = (await value("select financial_snapshot('2026-11-01','2026-11-30') s")).s
  assert.equal(snap.transactions.length, 1)

  // Every write path is refused: direct DML, RLS-allowed writes, definer RPCs and truncate.
  for (const [sql, args] of [
    ["insert into accounts(household_id,name,type) values ($1,'X','spending')", [household]],
    ['update transactions set notes=$1 where id=$2', ['hi', tx]],
    ['delete from transactions where id=$1', [tx]],
    ["update categories set name='Renamed' where id=$1", [category]],
    [
      "insert into account_balances(account_id,as_of,as_of_date,balance_cents,source,created_by) values ($1,now(),'2026-11-30',1,'manual',$2)",
      [account, user],
    ],
    ['select set_transaction_category($1,null)', [tx]],
    ["select create_household('Sneaky')", []],
    ['truncate merchant_category_map', []],
  ])
    await assert.rejects(db.query(sql, args), /read-only/, sql)
  await as(user)
  assert.equal((await value('select count(*)::int n from transactions')).n, 1)
  assert.equal((await value('select notes from transactions where id=$1', [tx])).notes, null)

  // A normal app session keeps writing.
  await db.query('update transactions set notes=$1 where id=$2', ['ok', tx])
  assert.equal((await value('select notes from transactions where id=$1', [tx])).notes, 'ok')

  // Audit log: only connector sessions append, about themselves, with validated input.
  await assert.rejects(db.query("select log_mcp_call('list_categories','{}',null,1,1)"))
  await as(user, 'claude-client')
  await db.query("select log_mcp_call('get_budget_vs_actual','{\"month\":\"2026-11\"}','ok',12,34)")
  await assert.rejects(db.query("select log_mcp_call('drop_everything','{}','ok',0,0)"))
  await assert.rejects(db.query("select log_mcp_call('list_categories','[]','ok',0,0)"))
  await assert.rejects(
    db.query("select log_mcp_call('list_categories',$1,'ok',0,0)", [
      JSON.stringify({ q: 'x'.repeat(5000) }),
    ])
  )
  await assert.rejects(
    db.query(
      "insert into mcp_call_log(household_id,client_id,tool,status) values ($1,'c','list_categories','ok')",
      [household]
    )
  )
  const log = await value('select * from mcp_call_log')
  assert.equal(log.household_id, household)
  assert.equal(log.user_id, user)
  assert.equal(log.client_id, 'claude-client')
  assert.equal(log.row_count, 12)
  await as(other)
  assert.equal((await value('select count(*)::int n from mcp_call_log')).n, 0)

  // Archived monthly caps: own household only.
  await db.exec('reset role')
  await db.query(
    "insert into archive.budgets_monthly(id,household_id,category_id,month,amount_cents,created_at,updated_at) values (gen_random_uuid(),$1,$2,'2026-07',50000,now(),now()),(gen_random_uuid(),$3,$2,'2026-07',99,now(),now())",
    [household, category, otherHousehold]
  )
  await as(user, 'claude-client')
  const caps = (await db.query("select * from archived_budget_caps('2026-07')")).rows
  assert.deepEqual(caps, [{ category_id: category, amount_cents: 50000 }])
  assert.equal((await db.query("select * from archived_budget_caps('2026-08')")).rows.length, 0)
  await assert.rejects(db.query("select * from archived_budget_caps('July')"))
  await assert.rejects(db.query('select * from archive.budgets_monthly'))

  // Guard coverage: a future table without the trigger fails this test.
  await db.exec('reset role')
  const missing = (
    await db.query(`
      select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind in ('r','p') and c.relname <> 'mcp_call_log'
        and (not exists (select 1 from pg_trigger g where g.tgrelid=c.oid and g.tgname='oauth_read_only')
          or not exists (select 1 from pg_trigger g where g.tgrelid=c.oid and g.tgname='oauth_read_only_truncate'))`)
  ).rows.map((r) => r.relname)
  assert.deepEqual(missing, [], `public tables without the OAuth read-only trigger: ${missing}`)
})
