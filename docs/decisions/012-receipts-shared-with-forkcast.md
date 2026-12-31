# ADR 012: Tide owns receipts, and Forkcast reads them

Date: 2027-01-01
Status: Proposed

## Context

A receipt is useful twice: Tide wants it filed against the bank transaction, and Forkcast wants
the groceries. Both of us should be able to scan one from either app, once. The apps share one
Supabase project and the same two logins, but have separate households, schemas, repos and
deploys. Only Tide has an Anthropic key and a CI database test suite.

## Decision

- **Tide owns `receipts`, `receipt_items` and the photos.** Forkcast reads them with the user's
  own session, so Tide's household RLS covers both apps. Forkcast records what it did with a
  receipt in its own schema. Neither app's migrations need the other's.
- **One reader.** `POST /api/receipts/scan` takes a Supabase session token, so Forkcast's server can
  forward photos. Connector (OAuth client) tokens are refused.
- **Clear matches file themselves.** Clear means the exact amount, a bank date from one day before
  to seven days after the purchase, and either the same card, or the same store when a card number
  is missing. A different card is only suggested, because phone payments print the phone's own card
  number. There must be one transaction for the receipt and one receipt for the transaction.
  Anything else waits for a person.
- **Undo is remembered.** An undone pair is never matched automatically again.
- **The total is the check on the reading.** If the items do not add up to the amount paid, the
  receipt is flagged. It can still be filed, because the bank confirms the total to the cent.
- **Filing never changes money.** A receipt does not alter a transaction's amount, category or date.
- **Connector tokens get no access to photos.** The ADR 010 triggers do not cover the storage
  schema, so the bucket policy excludes tokens that carry a `client_id`.

## Consequences

- Bank transactions take days to settle, so a receipt usually waits before it is filed. Matching
  runs after a scan, an import and each bank sync.
- One receipt has at most one transaction. A shop paid with two cards is filed against one of them
  by hand.
- Splitting one shop across budget categories is out of scope.
- This repo is public. Never commit a real receipt, photo or card number as test data.
