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
- **Off until a person turns it on.** Connections were approved as read-only, so they stay that way.
  "Receipts from Claude" in Tide's settings adds a row to `connector_receipt_access` for that person
  and app. Both functions check it on every call, and a connector cannot write to it.
- **The same checks as a scan.** The items must add up to the total. The tool refuses a difference
  until Claude has read the photos again and says so.
- **Safe to repeat, without merging two shops.** The same shop, day, total and printed lines is a
  repeat, and returns the saved receipt. The same shop, day and total with other lines is not saved
  until the person says that it is another purchase. Two identical baskets need the app.
- **Limits.** Adding counts towards the 40 receipts a day. The connector cannot delete a receipt or
  change its details.
- **Card numbers stay out of the receipt tools.** They are also removed from bank descriptions there.
  `search_transactions` still returns descriptions as the bank wrote them.

## Consequences

- A prompt injection could at worst add a false receipt or move a receipt to another transaction.
  Neither changes an amount, a category or a total, and both can be undone in the app.
- In Claude, leave `save_receipt` and `file_receipt` on "ask first". The others can stay on
  "always allow". That is a second check, not the permission itself.
- The consent page still describes read-only access, because that is what approving it gives.
