# ADR 015: The Claude connector can set categories and notes, and correct receipt lines

Date: 2027-01-03
Status: Accepted. Narrows ADR 010, and extends ADR 013 to receipt lines.

## Context

The bank feed uses saved shop rules only, so new shops stay uncategorised. Peter wants to sort them
in a Claude conversation, and to correct a receipt there. ADR 014 left categories out, because
Tide's own `set_transaction_category` also changes the rule for the shop.

## Decision

- **Three functions.** `connector_set_categories` (1 to 25 transactions), `connector_set_note` and
  `connector_correct_receipt`. They use the ADR 013 guard, each with its own flag.
- **Remembering a shop is a choice for each transaction.** Many bank names hold a reference number
  that never repeats, or a person's name.
- **From current values only, and all or nothing.** The caller names what it expects to replace.
- **Receipt prices must add up** to the total, or keep the sum. Shop, date and total stay fixed.
- **One new permission.** "Transactions from Claude" covers categories and notes. Receipt lines use
  "Receipts from Claude", which Peter already has on.
- **One history with Undo.** `connector_changes` has one row per call. Settings shows the last
  five of each kind. Undo leaves anything that changed again since, and can finish the rest later.
  Only a person can undo.

## Consequences

- A prompt injection could at worst set wrong categories, rules or notes, or move money between the
  lines of a receipt. A wrong category can move spending out of the totals, and a wrong rule also
  affects future transactions. No transaction amount or date changes, and Settings can undo the last
  five of each kind.
- A note that Claude writes is later read by Claude as data, as all notes are.
- In Claude, leave these tools on "ask first". They are marked as tools that overwrite data.
