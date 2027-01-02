const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync, readdirSync, statSync } = require('node:fs')
const path = require('node:path')
const { TOOLS } = require('../src/lib/mcp/tools/index.ts')
const { runTool, createMcpServer } = require('../src/lib/mcp/server.ts')
const { dashboardFromSnapshot } = require('../src/lib/finance/dashboard-calc.ts')
const { budgetsWithActuals } = require('../src/lib/finance/budget-calc.ts')

const TODAY = '2026-12-08'
const cat = (id, name, type) => ({ id, name, type, color: null, household_id: 'h' })
const groceries = cat('c-groc', 'Groceries', 'expense')
const subs = cat('c-subs', 'Subscriptions', 'expense')
const dining = cat('c-dine', 'Dining & Takeaways', 'expense')
const income = cat('c-inc', 'Income', 'income')
const saving = cat('c-save', 'Savings Transfer', 'transfer')
const categories = [groceries, subs, dining, income, saving]
let n = 0
const tx = (date, amount, category, merchant, extra = {}) => ({
  id: `t${++n}`,
  account_id: 'acc-s',
  date,
  amount_cents: amount,
  merchant_name: merchant,
  description: `${merchant} RAW`,
  notes: null,
  category_id: category?.id ?? null,
  category: category ? { name: category.name, color: null, type: category.type } : null,
  is_recurring: false,
  source: 'csv',
  ...extra,
})
const d = (m, day) => `${m}-${String(day).padStart(2, '0')}`
const transactions = []
for (const m of ['2026-06', '2026-08', '2026-10', '2026-11']) {
  for (let day = 1; day <= 29; day += 2)
    transactions.push(tx(d(m, day), -6000, groceries, 'COUNTDOWN'))
  transactions.push(tx(d(m, 15), 500000, income, 'EMPLOYER'))
  transactions.push(tx(d(m, 16), -100000, saving, 'TFR TO SAVINGS'))
  transactions.push(tx(d(m, 5), -2299, subs, 'NETFLIX', { is_recurring: true }))
}
transactions.push(
  tx('2026-07-01', -6000, groceries, 'COUNTDOWN'),
  tx('2026-07-02', -6000, groceries, 'COUNTDOWN')
)
transactions.push(
  tx('2026-11-20', -45000, groceries, 'COSTCO', { notes: 'Christmas shop' }),
  tx('2026-11-21', 2000, groceries, 'COUNTDOWN'),
  tx('2026-11-22', 1000, null, 'MYSTERY CREDIT'),
  tx('2026-11-23', -700, null, 'MYSTERY DEBIT')
)
for (let day = 1; day <= 3; day++)
  transactions.push(tx(d('2026-12', day), -6000, groceries, 'COUNTDOWN'))
const accounts = [
  { id: 'acc-s', name: 'Shared Spending', type: 'spending', institution: 'ANZ', currency: 'NZD' },
  { id: 'acc-v', name: 'Savings', type: 'saving', institution: 'ANZ', currency: 'NZD' },
]
const budgets = [{ id: 'b1', household_id: 'h', category_id: 'c-groc', amount_cents: 120000 }]
const household = { id: 'h', name: 'Home', expected_monthly_income_cents: 500000 }
/** Focus goal rows; empty except in the focus tests, which reset it. */
let focusRows = []
const data = {
  calls: [],
  async snapshot(from, to) {
    this.calls.push(['snapshot', from, to])
    return {
      household,
      categories,
      budgets,
      bankLinks: [],
      transactions: transactions.filter((t) => t.date >= from && t.date <= to),
    }
  },
  async accounts() {
    return accounts
  },
  async imports() {
    return [
      {
        account_id: 'acc-s',
        imported_at: '2026-12-04T00:00:00Z',
        file_type: 'csv',
        imported_count: 20,
      },
    ]
  },
  async balances() {
    return [
      {
        id: 'p1',
        account_id: 'acc-s',
        as_of: '2026-10-31T10:59:59Z',
        as_of_date: '2026-10-31',
        balance_cents: 1000000,
        available_cents: null,
        source: 'manual',
        note: null,
      },
      {
        id: 'p2',
        account_id: 'acc-s',
        as_of: '2026-11-30T10:59:59Z',
        as_of_date: '2026-11-30',
        balance_cents: 1000000,
        available_cents: null,
        source: 'manual',
        note: null,
      },
    ]
  },
  async dataStart() {
    return transactions.map((t) => t.date).sort()[0]
  },
  async archivedCaps(month) {
    return new Map(month === '2026-07' ? [['c-groc', 100000]] : [])
  },
  async focusGoals() {
    return focusRows
  },
  saved: null,
  async receipts() {
    return this.saved ? [this.saved] : []
  },
  async receipt(id) {
    return this.saved?.id === id ? this.saved : null
  },
  outcome: null,
  async addReceipt(read, different) {
    this.calls.push(['add', different])
    const outcome = this.outcome ?? (this.saved ? 'already_saved' : 'saved')
    this.saved ??= {
      ...read,
      id: RECEIPT,
      status: 'ready',
      transaction_id: null,
      match_source: null,
      created_at: '2026-12-08T00:00:00Z',
      read_started_at: '2026-12-08T00:00:00Z',
      transaction: null,
      suggestions: [],
    }
    return { id: RECEIPT, outcome }
  },
  async linkReceipt(id, transactionId) {
    this.calls.push(['link', id, transactionId])
  },
  async setBudgetCap(...args) {
    this.calls.push(['cap', ...args])
  },
  async shopRules() {
    return new Map([['MYSTERY DEBIT', 'c-subs']])
  },
  async setCategories(changes) {
    this.calls.push(['categories', changes])
    return {
      transactions: changes.map((c) => ({
        transaction_id: c.transaction_id,
        shop: 'KMART',
        old_category_id: c.expected_category_id,
        new_category_id: c.category_id,
      })),
      rules: [{ shop: 'KMART', old_category_id: null, new_category_id: changes[0].category_id }],
    }
  },
  async setNote(...args) {
    this.calls.push(['note', ...args])
  },
  async correctReceipt(...args) {
    this.calls.push(['correct', ...args])
  },
}
const WRITERS = [
  'save_receipt',
  'file_receipt',
  'set_budget_cap',
  'set_transaction_categories',
  'set_transaction_note',
  'correct_receipt',
]
const RECEIPT = '33333333-3333-4333-8333-333333333333'
const logs = []
const log = async (...args) => {
  logs.push(args)
}
const tool = (name) => TOOLS.find((t) => t.name === name)
const call = async (name, args = {}) => {
  const res = await runTool(tool(name), args, data, TODAY, log)
  return { ...JSON.parse(res.content[0].text), isError: res.isError === true }
}

test('tool names match the audit-log allowlist, and only the known tools write', () => {
  const migration = readFileSync(
    'supabase/migrations/20270104000000_connector_corrections.sql',
    'utf8'
  )
  assert.equal(TOOLS.length, 17)
  assert.deepEqual(
    TOOLS.filter((t) => t.writes).map((t) => t.name),
    WRITERS
  )
  for (const t of TOOLS) assert.ok(migration.includes(`'${t.name}'`), t.name)
})

test('groceries last month: over cap, Costco flagged as a one-off, baseline skips the missing month', async () => {
  const r = await call('get_category_detail', { category: 'groceries', month: '2026-11' })
  assert.equal(r.actual_cents, 15 * 6000 + 45000 - 2000)
  assert.equal(r.cap.cap_cents, 120000)
  assert.equal(r.cap.over, true)
  assert.deepEqual(
    r.one_offs.items.map((i) => [i.merchant, i.note]),
    [['COSTCO', 'Christmas shop']]
  )
  assert.equal(r.excluding_one_offs_cents, r.actual_cents - 45000)
  // July is partial (statement stops on the 2nd) and September is missing: neither is a baseline.
  assert.deepEqual(r.baseline.months_used, ['2026-06', '2026-08', '2026-10'])
  assert.equal(r.merchants[0].merchant, 'COUNTDOWN')
  assert.deepEqual(r.baseline.skipped_months, ['2026-05', '2026-07', '2026-09'])
  assert.equal(r.baseline.average_cents, 90000)
  assert.equal(r.coverage.complete, true)
})

test('archived monthly caps before September; a missing archived cap is labelled, not guessed', async () => {
  const july = await call('get_budget_vs_actual', { month: '2026-07' })
  const g = july.categories.find((c) => c.category === 'Groceries')
  assert.equal(g.cap_source, 'archived_monthly')
  assert.equal(g.archived_cap_cents, 100000)
  assert.equal(g.remaining_cents, 100000 - 12000)
  const aug = (await call('get_budget_vs_actual', { month: '2026-08' })).categories.find(
    (c) => c.category === 'Groceries'
  )
  assert.equal(aug.archived_cap_cents, null)
  assert.match(aug.cap_note, /not recorded/)
  const nov = await call('get_budget_vs_actual', { month: '2026-11' })
  assert.equal(nov.categories.find((c) => c.category === 'Groceries').cap_source, 'standing')
  assert.equal(nov.totals.uncategorised_spend_cents, 700)
  const dec = await call('get_budget_vs_actual', { month: '2026-12' })
  assert.equal(dec.status, 'in_progress')
  assert.ok('pace_cents' in dec.categories.find((c) => c.category === 'Groceries'))
})

test('figures match the app’s own calculators', async () => {
  const snap = await data.snapshot('2026-11-01', '2026-11-30')
  const overview = await call('get_financial_overview', {
    from_month: '2026-06',
    to_month: '2026-11',
  })
  const nov = overview.months.find((m) => m.month === '2026-11')
  const dash = dashboardFromSnapshot(snap, '2026-11').summary
  assert.equal(nov.spend_cents, dash.spend_cents)
  assert.equal(nov.income_cents, dash.income_cents)
  assert.equal(nov.provisional_income_cents, 1000)
  assert.equal(overview.months.find((m) => m.month === '2026-09').transaction_count, 0)
  const budget = await call('get_budget_vs_actual', { month: '2026-11' })
  for (const b of budgetsWithActuals(snap))
    assert.equal(
      budget.categories.find((c) => c.category_id === b.category.id).actual_cents,
      b.actual_cents
    )
  const cats = await call('get_spending_by_category', { month: '2026-11' })
  assert.equal(cats.total_spend_cents, dash.spend_cents)
  assert.ok(!cats.categories.some((c) => c.category === 'Savings Transfer'))
  assert.equal(cats.categories.find((c) => c.category === 'Groceries').refund_cents, 2000)
})

test('coverage names missing and partial months and unexplained balance changes', async () => {
  const r = await call('get_data_coverage', { from: '2026-06-01', to: TODAY })
  const spending = r.accounts.find((a) => a.name === 'Shared Spending')
  assert.ok(spending.possibly_partial_months.some((p) => p.month === '2026-07'))
  assert.equal(r.coverage.complete, false)
  assert.ok(r.coverage.warnings.some((w) => w.includes('No transactions at all for 2026-09')))
  assert.ok(
    r.coverage.warnings.some((w) =>
      w.includes('2026-07 looks partial (29 days with no transactions)')
    )
  )
  assert.ok(
    !r.coverage.warnings.some((w) => /2026-0[68] looks partial|2026-1[01] looks partial/.test(w))
  )
  assert.equal(spending.reconciliation[0].status, 'gap') // balance flat while transactions net +
  assert.ok(r.coverage.notes.some((n) => n.includes('Savings: no transactions')))
  assert.equal(spending.last_import_at, '2026-12-04T00:00:00Z')
})

test('months before the first import are a note, not missing statements; overview skips partial months', async () => {
  const r = await call('get_data_coverage', { from: '2026-01-01', to: TODAY })
  assert.ok(!r.coverage.warnings.some((w) => /2026-0[1-5]/.test(w)))
  assert.ok(r.coverage.notes.some((n) => n.includes('Imported data starts on 2026-06-01')))
  assert.ok(r.coverage.warnings.some((w) => w.includes('No transactions at all for 2026-09')))
  const o = await call('get_financial_overview', { from_month: '2026-06', to_month: '2026-11' })
  assert.equal(o.months.find((m) => m.month === '2026-07').possibly_incomplete, true)
  assert.equal(o.complete_closed_months.count, 4) // Jun, Aug, Oct, Nov (Jul partial, Sep empty)
})

test('a statement ending mid-month is partial even with many transactions (Oct 2026 case)', () => {
  const { accountMonths } = require('../src/lib/mcp/coverage.ts')
  const rows = []
  for (const m of ['2026-09', '2026-11'])
    for (let day = 1; day <= 30; day++)
      rows.push(
        tx(d(m, day), -100, groceries, 'X'),
        tx(d(m, day), -100, groceries, 'Y'),
        tx(d(m, day), -100, groceries, 'Z'),
        tx(d(m, day), -100, groceries, 'W'),
        tx(d(m, day), -100, groceries, 'V')
      )
  for (let day = 1; day <= 14; day++)
    for (const k of ['A', 'B', 'C', 'D', 'E']) rows.push(tx(d('2026-10', day), -100, groceries, k))
  const [a] = accountMonths(
    [accounts[0]],
    { transactions: rows },
    { from: '2026-09-01', to: '2026-12-08' },
    '2026-12-08'
  )
  assert.deepEqual(
    a.partialMonths.map((p) => [p.month, p.longest_gap_days]),
    [['2026-10', 17]]
  )
})

test('search: transfers labelled or excluded, paging, typed errors and no free text in logs', async () => {
  logs.length = 0
  const all = await call('search_transactions', { query: 'tfr', month: '2026-11' })
  assert.equal(all.transactions[0].category_type, 'transfer')
  const none = await call('search_transactions', {
    query: 'tfr',
    month: '2026-11',
    include_transfers: false,
  })
  assert.equal(none.total_matched, 0)
  const page = await call('search_transactions', {
    category: 'Groceries',
    month: '2026-11',
    limit: 5,
  })
  assert.equal(page.transactions.length, 5)
  assert.equal(page.next_cursor, '5')
  const ambiguous = await call('search_transactions', { category: 's', month: '2026-11' })
  assert.equal(ambiguous.isError, true)
  assert.equal(ambiguous.error.code, 'invalid_input')
  assert.ok(Array.isArray(ambiguous.error.candidates))
  const bad = await call('get_budget_vs_actual', { month: 'November' })
  assert.equal(bad.error.code, 'invalid_input')
  const tooLong = await call('search_transactions', { from: '2020-01-01', to: TODAY })
  assert.equal(tooLong.error.code, 'invalid_range')
  assert.ok(!JSON.stringify(logs).toLowerCase().includes('tfr'))
  assert.deepEqual(logs.at(-2).slice(2, 3), ['invalid_input'])
})

test('recurring payments flag one that has not arrived this month; accounts show balances', async () => {
  const r = await call('get_recurring_payments', { months: 2 })
  const netflix = r.payments.find((p) => p.merchant === 'NETFLIX')
  assert.equal(netflix.expected_this_month, true)
  assert.equal(netflix.missing_this_month, true)
  assert.equal(r.average_monthly_total_cents, 2299)
  const a = await call('get_account_activity', { month: '2026-11' })
  const s = a.accounts.find((x) => x.name === 'Shared Spending')
  assert.equal(s.balance.balance_cents, 1000000)
  assert.equal(s.months[0].transfers_out_cents, 100000)
  assert.equal(s.months[0].money_in_cents, 500000 + 2000 + 1000)
  const cats = await call('list_categories')
  assert.equal(cats.categories.find((c) => c.name === 'Groceries').cap_cents, 120000)
})

test('unexpected failures return a generic error and are still logged', async () => {
  logs.length = 0
  const broken = {
    ...data,
    snapshot: async () => {
      throw new Error('db down: secret detail')
    },
  }
  const res = await runTool(tool('list_categories'), {}, broken, TODAY, log)
  assert.equal(res.isError, true)
  assert.ok(!res.content[0].text.includes('secret detail'))
  assert.equal(logs[0][2], 'unavailable')
})

test('MCP protocol: initialize, list read-only tools, call a tool (stateless JSON)', async () => {
  const {
    WebStandardStreamableHTTPServerTransport,
  } = require('@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js')
  const rpc = async (body) => {
    const server = createMcpServer(data, TODAY, log)
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true })
    await server.connect(transport)
    try {
      const res = await transport.handleRequest(
        new Request('https://tide.example/api/mcp/mcp', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            'mcp-protocol-version': '2025-06-18',
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, ...body }),
        })
      )
      return res.json()
    } finally {
      await server.close()
    }
  }
  const init = await rpc({
    method: 'initialize',
    params: {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    },
  })
  assert.match(init.result.instructions, /read-only/)
  const list = await rpc({ method: 'tools/list' })
  assert.equal(list.result.tools.length, 17)
  for (const t of list.result.tools) {
    assert.equal(t.annotations.readOnlyHint, !WRITERS.includes(t.name))
    assert.equal(t.annotations.destructiveHint, WRITERS.slice(2).includes(t.name))
  }
  const detail = list.result.tools.find((t) => t.name === 'get_category_detail')
  assert.deepEqual(detail.inputSchema.required, ['category'])
  const called = await rpc({
    method: 'tools/call',
    params: { name: 'list_categories', arguments: {} },
  })
  assert.ok(JSON.parse(called.result.content[0].text).categories.length === 5)
  const invalid = await rpc({
    method: 'tools/call',
    params: { name: 'get_budget_vs_actual', arguments: { month: 7 } },
  })
  assert.ok(invalid.error || invalid.result.isError)
})

test('route: 404 when disabled, 401 with resource metadata without a token, 405 for GET', async () => {
  const before = { ...process.env }
  try {
    delete process.env.MCP_ALLOWED_USER_IDS
    const route = require('../src/app/api/mcp/mcp/route.ts')
    const req = () =>
      new Request('https://tide.example/api/mcp/mcp', { method: 'POST', body: '{}' })
    assert.equal((await route.POST(req())).status, 404)
    Object.assign(process.env, {
      NEXT_PUBLIC_SUPABASE_URL: 'https://ref.supabase.co',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon',
      MCP_ALLOWED_CLIENT_IDS: 'c',
      MCP_ALLOWED_USER_IDS: 'u',
    })
    const res = await route.POST(req())
    assert.equal(res.status, 401)
    assert.equal(
      res.headers.get('www-authenticate'),
      'Bearer resource_metadata="https://tide.example/.well-known/oauth-protected-resource"'
    )
    assert.equal(route.GET().status, 405)
  } finally {
    process.env = before
  }
})

test('static guard: connector code writes only through the connector functions', () => {
  const files = []
  const walk = (dir) => {
    for (const f of readdirSync(dir)) {
      const p = path.join(dir, f)
      if (statSync(p).isDirectory()) walk(p)
      else if (/\.tsx?$/.test(f)) files.push(p)
    }
  }
  walk('src/lib/mcp')
  walk('src/app/api/mcp')
  const allowedRpc = new Set([
    'financial_snapshot',
    'archived_budget_caps',
    'log_mcp_call',
    'connector_add_receipt',
    'connector_link_receipt',
    'connector_set_budget_cap',
    'connector_set_categories',
    'connector_set_note',
    'connector_correct_receipt',
  ])
  for (const file of files) {
    const src = readFileSync(file, 'utf8')
    for (const bad of [
      /\.insert\(/,
      /\.update\(/,
      /\.upsert\(/,
      /\.delete\(/,
      /SERVICE_ROLE/,
      /@\/lib\/actions\//,
      /lib\/bank\/sync/,
    ])
      assert.ok(!bad.test(src), `${file} matches ${bad}`)
    for (const [, name] of src.matchAll(/rpc\('([a-z_]+)'/g))
      assert.ok(allowedRpc.has(name), `${file} calls ${name}`)
  }
  assert.ok(files.length >= 10)
})

const receiptLine = (raw_text, amount, extra = {}) => ({
  raw_text,
  name: raw_text.toLowerCase(),
  quantity: 1,
  size_amount: null,
  size_unit: null,
  amount,
  kind: 'food',
  ...extra,
})
const chatReceipt = (extra = {}) => ({
  store: 'Test Market North',
  purchased_on: '2026-12-07',
  purchase_total: 10,
  card_charged: null,
  card_last4: '1111',
  items: [receiptLine('APPLES', 7), receiptLine('SOAP', 3, { kind: 'household' })],
  ...extra,
})

test('a receipt from chat must add up before it is saved, and never returns the card', async () => {
  data.saved = null
  const short = await call('save_receipt', chatReceipt({ purchase_total: 12 }))
  assert.equal(short.isError, true)
  assert.match(short.error.message, /add up to \$10\.00 but the total is \$12\.00/)
  assert.equal(short.error.difference_cents, -200)
  assert.equal(
    (await call('save_receipt', chatReceipt({ purchased_on: '2027-12-07' }))).isError,
    true
  )
  assert.equal(data.saved, null)

  const saved = await call('save_receipt', chatReceipt())
  assert.equal(saved.outcome, 'saved')
  assert.equal(saved.total_cents, 1000)
  assert.equal(saved.food_cents, 700)
  assert.equal(saved.household_cents, 300)
  assert.equal((await call('save_receipt', chatReceipt())).outcome, 'already_saved')
  data.outcome = 'possible_duplicate'
  const unclear = await call('save_receipt', chatReceipt())
  assert.match(unclear.note, /^NOT saved.*Ask the person/s)
  assert.deepEqual(data.calls.at(-1), ['add', false])
  await call('save_receipt', chatReceipt({ different_purchase: true }))
  assert.deepEqual(data.calls.at(-1), ['add', true])
  data.outcome = null
  const read = await call('get_receipts', { receipt_id: RECEIPT })
  assert.equal(read.items.length, 2)
  assert.ok(!JSON.stringify([saved, read]).includes('1111'))
  assert.equal((await call('get_receipts')).receipts.length, 1)
  assert.deepEqual(logs.at(-1)[1], { limit: 20 })
  assert.ok(!JSON.stringify(logs).includes('Test Market'))
})

test('receipt tools remove the card from bank descriptions', async () => {
  const bank = (merchant_name, description) => ({
    id: 't',
    date: '2026-12-07',
    amount_cents: -1000,
    merchant_name,
    description,
  })
  data.saved.suggestions = [
    bank(null, 'Test Market N Card number: 4000 **** **** 1111'),
    bank('4000-****-****-1111  DF TEST MARKET', 'x'),
    bank('4000-****-****-1111', 'x'),
    bank('Test Market **** 1111', 'x'),
    bank(null, 'Test Market ****-****-1111 Hamilton 12345'),
  ]
  const { possible_transactions } = await call('get_receipts', { receipt_id: RECEIPT })
  assert.deepEqual(
    possible_transactions.map((t) => t.merchant),
    [
      'Test Market N',
      'DF TEST MARKET',
      'Card purchase',
      'Test Market',
      'Test Market Hamilton 12345',
    ]
  )
  assert.ok(!/1111|\*{4}/.test(JSON.stringify(possible_transactions)))
  data.saved.suggestions = []
  data.saved.transaction = bank(null, 'Test Market N Card number: 4000 **** **** 1111')
  const filed = await call('get_receipts', { receipt_id: RECEIPT })
  assert.equal(filed.filed_against.merchant, 'Test Market N')
  assert.ok(!/1111|\*{4}/.test(JSON.stringify(filed)))
  data.saved.transaction = null
})

test('filing passes the choice through; undo is a null transaction', async () => {
  await call('file_receipt', { receipt_id: RECEIPT, transaction_id: null })
  assert.deepEqual(data.calls.at(-1), ['link', RECEIPT, null])
})

const goalRow = (id, started_on, ended_on, target_cents, style = 'lumpy') => ({
  id,
  household_id: 'h',
  category_id: 'c-groc',
  baseline_cents: 90000,
  baseline_months: ['2026-06', '2026-08', '2026-10'],
  target_cents,
  style,
  started_on,
  ended_on,
  created_by: 'u',
  created_at: `${started_on}T00:00:00Z`,
})
// A goal from July, with target changes on 1 Nov and 1 Dec (versioned rows).
const goalChain = (style) => [
  goalRow('g1', '2026-07-01', '2026-11-01', 110000, style),
  goalRow('g2', '2026-11-01', '2026-12-01', 100000, style),
  goalRow('g3', '2026-12-01', null, 80000, style),
]

test('budget vs actual: focus goals judged by the row active that month; no win on partial or stale data', async () => {
  const none = await call('get_budget_vs_actual', { month: '2026-11' })
  assert.deepEqual(none.focus_goals, [])
  assert.ok(!none.notes.some((n) => /focus_goals/.test(n)))
  focusRows = goalChain('lumpy')
  logs.length = 0
  try {
    const nov = await call('get_budget_vs_actual', { month: '2026-11' })
    assert.equal(nov.coverage.complete, true)
    assert.deepEqual(nov.focus_goals, [
      {
        category_id: 'c-groc',
        category: 'Groceries',
        style: 'lumpy',
        started_on: '2026-07-01',
        target_since: '2026-11-01',
        baseline_cents: 90000,
        baseline_months: ['2026-06', '2026-08', '2026-10'],
        target_cents: 100000,
        actual_cents: 133000,
        vs_target_cents: 33000,
        vs_baseline_cents: 43000,
        complete: true,
        result: 'over_target',
      },
    ])
    assert.ok(nov.notes.some((n) => /focus_goals are cut-back targets/.test(n)))
    const oct = (await call('get_budget_vs_actual', { month: '2026-10' })).focus_goals[0]
    assert.deepEqual([oct.target_cents, oct.result], [110000, 'under_target'])
    // July's statement stops on the 2nd: incomplete, never "under target".
    const jul = (await call('get_budget_vs_actual', { month: '2026-07' })).focus_goals[0]
    assert.equal(jul.actual_cents, 12000)
    assert.deepEqual([jul.complete, jul.result], [false, 'incomplete'])
    // December: pace to data through (3 Dec), which is 5 days old on 8 Dec, so it waits.
    const dec = (await call('get_budget_vs_actual', { month: '2026-12' })).focus_goals[0]
    assert.equal(dec.result, 'in_progress')
    assert.equal(dec.target_cents, 80000)
    assert.equal(dec.data_through, '2026-12-03')
    assert.equal(dec.pace_cents, Math.round((80000 * 3) / 31))
    assert.equal(dec.pace_state, 'waiting')
    assert.equal(dec.left_cents, 80000 - 18000)
    // The audit log still records each call, with the same structured params.
    assert.deepEqual(
      logs.map((l) => [l[0], l[1], l[2]]),
      ['2026-11', '2026-10', '2026-07', '2026-12'].map((month) => [
        'get_budget_vs_actual',
        { month },
        'ok',
      ])
    )
  } finally {
    focusRows = []
  }
})

test('category detail: a lumpy goal reports big shops vs top-ups and leaves big shops out of one-offs', async () => {
  focusRows = goalChain('lumpy')
  try {
    const r = await call('get_category_detail', { category: 'groceries', month: '2026-11' })
    assert.equal(r.focus_goal.style, 'lumpy')
    assert.equal(r.focus_goal.target_cents, 100000)
    assert.equal(r.focus_goal.started_on, '2026-07-01')
    const { shops } = r.focus_goal
    assert.equal(shops.threshold_cents, 20000) // $200 floor beats 2.5 x the $60 median
    assert.deepEqual(
      shops.big_shops.items.map((i) => [i.merchant, i.amount_cents]),
      [['COSTCO', -45000]]
    )
    assert.equal(shops.big_shops.total_cents, 45000)
    assert.deepEqual([shops.top_ups.count, shops.top_ups.average_cents], [15, 6000])
    assert.deepEqual(r.one_offs.items, [])
    assert.match(r.one_offs.note, /lumpy focus goal: big shops are routine/)
    assert.equal(r.excluding_one_offs_cents, r.actual_cents)

    // Baseline months before the comparison window are read with one extra snapshot.
    data.calls.length = 0
    const short = await call('get_category_detail', {
      category: 'groceries',
      month: '2026-11',
      compare_months: 1,
    })
    assert.deepEqual(data.calls, [
      ['snapshot', '2026-10-01', '2026-11-30'],
      ['snapshot', '2026-06-01', '2026-10-31'],
    ])
    assert.equal(short.focus_goal.shops.threshold_cents, 20000)

    // A one_off goal keeps the one-off rule: Costco stays a one-off, no shop split.
    focusRows = goalChain('one_off')
    const oneOff = await call('get_category_detail', { category: 'groceries', month: '2026-11' })
    assert.equal(oneOff.focus_goal.style, 'one_off')
    assert.equal(oneOff.focus_goal.shops, undefined)
    assert.deepEqual(
      oneOff.one_offs.items.map((i) => i.merchant),
      ['COSTCO']
    )
    // Categories without a goal have no focus block.
    const subsDetail = await call('get_category_detail', {
      category: 'subscriptions',
      month: '2026-11',
    })
    assert.equal(subsDetail.focus_goal, undefined)
  } finally {
    focusRows = []
  }
})

test('a permission that still works never shows as off', () => {
  const { connectorAccess } = require('../src/lib/mcp/access.ts')
  assert.equal(connectorAccess([], ['a']), 'off')
  assert.equal(connectorAccess(['a'], ['a']), 'on')
  assert.equal(connectorAccess(['a'], ['a', 'b']), 'some', 'b was added to the setup later')
  assert.equal(connectorAccess(['a'], ['b']), 'some', 'a was removed from the setup')
  assert.equal(connectorAccess(['a', 'b'], ['a', 'b']), 'on')
})

test('a cap is set only from its current value, on an expense category', async () => {
  const id = '44444444-4444-4444-8444-444444444444'
  const other = {
    ...data,
    calls: [],
    async snapshot() {
      return {
        categories: [{ ...groceries, id }, income],
        budgets: [{ category_id: id, amount_cents: 5000 }],
      }
    },
    async focusGoals() {
      return [{ ...goalRow('g', '2026-12-01', null, 80000), category_id: id }]
    },
  }
  const set = async (args) => {
    const res = await runTool(tool('set_budget_cap'), args, other, TODAY, log)
    return { ...JSON.parse(res.content[0].text), isError: res.isError === true }
  }
  const stale = await set({ category_id: id, cap_cents: 15000, expected_cap_cents: 6000 })
  assert.equal(stale.isError, true)
  assert.equal(stale.error.current_cap_cents, 5000)
  for (const category_id of [income.id, 'missing'])
    assert.equal(
      (await set({ category_id, cap_cents: 15000, expected_cap_cents: null })).error.code,
      'not_found'
    )
  assert.deepEqual(other.calls, [])

  const done = await set({ category_id: id, cap_cents: 15000, expected_cap_cents: 5000 })
  assert.deepEqual([done.old_cap, done.new_cap], ['$50.00', '$150.00'])
  assert.match(done.focus_goal_note, /\$800\.00/)
  assert.deepEqual(other.calls, [['cap', id, 15000, 5000]])
  assert.deepEqual(logs.at(-1)[1], {}, 'no figures in the log')
})

test('categories and notes: names in the answer, nothing private in the log', async () => {
  const found = await call('search_transactions', { query: 'mystery debit', month: '2026-11' })
  assert.deepEqual(
    found.transactions.map((t) => [t.category_id, t.category, t.remembered_category]),
    [[null, null, 'Subscriptions']]
  )

  data.calls.length = 0
  const change = {
    transaction_id: RECEIPT,
    category_id: 'c-dine',
    expected_category_id: 'c-groc',
    remember: true,
  }
  const unknown = await call('set_transaction_categories', {
    changes: [change, { ...change, category_id: 'missing' }],
  })
  assert.equal(unknown.error.code, 'not_found')
  assert.ok(!data.calls.some(([name]) => name === 'categories'), 'nothing is sent')

  const done = await call('set_transaction_categories', { changes: [change] })
  assert.deepEqual(done.changed, [
    {
      transaction_id: RECEIPT,
      merchant: 'KMART',
      old_category: 'Groceries',
      new_category: 'Dining & Takeaways',
    },
  ])
  assert.equal(done.remembered[0].old_category, null)
  assert.deepEqual(logs.at(-1)[1], { count: 1, remember: 1 })

  await call('set_transaction_note', {
    transaction_id: RECEIPT,
    note: 'Volleyball',
    expected_note: null,
  })
  assert.deepEqual(data.calls.at(-1), ['note', RECEIPT, 'Volleyball', null])
  assert.deepEqual(logs.at(-1)[1], {}, 'no note text in the log')
})

test('a receipt correction keeps whatever it does not name', async () => {
  const other = { ...data, calls: [], saved: { id: RECEIPT, items: [], suggestions: [] } }
  const lines = [
    { line_id: 'a', old_name: 'paste', old_amount_cents: 578, amount_cents: 665 },
    { line_id: 'b', old_name: 'duster', old_amount_cents: 999, name: 'air duster' },
  ]
  await runTool(tool('correct_receipt'), { receipt_id: RECEIPT, lines }, other, TODAY, log)
  assert.deepEqual(
    other.calls[0][2].map((l) => [l.name, l.amount_cents]),
    [
      ['paste', 665],
      ['air duster', 999],
    ]
  )
  assert.deepEqual(logs.at(-1)[1], { count: 2 })
})

test('database refusals become answers that Claude can act on', async () => {
  const { supabaseData } = require('../src/lib/mcp/data.ts')
  const id = '44444444-4444-4444-8444-444444444444'
  const failing = (message) =>
    supabaseData({ rpc: async () => ({ data: null, error: { message } }) })
  const set = (message) => failing(message).setCategories([])
  await assert.rejects(set('Transactions are not turned on for this app'), {
    code: 'not_allowed',
    message: /Transactions from Claude/,
  })
  await assert.rejects(set(`The category has changed: ${id}`), {
    code: 'invalid_input',
    extra: { transaction_id: id },
  })
  await assert.rejects(set('Transaction not found'), { code: 'not_found' })
  await assert.rejects(set('something else'), { code: 'unavailable' })
  await assert.rejects(failing('The note has changed').setNote(id, 'a', null), {
    code: 'invalid_input',
  })
  await assert.rejects(failing('The lines do not add up: 2446').correctReceipt(id, []), {
    code: 'invalid_input',
    message: /\$24\.46/,
  })
  await assert.rejects(failing('Receipts are not turned on').correctReceipt(id, []), {
    code: 'not_allowed',
  })
})
