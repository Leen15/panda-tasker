# Integrations

Use MCP to let a client work with your task workspace, or use the ClickUp importer to bring an existing list into Panda Tasker. Both use the application's task services. The importer runs locally with database access, while MCP connects over HTTP.

## MCP

The Model Context Protocol (MCP) lets an assistant discover and call tools for reading and updating workspace data. Panda Tasker serves stateless Streamable HTTP at `/mcp`, using JSON-RPC requests over HTTP POST.

### Connect a client

1. **Start the app and choose a URL.** For a client on your machine, use `http://127.0.0.1:4000/mcp` with the local quickstart. The client needs network access to that address. In `AUTH_MODE=none`, it needs no credentials and has local administrator access.
2. **For a remote client, use the HTTPS proxy.** Configure [the gateway MCP route](AUTHENTICATION.md#set-up-panda-oauth-gateway) and add `https://tasks.example.com/mcp` to an OAuth-capable Streamable HTTP client. Complete sign-in and consent when prompted. The proxy authenticates the client request and sends a signed user assertion. Panda Tasker applies that user's project permissions.
3. **Discover and try a tool.** List tools in your client and call `list_projects`. On an empty workspace it should return no projects. After you create a project, the local administrator should see it in the result. In `AUTH_MODE=oauth`, a regular user only sees their projects.

To test local tool discovery without a client, send these two requests:

```bash
curl -fsS http://127.0.0.1:4000/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  --data '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"curl","version":"1.0"}}}'

curl -fsS http://127.0.0.1:4000/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  --data '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'
```

The first response gives server information and the negotiated protocol version. The second includes tool names and input schemas. Tools can query projects and tasks with totals, create and edit tasks, manage assignees and tags, post comments, and upload attachments. Send numeric custom field values as decimal strings.

For `upload_task_attachment`, supply `taskId`, `name`, `mimeType`, and `contentBase64`. The client needs access to the actual bytes and should encode them as plain Base64. Use the application's per-file limit and leave room for Base64 and JSON overhead in the proxy's request limit. Panda OAuth Gateway defaults to 1 MiB per MCP request and allows up to 16 MiB via `mcp_max_request_bytes`. Use the web app to upload a file that exceeds the MCP route's encoded request limit.

| Symptom                                                           | Check                                                                                                         |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| The local URL fails from a hosted client                          | Loopback refers to the client's own machine. Use the protected HTTPS URL instead.                             |
| A GET request to `/mcp` returns 405                               | Use Streamable HTTP POST. The app does not open a standalone GET event stream.                                |
| The proxy returns 401 or sends the client to a browser login page | Check that the client supports the proxy's MCP OAuth flow and is using the configured MCP route.              |
| The app returns `Origin is not allowed`                           | Add the exact client-sent origin to `MCP_ALLOWED_ORIGINS`. Requests without an Origin header pass this check. |

## Import from ClickUp

The importer uses the ClickUp API v2 to read selected lists. It runs from a development checkout with Node.js and installed dependencies. For a live import, use the destination database settings and apply all migrations first. Start with one source list so you can verify the mappings before importing more.

1. Store a ClickUp API token with permission to read the source list in your private environment as `CLICKUP_API_TOKEN`. When the application is in `AUTH_MODE=oauth`, set `IMPORT_USER_EMAIL` to an existing active Panda Tasker administrator for the live import. Have that administrator sign in first if the account has yet to be created.
2. Run `mkdir -p .data/imports` and save this example as `.data/imports/mapping.json`. Replace the numeric workspace and list IDs with your ClickUp IDs. Replace the sample custom field ID with the source field's ID or omit `fieldMapping`.

   ```json
   {
     "workspaceId": "1",
     "subtasks": "nest",
     "lists": [
       {
         "sourceListId": "123",
         "project": { "key": "demo", "name": "Demo project" },
         "list": { "key": "backlog", "name": "Backlog" },
         "statusMapping": {
           "in progress": { "name": "In progress", "category": "active" }
         },
         "fieldMapping": {
           "source-number-field-id": { "name": "Estimate", "type": "number" }
         }
       }
     ]
   }
   ```

   Project and list keys identify stable destinations. To consolidate several source lists into one destination, reuse its keys and use identical destination definitions. Add an `id` to target an existing project or list by UUID. Map statuses by ClickUp ID or name, with an optional `*` fallback. Custom fields are mapped by source ID and can use `"skip": true`. The top-level `assigneeMapping` maps source identities to existing assignable app users or to `null` to skip.

   Set `subtasks` to `nest` for one level of subtasks, `flatten` to import children as top-level tasks, or `exclude` to skip children. Unresolvable parents in `nest` mode produce top-level tasks and a warning.

3. Preview the import and inspect the report for expected destinations, counts, conversions, and warnings.

   ```bash
   npm run import:clickup -- --config .data/imports/mapping.json \
     --dry-run --report .data/imports/dry-run.json
   ```

   The preview reads ClickUp and does not connect to PostgreSQL or download attachment contents. Confirm destination UUIDs separately when targeting existing records. Keep mappings and reports with real data private.

4. Back up the destination if it already contains data. Run the import, then open the destination list and compare its tasks, statuses, fields, comments, and sample attachments with the source.

   ```bash
   npm run import:clickup -- --config .data/imports/mapping.json \
     --report .data/imports/import.json
   ```

The importer records source IDs so you can resume after an interruption with the same configuration. A rerun reads the current source snapshot and may overwrite previously imported properties. It can import tasks, statuses, tags, dates, custom values, comments, attachments, and supported list columns. Simple arithmetic formulas can be translated. Unsupported formulas may fall back to their current static values with a warning. Field-change history and data omitted by the ClickUp API are outside the import.

If ClickUp refuses a request, verify the token and its access to the specified workspace and list. If the real import fails after a successful preview, check migrations, destination IDs, attachment storage access, and the active administrator setting. Correct the cause before rerunning with the same mapping.
