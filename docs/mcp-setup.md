# Claude connector: setup and activation

A remote MCP server lets Claude (claude.ai web and mobile) answer questions about the
household's finances. Plan: `docs/mcp-connector-plan.md`. Security model: ADR 010. It is
read-only, unless a person turns on receipts, transactions or budget caps in Tide's settings (ADR
013, 014 and 015).

The connector is **off** until `MCP_ALLOWED_CLIENT_IDS` and `MCP_ALLOWED_USER_IDS` are both set.
With either missing, the consent page refuses, the resource metadata returns 404 and the MCP
endpoint rejects every token.

## How it fits together

- **Endpoint:** `https://<app>/api/mcp/mcp` (Streamable HTTP). It bypasses cookie auth in
  middleware and authenticates with a bearer token instead.
- **Discovery:** `/.well-known/oauth-protected-resource` (RFC 9728) names the authorization
  server, `https://ynsywxqgtsubzhibdjdz.supabase.co/auth/v1`.
- **Authorization server:** Supabase Auth's OAuth 2.1 server, which sends the user to
  `/oauth/consent`. That page:
  - asks you to sign in first if needed (`/login?next=` brings you back);
  - checks the client ID, Claude's callback URL, your user ID and an active household;
  - shows a read-only consent screen.
- **Tokens:** a normal Supabase access token plus a `client_id` claim. The database refuses
  every write from such a token, except through the connector functions (ADR 010, 013, 014 and 015). The MCP route uses it with the anon key, so RLS
  scopes every read to your active household.

## Activation steps (all performed by Peter)

1. **Signing keys:** Supabase → Project Settings → JWT Keys. Move to asymmetric signing keys
   (ES256 or RS256) if not already done, so tokens can be verified with the public JWKS.
   Rotate with a standby key. Afterwards check that sign-in, the bank-sync cron and the
   weekly-email cron still work.
2. **OAuth server:** Supabase → Authentication → OAuth Server.
   - Enable it.
   - Set the **Authorization Path** to `/oauth/consent`.
   - Leave **dynamic client registration off**.
   - Check that Site URL is the production app URL.
3. **Register Claude:** OAuth Server → Clients → new client.
   - Name: `Claude`.
   - Redirect URI: `https://claude.ai/api/mcp/auth_callback`.
   - Type: confidential, token endpoint auth method **`client_secret_post`**. Claude sends
     the secret in the request body; with `client_secret_basic` the token exchange fails with
     "client is registered for 'client_secret_basic' but 'client_secret_post' was used".
   - Keep the client secret in your password manager only.
4. **Vercel env (Production):**
   - `MCP_ALLOWED_CLIENT_IDS`: the client ID from step 3.
   - `MCP_ALLOWED_USER_IDS`: your Supabase auth user ID.
   - Redeploy.
5. **Check discovery:**
   - `https://<app>/.well-known/oauth-protected-resource` returns JSON naming Supabase Auth.
   - `https://ynsywxqgtsubzhibdjdz.supabase.co/.well-known/oauth-authorization-server/auth/v1`
     loads. Note whether its `scopes_supported` lists `offline_access`. Claude only requests
     refresh tokens when it does.
6. **Add the connector in Claude:** claude.ai → Settings → Connectors → Add custom connector.
   - Name: `Tide`.
   - URL: `https://<app>/api/mcp/mcp`.
   - OAuth client: **Use your own OAuth client**, then enter the client ID and secret.
   - These settings can't be edited later; remove the connector and add it again to change
     them.
7. **Connect:** approve on the Tide consent page. Then on the connector's page, set each Tide
   tool to **Always allow**, except the ones that change Tide, which should ask first: `save_receipt`,
   `file_receipt`, `correct_receipt`, `set_transaction_categories`, `set_transaction_note` and
   `set_budget_cap`. To let Claude use them, also turn on **Receipts from Claude**, **Transactions
   from Claude** or **Budget caps from Claude** in Tide → Settings.
8. **Rate limit:** Vercel → Firewall → add a rate-limit rule for path prefix `/api/mcp`,
   for example 60 requests per minute per IP, returning 429. The code already caps
   ranges, rows (≤200 per search page) and request size, with `maxDuration` 30 s.
9. **Before relying on it:** check whether an OAuth token can change your email or password
   through Supabase Auth's `/auth/v1/user`. This is outside the database guard. Record the
   result in ADR 010.

## Turning it off

- **Quick:** remove `MCP_ALLOWED_USER_IDS` (or the client ID) in Vercel and redeploy. Every
  token is then rejected.
- **Full:** disconnect the connector in Claude, and delete the client (or your grant) under
  Supabase → OAuth Server.
