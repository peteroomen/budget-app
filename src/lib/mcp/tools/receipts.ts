import { z } from 'zod'
import { parseReceiptRead } from '@/lib/receipts/parse'
import type { LoadedReceipt, ReceiptTransaction } from '@/lib/receipts/load'
import { receiptState, STATE_LABEL, type ReceiptSummary } from '@/lib/receipts/state'
import { money, ToolError } from '../common'
import { defineTool } from './types'

/** Card numbers stay out of every tool response (roadmap, "Scan grocery receipts"). */
function summary(r: ReceiptSummary) {
  return {
    receipt_id: r.id,
    store: r.store,
    date: r.purchased_on,
    total_cents: r.total_cents,
    total: r.total_cents === null ? null : money(r.total_cents),
    status: STATE_LABEL[receiptState(r)],
  }
}

/** Any masked card, long or short ("**** 1111"). ANZ puts it in the description, and sometimes in the merchant name. */
function withoutCard(text: string) {
  const rest = text.replace(/(card number:\s*)?(\d{4}[ -]+)?\*[* -]*\d{4}(?!\d)/gi, ' ')
  return rest.replace(/\s+/g, ' ').trim() || 'Card purchase'
}

const bankRow = (t: ReceiptTransaction) => ({
  transaction_id: t.id,
  date: t.date,
  merchant: withoutCard(t.merchant_name ?? t.description),
  amount_cents: t.amount_cents,
  amount: money(t.amount_cents),
})

function detail(r: LoadedReceipt) {
  const spent = (kinds: string[]) =>
    r.items.filter((i) => kinds.includes(i.kind)).reduce((sum, i) => sum + i.amount_cents, 0)
  return {
    ...summary(r),
    filed_against: r.transaction ? bankRow(r.transaction) : null,
    possible_transactions: r.suggestions.map(bankRow),
    food_cents: spent(['food']),
    household_cents: spent(['household']),
    other_cents: spent(['other']),
    discount_cents: spent(['discount']),
    items: r.items.map((i) => ({
      line_id: i.id,
      name: i.name,
      printed: i.raw_text,
      quantity: i.quantity,
      size: i.size_amount === null ? null : `${i.size_amount} ${i.size_unit}`,
      amount_cents: i.amount_cents,
      kind: i.kind,
      ...(i.unsure ? { unsure: true } : {}),
    })),
  }
}

export const getReceipts = defineTool({
  name: 'get_receipts',
  title: 'Receipts',
  description:
    'Scanned shop receipts and whether each is filed against its bank transaction. Give receipt_id for one receipt with its items and any transactions it could belong to. Receipts explain transactions that are already counted, and most spending has no receipt: never add them to spending or treat them as a total.',
  inputSchema: {
    receipt_id: z.string().uuid().optional(),
    limit: z.number().int().min(1).max(100).optional().describe('default 20, newest first'),
  },
  async run({ receipt_id, limit }, { data }) {
    if (receipt_id) {
      const receipt = await data.receipt(receipt_id)
      if (!receipt) throw new ToolError('not_found', 'No receipt with that id')
      return { result: detail(receipt), rows: receipt.items.length, logParams: { one: true } }
    }
    const receipts = await data.receipts(limit ?? 20)
    return {
      result: { receipts: receipts.map(summary) },
      rows: receipts.length,
      logParams: { limit: limit ?? 20 },
    }
  },
})

const item = z.object({
  raw_text: z.string().min(1).max(200).describe('The product text as printed'),
  name: z
    .string()
    .min(1)
    .max(120)
    .describe(
      'Plain lower-case NZ English without brand, size or added flavours: "bolognese pasta sauce". Say when it is tinned, frozen or dried: "tinned diced tomatoes".'
    ),
  quantity: z.number().positive().max(1000).describe('"2 @ $4.49" is 2. Sold by weight is 1.'),
  size_amount: z.number().positive().nullable().describe('Size of ONE: 813 for 0.813 kg, or null'),
  size_unit: z.enum(['g', 'ml', 'count']).nullable(),
  amount: z
    .number()
    .describe(
      'Line total in dollars as printed, even if GST is added at the end. A special or discount is negative.'
    ),
  kind: z.enum(['food', 'household', 'other', 'discount']),
  unsure: z.boolean().optional().describe('Any part was hard to read'),
})

const OUTCOME_NOTE = {
  saved: 'Saved.',
  already_saved:
    'Nothing new was saved: this receipt was already in Tide. If the person really bought exactly the same things twice, they can scan the second one in the Tide app.',
  possible_duplicate:
    'NOT saved. Tide already has the receipt below, with the same shop, day and total but other lines. Ask the person whether this is another purchase. If it is, send it again with different_purchase.',
}

export const saveReceipt = defineTool({
  name: 'save_receipt',
  title: 'Save a receipt',
  description:
    'Save a shop receipt the person sent in this chat. Read every purchased line from their photos once, in printed order; photos of a long receipt overlap, so do not repeat lines. Leave out subtotals, GST, payment, change and vouchers. Tide files it when exactly one bank transaction clearly matches; that can take days. Only save a receipt the person asked you to save. Never guess a value: ask them.',
  writes: true,
  inputSchema: {
    store: z.string().min(1).max(120).describe('Shop name with its branch'),
    purchased_on: z
      .string()
      .describe('YYYY-MM-DD of the transaction, not a voucher expiry. NZ prints day before month.'),
    purchase_total: z.number().positive().describe('Total to pay in dollars, including GST'),
    card_charged: z
      .number()
      .positive()
      .nullable()
      .describe('Charged by card or EFTPOS, if a gift card or cash paid part; otherwise null'),
    card_last4: z.string().nullable().describe('Last four card digits printed, or null'),
    items: z.array(item).min(1).max(300),
    accept_difference: z
      .boolean()
      .optional()
      .describe('Only after re-reading the photos, when the items still do not add up'),
    different_purchase: z
      .boolean()
      .optional()
      .describe('Only after the person says it is not the similar receipt that Tide already has'),
  },
  async run({ accept_difference, different_purchase, ...input }, { data, today }) {
    const read = parseReceiptRead(input, today)
    if (!read || read.review_reason === 'missing')
      throw new ToolError('invalid_input', 'Check the store, date (not in the future) and total')
    if (read.review_reason === 'total' && !accept_difference) {
      const items = read.items.reduce((sum, i) => sum + i.amount_cents, 0)
      const total = Math.round(input.purchase_total * 100)
      throw new ToolError(
        'invalid_input',
        `Not saved: the items add up to ${money(items)} but the total is ${money(total)}. Read the photos again for a missed, repeated or misread line. If it still differs, tell the person and send accept_difference.`,
        { difference_cents: items - total }
      )
    }
    const { id, outcome } = await data.addReceipt(read, different_purchase === true)
    const receipt = await data.receipt(id)
    if (!receipt) throw new ToolError('unavailable', 'Tide saved the receipt but cannot show it')
    return {
      result: { outcome, note: OUTCOME_NOTE[outcome], ...detail(receipt) },
      rows: read.items.length,
      logParams: { outcome },
    }
  },
})

export const fileReceipt = defineTool({
  name: 'file_receipt',
  title: 'File or undo a receipt',
  description:
    'File a saved receipt against a bank transaction the person chose, or undo its match with a null transaction_id. An undone match is never made automatically again. Changes no amounts or categories.',
  writes: true,
  inputSchema: {
    receipt_id: z.string().uuid(),
    transaction_id: z.string().uuid().nullable().describe('null undoes the current match'),
  },
  async run({ receipt_id, transaction_id }, { data }) {
    await data.linkReceipt(receipt_id, transaction_id)
    const receipt = await data.receipt(receipt_id)
    if (!receipt) throw new ToolError('not_found', 'No receipt with that id')
    const { filed_against, possible_transactions } = detail(receipt)
    const result = { ...summary(receipt), filed_against, possible_transactions }
    return { result, rows: 1, logParams: { undo: transaction_id === null } }
  },
})

export const correctReceipt = defineTool({
  name: 'correct_receipt',
  title: 'Correct receipt lines',
  description:
    'Correct the name or price of lines on one saved receipt: all change, or none. Use it only when the person asks for it. Call get_receipts with the receipt_id first. Corrected prices must add up to the receipt total, or keep the same sum as before. If a gift card or cash paid part, the total is only the amount on the card: never change prices to fit it. It cannot add or remove a line, or change the shop, date or total: the person does that in the Tide app.',
  writes: true,
  overwrites: true,
  inputSchema: {
    receipt_id: z.string().uuid(),
    lines: z
      .array(
        z.object({
          line_id: z.string().uuid().describe('From get_receipts'),
          old_name: z.string().describe('The name it has now'),
          old_amount_cents: z.number().int().describe('The price it has now'),
          name: z.string().trim().min(1).max(120).optional().describe('Leave out to keep it'),
          amount_cents: z
            .number()
            .int()
            .min(-10_000_000)
            .max(10_000_000)
            .optional()
            .describe('Line total including GST. Leave out to keep it'),
        })
      )
      .min(1)
      .max(100),
  },
  async run({ receipt_id, lines }, { data }) {
    await data.correctReceipt(
      receipt_id,
      lines.map((l) => ({
        line_id: l.line_id,
        old_name: l.old_name,
        old_amount_cents: l.old_amount_cents,
        name: l.name ?? l.old_name,
        amount_cents: l.amount_cents ?? l.old_amount_cents,
      }))
    )
    const receipt = await data.receipt(receipt_id)
    if (!receipt) throw new ToolError('not_found', 'No receipt with that id')
    return {
      result: { ...detail(receipt), note: 'They can undo it in Tide → Settings.' },
      rows: lines.length,
      logParams: { count: lines.length },
    }
  },
})
