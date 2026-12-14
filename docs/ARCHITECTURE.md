# Architecture

Panda Tasker serves a React UI, a REST API, and an MCP endpoint from one Node.js application. They share domain services and PostgreSQL. Read this guide before extending a route or changing how the application stores workspace data. To try the examples, run the [local quickstart](../README.md#quickstart) with Node.js 22 or later and PostgreSQL 17 through Compose.

## Follow a request

```text
React workspace ── /api ───┐
REST client ────── /api ───┼── Auth guard ── Domain services ── PostgreSQL
MCP client ─────── /mcp ───┘                       │
                                                   └── Attachment storage
```

1. **Start at the workload.** The [API gateway](../src/workloads/apiGateway.ts) starts NestJS on the configured port. Vite serves the frontend as middleware in development. The production build serves frontend assets from `dist/frontend`.
2. **Follow the transport.** REST controllers use DTOs to validate requests. MCP registers JSON-RPC tools in its own service. Both pass work to the domain services. The [ClickUp CLI](../src/import-clickup.ts) initializes the application context for a live import and calls domain services directly.
3. **Check the actor and scope.** The app's guard resolves the request user before a REST or MCP handler runs. The development quickstart resolves the shared local administrator. In `AUTH_MODE=oauth`, the guard verifies the signed identity JWT forwarded by the proxy. Domain services check project access, including for bulk edits and attachment downloads. [Authentication and project access](AUTHENTICATION.md).
4. **Read or update the data.** TypeORM maps models to PostgreSQL tables. Services handle business rules and explicitly map responses. Multi-row writes such as bulk task edits commit with their activity records in a transaction.

| Code                                                             | Responsibility                                                          |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------- |
| [src/controllers](../src/controllers), [src/dto](../src/dto)     | HTTP routes and request shapes                                          |
| [src/services](../src/services), [src/modules](../src/modules)   | Business rules and NestJS dependency injection                          |
| [src/models](../src/models), [src/migrations](../src/migrations) | TypeORM entities and versioned schema changes                           |
| [frontend/src](../frontend/src)                                  | React, TanStack Router, Query and Table, shadcn/ui, dnd-kit, and Tiptap |

## Workspace data and queries

Projects define membership, tags, and custom fields. Lists belong to a project and define statuses, column layouts, and default views. Tasks belong to a list. A task may have one level of subtasks. Foreign keys and service checks enforce those relationships.

The task table uses a structured query. PostgreSQL computes totals and subtotals with the same filters as the result set before pagination. Numeric custom field values and results travel as decimal strings to preserve precision. Formulas use an expression parser and a restricted syntax tree. The app validates field references and compiles the expression to SQL for query results and aggregates.

PostgreSQL stores attachment metadata and activity, while the filesystem or an S3-compatible bucket stores the bytes. The two storage systems commit independently. Include both in a workspace backup.

Email uses a PostgreSQL outbox to record pending deliveries. The scheduler rechecks whether the recipient is still eligible and uses a database advisory lock to coordinate across replicas. An interrupted or ambiguous SMTP delivery is recorded as uncertain and requires operator review before a resend.

## Explore the REST API

Try these calls with the local quickstart running. The first returns the service name and health status. The second returns an array of projects, which is empty until you create one.

```bash
curl -fsS http://127.0.0.1:4000/api/health
curl -fsS http://127.0.0.1:4000/api/projects
```

Create a project with an authenticated admin in a shared workspace or with the local administrator in the quickstart:

```bash
curl -fsS http://127.0.0.1:4000/api/projects \
  -H 'Content-Type: application/json' \
  --data '{"name":"Website refresh"}'
```

The example URL uses the local mode. For a shared deployment, use the proxy's HTTPS URL and authenticate to the proxy before sending the request. The response includes the project's UUID. Use it with the list endpoint below. The [controllers](../src/controllers) and [DTOs](../src/dto) define the remaining route methods and fields.

| Area                  | Endpoint                                                                                                 |
| --------------------- | -------------------------------------------------------------------------------------------------------- |
| Identity              | `GET /api/context`                                                                                       |
| Projects and lists    | `GET /api/projects`, `GET /api/projects/:id/lists`                                                       |
| Tasks and totals      | `POST /api/lists/:id/tasks/query`, `POST /api/tasks`, `GET /api/tasks/:id`, `PATCH /api/tasks/:id`       |
| Comments and activity | `GET /api/tasks/:id/comments`, `GET /api/tasks/:id/activity`                                             |
| Attachments           | `GET /api/tasks/:id/attachments`, `POST /api/tasks/:id/attachments`, `GET /api/attachments/:id/download` |

### Global task search

`GET /api/tasks/search?q=release&offset=0` searches task titles, plain-text descriptions, and non-deleted comments in projects the authenticated user can access, including archived items. The query is a case-insensitive literal substring, with 2 to 200 characters after trimming. The optional non-negative integer `offset` defaults to 0.

The response contains `{ results, nextOffset }`. Results are ordered by match source (exact current or historical code, title, description, then comment), most recent task update, and task ID. Each page contains up to 30 unique tasks. Pass `nextOffset` to fetch the following page when it is a number. Each result includes the task ID, current code and title, its project and list, status, archive flag, description preview, and the strongest match with a short plain-text excerpt.

### Project and task references

`GET /api/projects/:id` and `GET /api/tasks/:id` accept a UUID or a case-insensitive code. Project creation and administrator updates accept a `code` of up to six letters or digits, starting with a letter. In MCP, project tools accept the project code in `projectId` and tools with a top-level `taskId` accept a code such as `PTS-123`. The `search` filter in a REST or MCP list query accepts a full current or historical task code along with the other list filters.

`project_codes` permanently reserves prefixes and `task_codes` maps each project UUID and number to its task UUID. Each record has one current code. The task counter advances transactionally with task creation or moves between projects. Alias lookup uses the task's current project to enforce access. The migration derives prefixes from the first six letters or digits of the normalized name, adds numeric suffixes for collisions, and assigns existing task numbers in creation order. Apply the migration with the previous application version stopped so every new task is written by a version that assigns codes.

Application errors contain `statusCode`, `errorCode`, and `message`, with `details` when available. Start with the error code. `VALIDATION_FAILED` points to the request body or parameters. An inaccessible project, list, or task can produce the same 404 as a missing record. Verify the signed user and their membership if the record exists. [Application error codes](../src/utils/error-codes.ts).
