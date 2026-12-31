# ADR 013: The Claude connector can add and file receipts

Date: 2027-01-01
Status: Proposed. Narrows ADR 010 for receipts only.

## Context

Peter wants to send a receipt photo to Claude in a chat and have it saved, as if it had been
scanned in the app. ADR 010 makes connector tokens read-only in the database, because statement
text in the conversation is untrusted and a leaked token could be used outside our tools. It says
that any write feature needs a deliberate, narrow exception.

## Decision

- **Two functions, nothing else.** `connector_add_receipt` adds one receipt and files it if the
  match is clear. `connector_link_receipt` files a receipt or undoes a match. All other tables keep
  the ADR 010 trigger unchanged.
- **The receipt tables get their own guard.** It lets a connector write through only from inside
  those functions, which hold a key for the length of the call. The key is in a schema that clients
  cannot read, so a client that sets the flag itself is refused, including through the app's own
  receipt functions such as `confirm_receipt`.
- **No photo.** The chat reads the receipt and sends text. Connector tokens still have no access to
  the photo bucket.
- **The same checks as a scan.** The items must add up to the total. The tool refuses a difference
  until Claude has read the photos again and says so.
- **Safe to repeat.** Sending the same purchase again returns the receipt that is already saved.
- **Limits.** Adding counts towards the 40 receipts a day. The connector cannot delete a receipt or
  change its details.
- **Card numbers stay out of the receipt tools.** They are also removed from bank descriptions there.
  `search_transactions` still returns descriptions as the bank wrote them.

## Consequences

- A prompt injection could at worst add a false receipt or move a receipt to another transaction.
  Neither changes an amount, a category or a total, and both can be undone in the app.
- In Claude, leave `save_receipt` and `file_receipt` on "ask first". The others can stay on
  "always allow".
- The consent page now says that the app can add and file receipts. A connection approved before
  this change gets the new tools without a new approval, because access is per client.
