import Anthropic from '@anthropic-ai/sdk'
import type { Category } from '@/types'

type RawResult = { index: number; category: string }

function isRawResult(val: unknown): val is RawResult {
  return (
    typeof val === 'object' &&
    val !== null &&
    Number.isInteger((val as RawResult).index) &&
    typeof (val as RawResult).index === 'number' &&
    typeof (val as RawResult).category === 'string'
  )
}

export async function categoriseMerchantsWithClaude(
  merchantNames: string[],
  categories: Category[]
): Promise<Map<string, string>> {
  if (merchantNames.length === 0) return new Map()
  if (merchantNames.length > 100) {
    const combined = new Map<string, string>()
    for (let i = 0; i < merchantNames.length; i += 100) {
      const batch = await categoriseMerchantsWithClaude(merchantNames.slice(i, i + 100), categories)
      for (const [merchant, category] of batch) combined.set(merchant, category)
    }
    return combined
  }

  const categoryNames = categories.map((c) => c.name).join('\n- ')
  const categoryIdByName = new Map(categories.map((c) => [c.name.toLowerCase(), c.id]))

  // Use numeric indices so Claude can't mangle the merchant name when echoing it back.
  const indexedList = merchantNames.map((name, i) => `${i}: ${name}`).join('\n')

  // Prefer TIDE_ANTHROPIC_API_KEY (Claude Desktop shadows ANTHROPIC_API_KEY with empty on macOS);
  // fall back to ANTHROPIC_API_KEY for Vercel production where only the standard name is set.
  const client = new Anthropic({
    apiKey: process.env.TIDE_ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY,
  })
  const response = await client.messages.create({
    model: 'claude-sonnet-5-5',
    max_tokens: 8000,
    output_config: {
      effort: 'low',
      format: {
        type: 'json_schema',
        schema: {
          type: 'object',
          properties: {
            results: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  index: { type: 'integer' },
                  category: { type: 'string', enum: categories.map((c) => c.name) },
                },
                required: ['index', 'category'],
                additionalProperties: false,
              },
            },
          },
          required: ['results'],
          additionalProperties: false,
        },
      },
    },
    messages: [
      {
        role: 'user',
        content: `You are a NZ household budget categoriser. Assign each numbered merchant to the best matching category.

Categories (use these names exactly):
- ${categoryNames}

Category guidance:
- "Dining & Takeaways": restaurants, cafes, fast food, food delivery (e.g. Uber Eats, Menulog), any eating out or takeaway order
- "Housing": mortgage repayments, rent, council rates, body corporate fees
- "Income": salary, wages, government payments (e.g. Working for Families, NZ Super), tax refunds, IRD credits
- "Savings Transfer": transfers from a spending account to your own savings/investment accounts (e.g. "TRANSFER TO SAVINGS", "TO 12-3456-7890123-00 SAVINGS", "INVESTACC")

Rules:
- Return exactly one category per merchant
- If genuinely unsure, use "Other"
- Identify each merchant by its index number

NZ examples: COUNTDOWN → Groceries, KFC → Dining & Takeaways, BP 2GO → Fuel, SPARK NZ → Utilities, VIVID WAGES → Income, TRANSFER TO SAVINGS → Savings Transfer

Merchants to categorise:
${indexedList}`,
      },
    ],
  })

  if (response.stop_reason !== 'end_turn') throw new Error('Incomplete categorisation')
  const first = response.content.find((block) => block.type === 'text')
  if (!first) throw new Error('Invalid categorisation response')

  let parsed: unknown
  try {
    parsed = (JSON.parse(first.text) as { results?: unknown }).results
  } catch {
    throw new Error('Invalid categorisation response')
  }

  if (!Array.isArray(parsed)) throw new Error('Invalid categorisation response')

  const result = new Map<string, string>()
  for (const item of parsed) {
    if (!isRawResult(item)) throw new Error('Invalid categorisation response')
    const merchantName = merchantNames[item.index]
    if (!merchantName) continue
    const categoryId = categoryIdByName.get(item.category.toLowerCase())
    if (categoryId) {
      result.set(merchantName, categoryId)
    }
  }

  if (result.size !== merchantNames.length) throw new Error('Incomplete categorisation')
  return result
}
