const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync, readdirSync } = require('node:fs')
const { PGlite } = require('@electric-sql/pglite')

test('push schema: subscription RLS and event dedupe', async (t) => {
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
  await asUser(other)
  const foreign = (await value("select create_household('Two') id")).id

  await t.test('a user manages only their own subscriptions', async () => {
    await asUser()
    await db.query(
      "insert into push_subscriptions(user_id,household_id,endpoint,p256dh,auth) values ($1,$2,'https://push/e1','p','a')",
      [user, household]
    )
    assert.equal((await db.query('select * from push_subscriptions')).rows.length, 1)
    await db.query("delete from push_subscriptions where endpoint='https://push/e1'")
    assert.equal((await db.query('select * from push_subscriptions')).rows.length, 0)
  })

  await t.test('a user cannot subscribe for a household they do not belong to', async () => {
    await asUser(other)
    await assert.rejects(
      db.query(
        "insert into push_subscriptions(user_id,household_id,endpoint,p256dh,auth) values ($1,$2,'https://push/e2','p','a')",
        [other, household]
      ),
      /row-level security/
    )
    // and cannot forge another user's id
    await assert.rejects(
      db.query(
        "insert into push_subscriptions(user_id,household_id,endpoint,p256dh,auth) values ($1,$2,'https://push/e3','p','a')",
        [user, foreign]
      ),
      /row-level security/
    )
  })

  await t.test('a user cannot see another user subscriptions', async () => {
    await asUser()
    await db.query(
      "insert into push_subscriptions(user_id,household_id,endpoint,p256dh,auth) values ($1,$2,'https://push/mine','p','a')",
      [user, household]
    )
    await asUser(other)
    assert.equal((await db.query('select * from push_subscriptions')).rows.length, 0)
  })

  await t.test('re-saving an endpoint updates only the owner row', async () => {
    const upsert = (id, hh) =>
      db.query(
        "insert into push_subscriptions(user_id,household_id,endpoint,p256dh,auth) values ($1,$2,'https://push/mine','p2','a2') on conflict (endpoint) do update set p256dh=excluded.p256dh, auth=excluded.auth, failed_at=null",
        [id, hh]
      )
    await asUser()
    await upsert(user, household)
    assert.equal((await value("select p256dh from push_subscriptions where endpoint='https://push/mine'")).p256dh, 'p2')
    await asUser(other)
    await assert.rejects(upsert(other, foreign), /row-level security/)
  })

  await t.test('notification events are service-only and unique per key', async () => {
    await asUser()
    await assert.rejects(
      db.query(
        "insert into notification_events(household_id,type,subject_key,period_key) values ($1,'cap_80','c1','2026-12')",
        [household]
      ),
      /row-level security/
    )
    await service()
    await db.query(
      "insert into notification_events(household_id,type,subject_key,period_key) values ($1,'cap_80','c1','2026-12')",
      [household]
    )
    await assert.rejects(
      db.query(
        "insert into notification_events(household_id,type,subject_key,period_key) values ($1,'cap_80','c1','2026-12')",
        [household]
      ),
      /unique|duplicate/
    )
    await db.query(
      "insert into notification_events(household_id,type,subject_key,period_key) values ($1,'cap_80','c1','2026-12') on conflict do nothing",
      [household]
    )
    assert.equal(
      (await value("select count(*)::int n from notification_events where subject_key='c1'")).n,
      1
    )
  })
})
