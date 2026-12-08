const { test } = require('node:test')
const assert = require('node:assert/strict')
const { PDFDocument, StandardFonts } = require('pdf-lib')
const {
  statementPeriodsByPage,
  pageRanges,
  mapLimit,
  splitPdf,
} = require('../src/lib/parsers/pdf-chunks.ts')

test('statement periods carry forward onto continuation pages', () => {
  const pages = [
    'Statement period 14 Oct 2026 - 14 Oct 2026 ...',
    'Statement period   15 Aug 2026 - 13 Oct 2026\n15 Aug Opening balance',
    'Freedom - continued 20 Aug VT COFFEE',
    'Freedom - continued 30 Sep DR INTEREST',
    'Statement period 15 Dec 2025 – 12 Feb 2026',
    '02 Jan EP WOOLWORTHS',
  ]
  assert.deepEqual(statementPeriodsByPage(pages), [
    '14 Oct 2026 - 14 Oct 2026',
    '15 Aug 2026 - 13 Oct 2026',
    '15 Aug 2026 - 13 Oct 2026',
    '15 Aug 2026 - 13 Oct 2026',
    '15 Dec 2025 - 12 Feb 2026',
    '15 Dec 2025 - 12 Feb 2026',
  ])
  assert.deepEqual(statementPeriodsByPage(['no header here']), [null])
})

test('page ranges cover every page once', () => {
  assert.deepEqual(pageRanges(13, 6), [
    [0, 6],
    [6, 12],
    [12, 13],
  ])
  assert.deepEqual(pageRanges(6, 6), [[0, 6]])
  assert.deepEqual(pageRanges(0, 6), [])
})

test('mapLimit keeps order and respects the limit', async () => {
  let inFlight = 0
  let peak = 0
  const out = await mapLimit([5, 1, 4, 2, 3], 2, async (n) => {
    inFlight++
    peak = Math.max(peak, inFlight)
    await new Promise((r) => setTimeout(r, n))
    inFlight--
    return n * 10
  })
  assert.deepEqual(out, [50, 10, 40, 20, 30])
  assert.equal(peak, 2)
})

test('a multi-statement PDF splits into chunks with the right period on each', async () => {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const headers = {
    0: 'Statement period 15 Aug 2026 - 13 Oct 2026',
    8: 'Statement period 15 Dec 2025 - 12 Feb 2026',
  }
  for (let i = 0; i < 14; i++) {
    const page = doc.addPage()
    page.drawText(headers[i] ?? `Freedom - continued page ${i + 1}`, {
      x: 40,
      y: 700,
      font,
      size: 12,
    })
  }
  const bytes = await doc.save()
  const chunks = await splitPdf(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    6
  )

  assert.deepEqual(
    chunks.map((c) => [c.firstPage, c.lastPage, c.periodHint]),
    [
      [1, 6, '15 Aug 2026 - 13 Oct 2026'],
      [7, 12, '15 Aug 2026 - 13 Oct 2026; 15 Dec 2025 - 12 Feb 2026'],
      [13, 14, '15 Dec 2025 - 12 Feb 2026'],
    ]
  )
  for (const c of chunks) {
    const part = await PDFDocument.load(Buffer.from(c.base64, 'base64'))
    assert.equal(part.getPageCount(), c.lastPage - c.firstPage + 1)
  }
})
