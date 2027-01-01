# ADR 014: The Claude connector can set a budget cap

Date: 2027-01-02
Status: Accepted. Narrows ADR 010 for budget caps only.

## Context

Peter wants to change a cap from a Claude conversation. Tide's own chat does this behind a
confirmation card (ADR 006). The connector cannot draw a card that Claude must wait for, and bank
text in the conversation is untrusted. So the database has to limit what a misled Claude can do.

## Decision

- **One function.** `connector_set_budget_cap` sets one cap on one expense category. It uses the
  ADR 013 guard with its own flag, so the receipt functions cannot write a cap or the reverse.
- **From the current value only.** The caller names the cap it expects to replace. A cap that a
  person changed in the meantime is not overwritten.
- **Caps above $0 only.** It cannot remove a cap or change a focus goal.
- **Off until a person turns it on.** "Budget caps from Claude" is a separate permission from
  receipts.
- **Every change is recorded and can be undone.** Settings shows the last five with an Undo button.
- **No transaction categories yet.** `set_transaction_category` also changes the saved rule for the
  merchant, so it needs its own design.

## Consequences

- A prompt injection could at worst set wrong caps. No transaction or total changes, and the old
  caps are in Settings.
- In Claude, leave `set_budget_cap` on "ask first". It is marked as a tool that overwrites data.
