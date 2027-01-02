# The last connector write tools

**Date:** 2027-01-03
**Branch:** `feature/connector-writes`
**Status:** Approved 2027-01-03. Built.

## Goal

A person can tell Claude "sort out my uncategorised transactions" or "that receipt line is wrong",
and Tide changes. One PR adds every write tool that is worth having.

## Evidence

- 42 transactions have no category, and all came from the bank feed since 5 December. Their
  payments total $1,733.76. The feed uses saved shop rules only, so a new shop stays uncategorised.
- 12 transactions have a note. The last is from August.
- One receipt needed corrected line prices this week, and it was done in the database.

## Tools to add

### 1. `set_transaction_categories`

- Sets the category of 1 to 25 transactions in one call. All change, or none.
- Each change names the transaction, the new category and the category it has now. If a person
  changed it in the meantime, nothing is saved.
- Each change says whether to remember the shop. Tide's own screen always remembers. Here Claude
  must choose, because names such as `NZEI PAYMENT D00036456137` never repeat, and a rule for a
  person's name is usually wrong.
- Remember changes future transactions only. It does not change older ones.
- It cannot clear a category, or create or change one.
- `search_transactions` also returns the category id and the saved rule for the shop.

### 2. `set_transaction_note`

- Adds or replaces the note on one transaction, up to 500 characters, from the current note only.
- It is small, and uses the same permission, guard and history as tool 1. "That was Megan's
  volleyball" is often the answer to "what is this payment?".

### 3. `correct_receipt`

- Changes the name or price of lines on one receipt. New prices must add up to the total, or keep
  the sum: when a gift card pays part, Tide stores only the amount on the card.
- It cannot change the shop, date or total, and cannot add or remove lines. Use the app for those.
- Forkcast keeps its link, because line ids do not change.

## Not worth a tool

| Action                                   | Why not                                                     |
| ---------------------------------------- | ----------------------------------------------------------- |
| Create, rename or delete a category      | Rare, and a delete affects history                          |
| Recurring flag                           | Claude used the recurring tool once                         |
| Focus goals                              | Two goals, and the app shows the baseline before you commit |
| Expected income, account balances        | Rare, or the bank feed sets them                            |
| Delete a transaction, receipt or account | Cannot be undone                                            |
| Start a bank sync                        | It runs daily, and needs server keys                        |

## Safety (ADR 015, narrows ADR 010 and 013)

- A new switch, "Transactions from Claude", is off until a person turns it on. It covers tools 1
  and 2. Tool 3 uses "Receipts from Claude", and that switch's text changes to say so.
- Writes go through three database functions with the guard from ADR 013. Transactions and shop rules
  get their own flag. Everything else stays read-only.
- Every change is recorded. Settings shows the last five of each kind with Undo. Undo of a group puts back each
  transaction and rule that nobody has changed since.
- Worst case from a misleading bank description: wrong categories or rules, which move spending
  between categories or out of the totals. No amount, date or transaction changes.
- In Claude, leave all three on "ask first".

## Steps

1. Migration: access table, change history, guards, three functions, undo, tool names in the log.
2. Tools, and the extra fields in `search_transactions`.
3. Settings switch and change history with Undo.
4. ADR 015, `docs/mcp-setup.md` and the server instructions.
5. Database tests: switch off, other household, stale value, group rollback, direct table writes,
   undo after a later change. Tool tests for each refusal.

## Manual test

1. Turn on the switch and reconnect Tide in Claude.
2. Ask Claude to sort the uncategorised transactions. Check its list, then approve.
3. Check the Transactions page and Settings, then undo one group.
4. Turn the switch off and ask again. Expect a refusal that says where the switch is.

The code works without the migration: the new switch stays hidden and the tools refuse. So merge
first, then apply `20270104000000_connector_corrections.sql` with Peter's approval.

## Not a feed bug

Five of the 42 already have a saved rule. They arrived a few hours before PR 72, which changed bank
feed names to match the rules. The feed then corrected the names, but does not check the rules again
for a transaction it already has. These five are left over from that, so they need no separate fix.
