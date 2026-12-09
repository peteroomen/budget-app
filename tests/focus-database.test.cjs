const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync, readdirSync } = require('node:fs')
const { PGlite } = require('@electric-sql/pglite')

test('focus goals: household RLS, one active goal, versioned targets and read-only connector', async (t) => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key,email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema public,auth to anon,authenticated,service_role;
    grant execute on function auth.uid() to authenticated, anon;
    alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
  `)
  for (const file of readdirSync('supabase/migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort())
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
  const value = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  const rows = async (sql, args = []) => (await db.query(sql, args)).rows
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
  await db.query('insert into auth.users(id,email) values ($1,$2),($3,$4)', [
    u1,
    'one@example.test',
    u2,
    'two@example.test',
  ])
  const today = (await value("select (now() at time zone 'Pacific/Auckland')::date::text d")).d
  const daysFrom = async (n) => (await value('select ($1::date + $2::int)::text d', [today, n])).d

  await as(u2)
  const h2 = (await value("select create_household('Two') id")).id
  const otherGroceries = (await value("select id from categories where name='Groceries'")).id
  await as(u1)
  const h1 = (await value("select create_household('One') id")).id
  const groceries = (await value("select id from categories where name='Groceries'")).id
  const shopping = (await value("select id from categories where name='Shopping'")).id
  const income = (await value("select id from categories where name='Income'")).id
  const dining = (
    await value("select id from categories where type='expense' and name like 'Dining%'")
  ).id

  const insert = (household, category, started, createdBy = u1, target = 260000) =>
    db.query(
      `insert into focus_goals(household_id,category_id,baseline_cents,baseline_months,target_cents,style,started_on,created_by)
       values ($1,$2,306800,'{2026-05,2026-06}',$3,'lumpy',$4,$5) returning *`,
      [household, category, target, started, createdBy]
    )

  // A goal that started 40 days ago, so a target change has history to keep.
  const started = await daysFrom(-40)
  const v1 = (await insert(h1, groceries, started)).rows[0]
  assert.equal(v1.ended_on, null)
  assert.deepEqual(v1.baseline_months, ['2026-05', '2026-06'])

  // One active goal per category.
  await assert.rejects(insert(h1, groceries, today), /focus_goals_one_active|duplicate/)
  // Expense categories in this household only.
  await assert.rejects(insert(h1, income, today), /expense category/)
  await assert.rejects(insert(h1, otherGroceries, today), /expense category|row-level/)
  // RLS: no writing into another household or as another user.
  await assert.rejects(insert(h2, otherGroceries, today), /row-level security/)
  await assert.rejects(insert(h1, shopping, today, u2), /row-level security/)
  // Checks: positive cents, valid months and style, end not before start.
  await assert.rejects(
    db.query(
      "insert into focus_goals(household_id,category_id,baseline_cents,target_cents,style,started_on,created_by) values ($1,$2,0,100,'lumpy',$3,$4)",
      [h1, shopping, today, u1]
    )
  )
  await assert.rejects(
    db.query(
      "insert into focus_goals(household_id,category_id,baseline_cents,baseline_months,target_cents,style,started_on,created_by) values ($1,$2,100,'{May}',100,'lumpy',$3,$4)",
      [h1, shopping, today, u1]
    )
  )
  await assert.rejects(
    db.query(
      "insert into focus_goals(household_id,category_id,baseline_cents,target_cents,style,started_on,created_by) values ($1,$2,100,100,'weekly',$3,$4)",
      [h1, shopping, today, u1]
    )
  )
  await assert.rejects(
    db.query(
      "insert into focus_goals(household_id,category_id,baseline_cents,target_cents,style,started_on,ended_on,created_by) values ($1,$2,100,100,'one_off',$3,$4,$5)",
      [h1, shopping, today, await daysFrom(-1), u1]
    )
  )

  // A started goal's target changes only through update_focus_target, which versions it.
  await assert.rejects(
    db.query('update focus_goals set target_cents=1 where id=$1', [v1.id]),
    /update_focus_target/
  )
  await assert.rejects(
    db.query('update focus_goals set baseline_cents=1 where id=$1', [v1.id]),
    /Only the end date or target/
  )
  const v2 = await value('select * from update_focus_target($1, 240000)', [v1.id])
  assert.notEqual(v2.id, v1.id)
  assert.equal(v2.started_on.toISOString().slice(0, 10), today)
  assert.equal(v2.target_cents, 240000)
  assert.equal(v2.baseline_cents, 306800)
  assert.equal(v2.style, 'lumpy')
  assert.equal(v2.created_by, u1)
  const history = await rows(
    'select target_cents, started_on::text s, ended_on::text e from focus_goals where category_id=$1 order by started_on',
    [groceries]
  )
  assert.deepEqual(history, [
    { target_cents: 260000, s: started, e: today },
    { target_cents: 240000, s: today, e: null },
  ])
  // A past date reads the old row; today reads the new one.
  const onDate = async (d) =>
    (
      await value(
        'select target_cents from focus_goals where category_id=$1 and started_on <= $2::date and (ended_on is null or $2::date < ended_on)',
        [groceries, d]
      )
    ).target_cents
  assert.equal(await onDate(await daysFrom(-1)), 260000)
  assert.equal(await onDate(today), 240000)
  // Ended rows are frozen; the old row cannot be revived.
  await assert.rejects(
    db.query('update focus_goals set ended_on=null where id=$1', [v1.id]),
    /ended focus goal cannot change/
  )
  await assert.rejects(db.query('select update_focus_target($1, 1000)', [v1.id]), /No active/)

  // A goal starting next month has no history: its target changes in place.
  const future = (await insert(h1, shopping, await daysFrom(30), u1, 100000)).rows[0]
  const same = await value('select * from update_focus_target($1, 90000)', [future.id])
  assert.equal(same.id, future.id)
  assert.equal(same.target_cents, 90000)
  assert.equal(
    (await value('select count(*)::int n from focus_goals where category_id=$1', [shopping])).n,
    1
  )

  // Ending sets ended_on; no deletes at all.
  await db.query('update focus_goals set ended_on=$2 where id=$1', [v2.id, today])
  await assert.rejects(
    db.query('delete from focus_goals where id=$1', [v1.id]),
    /permission denied/
  )
  assert.equal((await value('select count(*)::int n from focus_goals')).n, 3)
  // With the old goal ended, the category can get a new active goal.
  await insert(h1, groceries, today)

  // The other household sees nothing and cannot change anything.
  await as(u2)
  assert.equal((await value('select count(*)::int n from focus_goals')).n, 0)
  await assert.rejects(db.query('select update_focus_target($1, 1000)', [future.id]), /No active/)
  assert.equal(
    (await rows('update focus_goals set ended_on=$2 where id=$1 returning id', [future.id, today]))
      .length,
    0
  )

  // Connector (OAuth client) tokens read but never write (ADR 010).
  await as(u1, 'claude-client')
  assert.equal((await value('select count(*)::int n from focus_goals')).n, 4)
  const active = (
    await value('select id from focus_goals where category_id=$1 and ended_on is null', [groceries])
  ).id
  for (const [sql, args] of [
    ['update focus_goals set ended_on=$2 where id=$1', [active, today]],
    ['select update_focus_target($1, 1000)', [active]],
  ])
    await assert.rejects(db.query(sql, args), /read-only/, sql)
  // Clients have no TRUNCATE grant at all; the statement trigger backs that up (ADR 010).
  await assert.rejects(db.query('truncate focus_goals'), /permission denied|read-only/)
  await db.exec('reset role')
  assert.deepEqual(
    (
      await rows(
        "select tgname from pg_trigger where tgrelid='public.focus_goals'::regclass and tgname like 'oauth_read_only%' order by 1"
      )
    ).map((r) => r.tgname),
    ['oauth_read_only', 'oauth_read_only_truncate']
  )
  await as(u1, 'claude-client')
  await assert.rejects(insert(h1, dining, today), /read-only/)
  await as(u1)
  assert.equal(
    (await value('select ended_on from focus_goals where id=$1', [active])).ended_on,
    null
  )
})
