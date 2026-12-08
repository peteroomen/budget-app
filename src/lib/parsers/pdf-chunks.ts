import { PDFDocument } from 'pdf-lib'
import { extractText, getDocumentProxy } from 'unpdf'

/** Pages sent to Claude per request. Keeps each response well under max_tokens. */
export const PAGES_PER_CHUNK = 6

export type PdfChunk = {
  base64: string
  firstPage: number // 1-based
  lastPage: number
  /** Statement period(s) these pages belong to, so dates without a year resolve correctly. */
  periodHint: string | null
}

const PERIOD_RE =
  /statement period\s*:?\s*(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}\s*[-–]\s*\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})/i

/**
 * For each page, the statement period in force: the one printed on that page, or else the
 * last one seen on an earlier page (continuation pages usually omit it).
 */
export function statementPeriodsByPage(pageTexts: string[]): (string | null)[] {
  let current: string | null = null
  return pageTexts.map((text) => {
    const match = PERIOD_RE.exec(text.replace(/\s+/g, ' '))
    if (match) current = match[1]!.replace(/\s*[-–]\s*/, ' - ')
    return current
  })
}

/** Page ranges [start, end) of at most `size` pages. */
export function pageRanges(pageCount: number, size: number): [number, number][] {
  const ranges: [number, number][] = []
  for (let start = 0; start < pageCount; start += size)
    ranges.push([start, Math.min(start + size, pageCount)])
  return ranges
}

/** Run `fn` over `items` with at most `limit` in flight, keeping input order. */
export async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  async function worker() {
    while (next < items.length) {
      const i = next++
      results[i] = await fn(items[i]!, i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

/**
 * Split a PDF into chunks of pages, each with the statement period it belongs to. A file
 * with several statements (e.g. a year of ANZ statements in one download) is too long for
 * one Claude request; the period hint stops continuation pages losing their year.
 */
export async function splitPdf(buffer: ArrayBuffer, size = PAGES_PER_CHUNK): Promise<PdfChunk[]> {
  const bytes = new Uint8Array(buffer)
  const source = await PDFDocument.load(bytes, { ignoreEncryption: true })
  const pageCount = source.getPageCount()

  let periods: (string | null)[] = new Array(pageCount).fill(null)
  try {
    // unpdf may transfer the buffer it is given, so hand it a copy.
    const proxy = await getDocumentProxy(bytes.slice())
    const { text } = await extractText(proxy, { mergePages: false })
    periods = statementPeriodsByPage(text)
  } catch {
    // No text layer (e.g. a scan): chunks still work, just without period hints.
  }

  return Promise.all(
    pageRanges(pageCount, size).map(async ([start, end]) => {
      const out = await PDFDocument.create()
      const indices = Array.from({ length: end - start }, (_, i) => start + i)
      for (const page of await out.copyPages(source, indices)) out.addPage(page)
      const hints = [...new Set(periods.slice(start, end).filter((p): p is string => !!p))]
      return {
        base64: Buffer.from(await out.save()).toString('base64'),
        firstPage: start + 1,
        lastPage: end,
        periodHint: hints.length ? hints.join('; ') : null,
      }
    })
  )
}
