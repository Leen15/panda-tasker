# Authentication and project access

Panda Tasker can run as a private, single-user workspace without a login. To share it, put an identity-aware reverse proxy in front of it. The proxy handles sign-in with an identity provider using OAuth/OpenID Connect (OIDC). It then sends Panda Tasker a signed JSON Web Token (JWT) identifying the user. Panda Tasker verifies that assertion and looks up the user's permissions in PostgreSQL.

## Choose a mode

| `AUTH_MODE` | Web app, REST, and MCP                                                                                                                                   | Where to use it                                                                       |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `none`      | No sign-in. REST and MCP requests all act as the same local administrator. The app creates or reuses the local user on the first request that needs one. | Personal use on loopback. Never publish this mode or rely on it to distinguish users. |
| `oauth`     | An OAuth/OIDC identity proxy protects the browser UI and forwards a signed identity JWT. Panda Tasker verifies the JWT for REST and MCP.                 | Shared or remotely accessible installations.                                          |

The app defaults to `none` outside production. In production, a missing or invalid mode stops startup. The repository's local Docker Compose app profile explicitly supplies `none` by default. In local mode, `LOCAL_USER_NAME` defaults to `Local user` and `LOCAL_USER_EMAIL` defaults to the built-in loopback account. The development server binds to `127.0.0.1`. Production listens on all interfaces inside the container, so restrict where you publish it.

The REST health check, `GET /api/health`, bypasses the app's auth guard. The HTML shell and static assets are served outside that guard. Put the entire site, including `/api` and `/mcp`, behind the proxy, and keep the upstream port private.

## How identity becomes project access

1. **The proxy authenticates the user.** Its policy decides which accounts can reach each route. For an allowed request it writes the signed assertion to the configured header, which defaults to `X-Gateway-Identity`. It must strip client-supplied copies of that header before forwarding.
2. **Panda Tasker checks the assertion.** It fetches the proxy's public signing keys from the configured JSON Web Key Set (JWKS) URL. It accepts signatures from the configured algorithm list and requires a matching issuer (`iss`) and audience (`aud`), expiry (`exp`), issued-at (`iat`), subject (`sub`), and email. JWT time validation allows five seconds of clock tolerance and checks `nbf` when present. The app trims and lowercases the email, requires an allowlist match, and rejects an explicit `email_verified: false`. Proxies should verify the email before signing because the app accepts an absent `email_verified` claim.
3. **The app links or creates the account by email.** The normalized email is the database key. The JWT subject is required but does not link accounts. If the identity provider changes a user's email and both allowlists permit the new address, the app sees a different account. The optional `name` claim supplies the display name, with the email as fallback. Each verified request refreshes the display name and last-login time. An inactive account still receives HTTP 403.
4. **Bootstrap the first administrator.** Put your sign-in address in both `AUTH_ALLOWED_EMAILS` and `ADMIN_EMAILS` before signing in. The first visitor has no automatic administrator privileges. Each account listed in `ADMIN_EMAILS` is promoted on a verified request. Removing an address from `ADMIN_EMAILS` leaves the stored role in place. Use **Administration** to change it afterward. The app prevents removal or deactivation of the last active administrator.
5. **Grant project access.** Ask collaborators to sign in once so their active accounts appear in **Administration**. New users outside `ADMIN_EMAILS` start as regular users without projects. Add them to the projects they need in **Administration** or in a project's member editor. Active members can manage content in those projects. Administrators can create projects, manage users and memberships, and access every project. REST and MCP enforce the same project access as the UI.

| Panda Tasker variable       | Value in `oauth` mode                                                                                                                                                                                                                     |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AUTH_PROXY_JWT_HEADER`     | Defaults to `X-Gateway-Identity`. Header names are case-insensitive. The request must contain exactly one value.                                                                                                                          |
| `AUTH_PROXY_JWKS_URL`       | Required. The proxy's public key endpoint, reachable from the app. Use HTTPS. HTTP is accepted on loopback outside production.                                                                                                            |
| `AUTH_PROXY_JWT_ISSUER`     | Required. The exact signed `iss` claim, including any trailing slash.                                                                                                                                                                     |
| `AUTH_PROXY_JWT_AUDIENCE`   | Required. The expected audience in the signed `aud` claim. Use a distinct audience per application.                                                                                                                                       |
| `AUTH_PROXY_JWT_ALGORITHMS` | Defaults to `EdDSA`. Set a comma-separated list of asymmetric algorithms from `EdDSA`, `Ed25519`, `ES256`, `ES384`, `ES512`, `RS256`, `RS384`, `RS512`, `PS256`, `PS384`, and `PS512`. Use the algorithms your proxy actually signs with. |
| `AUTH_ALLOWED_EMAILS`       | Required nonempty comma-separated list of sign-in addresses. Both the proxy policy and this allowlist must allow the user.                                                                                                                |
| `AUTH_LOGOUT_URL`           | Optional absolute HTTPS URL or same-origin path beginning with a single slash. The user menu shows Sign out when configured. The proxy handles session termination.                                                                       |
| `ADMIN_EMAILS`              | Defaults to empty. Comma-separated bootstrap administrators. Include at least one allowed account when starting with an empty database.                                                                                                   |
| `MCP_ALLOWED_ORIGINS`       | Optional comma-separated exact origins for requests with an `Origin` header. Leave empty for clients that omit the header.                                                                                                                |

## Set up Panda OAuth Gateway

[Panda OAuth Gateway](https://github.com/Leen15/panda-oauth-gateway) is the suggested proxy for browser sign-in and remote MCP. The routes below use its native EdDSA identity JWT. The browser route covers the UI and REST. The more specific `/mcp` route uses MCP OAuth.

1. Prepare an HTTPS gateway with Valkey and a Google OIDC web client. Direct both `auth.example.com` and `tasks.example.com` to the gateway. Register `https://auth.example.com/auth/callback` with Google. Use the actual hostnames and the Google accounts you intend to allow. Make Panda Tasker reachable inside the proxy's private network at `http://panda-tasker:4000`, or substitute its private origin. [Gateway HTTPS quickstart](https://github.com/Leen15/panda-oauth-gateway/blob/main/docs/QUICKSTART.md).
2. Add the following to the gateway's private environment. Replace the secret placeholder with the output of `openssl rand -base64 32` and keep that value stable across restarts and replicas. Set the Google credentials in the gateway environment as described in its quickstart.

   ```dotenv
   GATEWAY_PUBLIC_URL=https://auth.example.com
   GATEWAY_ROUTES_FILE=/etc/panda/routes.json
   GATEWAY_SHARED_SECRET=REPLACE_WITH_GENERATED_BASE64_SECRET
   ```

3. Save this JSON as the gateway routes file at the path above. If you use the gateway's Compose file, set `GATEWAY_ROUTES_HOST_FILE` to your host-side JSON file. Compose mounts it at `/etc/panda/routes.json`. Replace the two uppercase email placeholders with the actual lowercase addresses in both routes. If you only need browser and REST access, omit the MCP route object.

   ```json
   {
     "routes": [
       {
         "host": "tasks.example.com",
         "path_prefix": "/mcp",
         "upstream": "http://panda-tasker:4000",
         "mode": "mcp",
         "allowed_emails": ["OWNER_EMAIL", "COLLABORATOR_EMAIL"],
         "mcp_tool_policy": "allow_all",
         "identity_header": "X-Gateway-Identity",
         "identity_algorithm": "EdDSA",
         "identity_audience": "tasks.example.com"
       },
       {
         "host": "tasks.example.com",
         "path_prefix": "/",
         "upstream": "http://panda-tasker:4000",
         "mode": "browser",
         "allowed_emails": ["OWNER_EMAIL", "COLLABORATOR_EMAIL"],
         "identity_header": "X-Gateway-Identity",
         "identity_algorithm": "EdDSA",
         "identity_audience": "tasks.example.com"
       }
     ]
   }
   ```

   Use the same `identity_audience` for both routes. If you set `identity_issuer`, use a hostname such as `auth.example.com` and set `AUTH_PROXY_JWT_ISSUER` to that exact value. With the override omitted, the issuer is the origin of `GATEWAY_PUBLIC_URL`.

   The gateway strips inbound copies of configured identity headers and signs a fresh assertion after authorization. `allow_all` permits all tool names at the gateway. Panda Tasker still checks project permissions. To block specific tools at the gateway, replace `mcp_tool_policy` with a nonempty `mcp_denied_tools` list. [Gateway route policy](https://github.com/Leen15/panda-oauth-gateway/blob/main/docs/PROXY_POLICIES.md).

4. Add the settings below to the Panda Tasker deployment environment, along with your database settings. Substitute the same email addresses and route claims. The app fetches keys from the gateway auth hostname and expects the task hostname as the audience. Restart both services after configuration changes. [Gateway identity JWT and JWKS](https://github.com/Leen15/panda-oauth-gateway/blob/main/docs/IDENTITY_JWT.md).

   ```dotenv
   AUTH_MODE=oauth
   AUTH_PROXY_JWT_HEADER=X-Gateway-Identity
   AUTH_PROXY_JWT_ALGORITHMS=EdDSA
   AUTH_PROXY_JWKS_URL=https://auth.example.com/.well-known/jwks.json
   AUTH_PROXY_JWT_ISSUER=https://auth.example.com
   AUTH_PROXY_JWT_AUDIENCE=tasks.example.com
   AUTH_ALLOWED_EMAILS=OWNER_EMAIL,COLLABORATOR_EMAIL
   ADMIN_EMAILS=OWNER_EMAIL
   AUTH_LOGOUT_URL=https://auth.example.com/logout
   APP_PUBLIC_URL=https://tasks.example.com
   ```

5. Check the public key endpoint and sign in at the task hostname. The key set should contain an Ed25519 public key. The owner should see **Administration**. Select **Sign out** in the user menu and confirm on the gateway page.

   ```bash
   curl -fsS https://auth.example.com/.well-known/jwks.json
   curl -i https://tasks.example.com/mcp
   ```

   With the MCP route enabled, the second request should return HTTP 401 with a Bearer challenge and a resource metadata URL. Point an OAuth-capable Streamable HTTP client at `https://tasks.example.com/mcp`. Complete Google sign-in and consent, then list tools. The client presents its resource-bound OAuth access token to the gateway. The gateway validates it and sends a signed identity assertion upstream. [Gateway MCP OAuth flow](https://github.com/Leen15/panda-oauth-gateway/blob/main/docs/MCP_OAUTH.md).

## Set up Pomerium Core

This example adds a browser and REST route to a working Pomerium Core deployment. You need DNS and TLS for `tasks.example.com`, an identity provider or Pomerium's hosted Authenticate service, and a private network route from Pomerium to Panda Tasker. [Pomerium Core setup and JWT verification](https://www.pomerium.com/docs/get-started/fundamentals/core/jwt-verification).

1. Generate a P-256 signing key with `openssl ecparam -genkey -name prime256v1 -noout -out ec_private.pem`. Keep it private and mount it read-only at `/pomerium/ec_private.pem` in Pomerium. Add the following to its configuration. Merge the route into your existing `routes` array and replace the email placeholders with the permitted addresses.

   ```yaml
   signing_key_file: /pomerium/ec_private.pem

   routes:
     - from: https://tasks.example.com
       to: http://panda-tasker:4000
       pass_identity_headers: true
       jwt_issuer_format: hostOnly
       policy:
         - allow:
             or:
               - email:
                   is: OWNER_EMAIL
               - email:
                   is: COLLABORATOR_EMAIL
   ```

2. Set the matching values in the Panda Tasker environment and restart both services. The example uses the **route's** JWKS endpoint for Core and hostname-only issuer format. If the route's issuer format differs, use the actual signed claim value. [Core route claims and JWKS example](https://www.pomerium.com/docs/guides/jenkins).

   ```dotenv
   AUTH_MODE=oauth
   AUTH_PROXY_JWT_HEADER=X-Pomerium-Jwt-Assertion
   AUTH_PROXY_JWT_ALGORITHMS=ES256
   AUTH_PROXY_JWKS_URL=https://tasks.example.com/.well-known/pomerium/jwks.json
   AUTH_PROXY_JWT_ISSUER=tasks.example.com
   AUTH_PROXY_JWT_AUDIENCE=tasks.example.com
   AUTH_ALLOWED_EMAILS=OWNER_EMAIL,COLLABORATOR_EMAIL
   ADMIN_EMAILS=OWNER_EMAIL
   AUTH_LOGOUT_URL=/.pomerium/sign_out
   APP_PUBLIC_URL=https://tasks.example.com
   ```

3. Fetch `https://tasks.example.com/.well-known/pomerium/jwks.json` from the app network and confirm that it returns the P-256 public key. Open `https://tasks.example.com` and sign in as the owner. A browser session on this route can call the REST API and MCP endpoint. An OAuth MCP client needs a route that supports its authentication flow and forwards the required assertion. Pomerium documents an MCP server route for that purpose. Before using it with this app, verify that it reaches upstream `/mcp` and forwards the expected ES256 assertion, including the same issuer, audience, and allowlisted email. Panda Tasker uses one issuer and audience for both REST and MCP. [Pomerium MCP server routes](https://www.pomerium.com/docs/capabilities/mcp/protect-mcp-server).

## Verify and troubleshoot

- With the owner signed in, open `/api/context` on your task hostname and check that `isAdmin` is `true`. Sign in as a collaborator in a separate browser session and grant them access to one project. They should see that project after refresh. Other projects stay hidden, including when requested by ID.
- **Startup error.** Check the setting named in the startup error and confirm that the required `oauth` settings are present. If you used the local app profile, switch to the [deployment example](SELF-HOSTING.md#deploy-the-application-image), which passes the complete app environment.
- **REST or MCP returns `AUTH_REQUIRED` (401).** The request reached Panda Tasker without the signed header. Check proxy routing and identity header settings. Configure API and MCP clients to authenticate to the proxy. The app does not exchange OAuth tokens or accept them directly as identity.
- **`AUTH_INVALID` (401).** Check for duplicate identity headers and verify the signing algorithm, public key endpoint, exact issuer and audience, clock, and Panda Tasker email allowlist. Check the proxy logs for denials before a request reaches the app.
- **`USER_INACTIVE` (403) or an empty project list.** An administrator can restore activation or review project memberships in **Administration**.
- **MCP returns `Origin is not allowed` (403).** Add the exact value sent by the client, including scheme and any port, to `MCP_ALLOWED_ORIGINS`. [MCP request examples](INTEGRATIONS.md#mcp).
