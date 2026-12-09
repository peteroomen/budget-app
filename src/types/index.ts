// =============================================================================
// Shared TypeScript types for the Budget App
// These mirror the Supabase schema. Once supabase gen types is available,
// these can be replaced or augmented with generated types.
// =============================================================================

export type AccountType = 'spending' | 'saving'
export type UploadStatus = 'pending' | 'processing' | 'complete' | 'error'
export type FileType = 'csv' | 'pdf'
export type TransactionSource = 'csv' | 'pdf' | 'bank'
export type CategorySource = 'claude' | 'manual' | 'map'
export type CategoryType = 'income' | 'expense' | 'transfer'

export interface Household {
  id: string
  name: string
  expected_monthly_income_cents: number | null
  created_at: string
  updated_at: string
}

export interface Profile {
  id: string
  household_id: string | null
  email: string
  display_name: string | null
  created_at: string
  updated_at: string
}

export interface HouseholdMembership {
  id: string
  name: string
}

export interface UserContext {
  profile: Profile
  activeHouseholdId: string | null
  activeHouseholdName: string | null
  memberships: HouseholdMembership[]
  isAdmin: boolean
}

export interface Account {
  id: string
  household_id: string
  name: string
  institution: string | null
  currency: string
  type: AccountType
  created_at: string
  updated_at: string
}

export interface Category {
  id: string
  household_id: string
  name: string
  color: string | null
  icon: string | null
  is_system: boolean
  type: CategoryType
  created_at: string
  updated_at: string
}

export interface Transaction {
  id: string
  account_id: string
  date: string
  amount_cents: number
  description: string
  merchant_name: string | null
  category_id: string | null
  category_source: CategorySource | null
  is_recurring: boolean
  recurring_source: 'manual' | 'detected' | null
  notes: string | null
  source: TransactionSource | null
  created_at: string
  updated_at: string
}

export interface MerchantCategoryMap {
  id: string
  household_id: string
  merchant_name: string
  category_id: string
  is_manual: boolean
  created_at: string
  updated_at: string
}

export interface Budget {
  id: string
  household_id: string
  category_id: string
  amount_cents: number
  created_at: string
  updated_at: string
}

/** How large purchases in a focus category are explained (big shops vs one-offs). */
export type FocusStyle = 'lumpy' | 'one_off'

/**
 * A versioned focus goal row. Covers the half-open date range [started_on, ended_on): a target
 * change ends the old row and starts a new one on the same day. `ended_on` null = active.
 */
export interface FocusGoal {
  id: string
  household_id: string
  category_id: string
  baseline_cents: number
  /** The `YYYY-MM` months the baseline median used; empty for a manual baseline. */
  baseline_months: string[]
  target_cents: number
  style: FocusStyle
  started_on: string
  ended_on: string | null
  created_by: string
  created_at: string
}

export interface Upload {
  id: string
  account_id: string | null
  filename: string
  file_type: FileType
  uploaded_at: string
  row_count: number | null
  status: UploadStatus
  created_at: string
  updated_at: string
}
