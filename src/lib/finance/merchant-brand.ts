/**
 * Display brands for merchant names. ANZ truncates merchant names (about 12
 * characters), so one store appears under several names ("WOOLWORTHS N",
 * "WOOLWORTHS NZ"). This groups them for display only: stored merchant names
 * stay as they are, because the merchant map and duplicate checks depend on them.
 */

interface BrandPrefix {
  /** Matched case-insensitively against the start of the name, ignoring whitespace. */
  prefix: string
  brand: string
}

const BRAND_PREFIXES: BrandPrefix[] = [
  { prefix: 'WOOLWORTHS', brand: 'Woolworths' },
  { prefix: 'COUNTDOWN', brand: 'Woolworths' },
  { prefix: 'PAK N SAVE', brand: "Pak'nSave" },
  { prefix: "PAK'NSAVE", brand: "Pak'nSave" },
  { prefix: 'COSTCO', brand: 'Costco' },
  { prefix: 'NEW WORLD', brand: 'New World' },
  { prefix: 'KMART', brand: 'Kmart' },
  { prefix: 'THE WAREHOUS', brand: 'The Warehouse' },
  { prefix: 'SPOTLIGHT', brand: 'Spotlight' },
  { prefix: 'BUNNINGS', brand: 'Bunnings' },
  { prefix: 'MITRE 10', brand: 'Mitre 10' },
  { prefix: 'FARMERS', brand: 'Farmers' },
  { prefix: 'UBER *EATS', brand: 'Uber Eats' },
  { prefix: 'UBER EATS', brand: 'Uber Eats' },
  { prefix: 'MCDONALDS', brand: "McDonald's" },
  { prefix: "MCDONALD'S", brand: "McDonald's" },
  { prefix: 'BURGERFUEL', brand: 'BurgerFuel' },
]

/** Uppercase with all whitespace removed, so "PAK N SAVE" and "PAKNSAVE" compare equal. */
function matchKey(value: string): string {
  return value.toUpperCase().replace(/\s+/g, '')
}

const MATCHERS = BRAND_PREFIXES.map(({ prefix, brand }) => ({ key: matchKey(prefix), brand }))

function titleCase(value: string): string {
  return value
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ')
}

/** The display brand for a merchant name, or the name in title case if no brand matches. */
export function brandOf(merchant: string): string {
  const key = matchKey(merchant)
  const match = MATCHERS.find((m) => key.startsWith(m.key))
  return match ? match.brand : titleCase(merchant)
}
