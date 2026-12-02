![Panda Tasker, self-hosted task management. The panda logo sits beside the Northstar launch checklist.](docs/assets/panda-tasker-banner.png)

**Run your own task workspace. Organize projects, track estimates and costs, and connect your tools through REST or MCP.**

[Run with Docker](#run-with-docker) · [See it in action](#see-it-in-action) · [Self-hosting](docs/SELF-HOSTING.md) · [Connect an MCP client](docs/INTEGRATIONS.md#mcp)

## Why it exists

A launch checklist might start with a handful of tasks. Soon you need someone to review a mockup, a way to hand off a batch of fixes, and a cost estimate for the work still open. Panda Tasker keeps those details in the same workspace you use to get the work done.

- **Give each list its own workflow.** Organize work in projects and lists with their own statuses. Create tags and custom fields once and reuse them across a project.
- **Work directly from the list.** Edit cells, mark tasks done in place, drag to reorder, or move several tasks at once. Filter and group the table, then save the view you want to come back to.
- **Keep the context attached.** Give a task assignees, dates, subtasks, a rich-text brief with inline images, attachments, and comments. The activity feed records changes.
- **See what the remaining work costs.** Enter hours and rates, calculate costs with a formula, and sum every task that matches the current filters, including results on other query pages.
- **Connect the tools you already use.** Read and update tasks through REST or MCP, import selected lists from ClickUp, and enable email reminders when you need them.

## See it in action

The workspace shows progress across projects, draws attention to overdue and upcoming work, and puts your assigned tasks within reach.

[![Desktop workspace showing progress, deadlines, and assigned tasks across three demo projects](docs/demo/desktop-overview.png)](docs/demo/desktop-overview.png)

On your phone, browse tasks grouped by status and open a task to review its description and inline images.

[![Mobile checklist and task details side by side in dark mode](docs/demo/walkthrough/mobile-side-by-side.png)](docs/demo/walkthrough/mobile-side-by-side.png)

[Follow the full demo](docs/DEMO.md) from an empty workspace through task handoff and a filtered cost estimate.

## Run with Docker

Save this as `compose.yaml` in an empty directory. Docker Compose pulls the
release image and runs PostgreSQL on the private Compose network.

```yaml
services:
  postgres:
    image: postgres:17-alpine
    environment:
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: postgres
      POSTGRES_DB: panda_tasker
    volumes:
      - postgres_data:/var/lib/postgresql/data
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U postgres -d panda_tasker']
      interval: 5s
      timeout: 5s
      retries: 10

  app:
    image: ghcr.io/leen15/panda-tasker:0.1
    environment:
      PORT: '4000'
      AUTH_MODE: none
      POSTGRES_HOST: postgres
      POSTGRES_PORT: '5432'
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: postgres
      POSTGRES_DB: panda_tasker
      POSTGRES_SKIP_SSL: 'true'
    ports:
      - '127.0.0.1:4000:4000'
    volumes:
      - uploads_data:/app/.data/uploads
    depends_on:
      postgres:
        condition: service_healthy

volumes:
  postgres_data:
  uploads_data:
```

```sh
docker compose up -d --wait postgres
docker compose run --rm app npm run migration:run:prod
docker compose up -d --wait app
curl -fsS http://127.0.0.1:4000/api/health
```

Open <http://127.0.0.1:4000> and create a project. This loopback setup uses
`AUTH_MODE=none` and local database credentials. Run `docker compose down` to
stop the services and keep the database and upload volumes. The `main` tags are
development builds.

See the [self-hosting guide](docs/SELF-HOSTING.md) to set up shared access.

## Quickstart

You need Git, Node.js 22 or later, npm 11, and Docker with the Compose plugin. Start Docker and make sure ports 4000 and 5432 are free. The local stack uses development database credentials and publishes PostgreSQL on the host. Run it on a trusted machine and network.

### 1. Start PostgreSQL and Panda Tasker

```bash
git clone https://github.com/Leen15/panda-tasker.git
cd panda-tasker
cp .env.example .env
npm ci
docker compose up -d --wait postgres
npm run migration:run
npm run start:dev
```

[Use Docker for the app too](docs/SELF-HOSTING.md#run-locally-with-docker) if you prefer a containerized setup.

### 2. Create your first task

Open <http://127.0.0.1:4000>, choose **New project**, then add a list and a task. In another terminal, check that the API is responding.

```bash
curl -fsS http://127.0.0.1:4000/api/health
```

Expect `{"status":"ok","service":"panda-tasker"}`. If port 4000 is busy, start the app with `PORT=4100 npm run start:dev` and use port 4100. If port 5432 is busy, set `POSTGRES_PORT=5433` in `.env` before starting Compose. Stop the app with Ctrl+C and run `docker compose stop postgres` to stop the database and keep your data.

## How it works

The web app, REST API, and MCP endpoint share an application server. PostgreSQL stores workspace data. Attachments use a local directory by default and can use S3-compatible storage.

| Setup                | How access works                                                                                                                                                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Local workspace**  | `AUTH_MODE=none` uses one administrator identity for the web app, REST, and MCP. Keep this mode on loopback.                                                                                                                          |
| **Shared workspace** | `AUTH_MODE=oauth` verifies a signed identity JWT from an HTTPS proxy. The proxy handles sign-in, and Panda Tasker applies project membership. See the [Panda OAuth Gateway setup](docs/AUTHENTICATION.md#set-up-panda-oauth-gateway). |

[.env.example](.env.example) lists the available settings. See [Self-hosting](docs/SELF-HOSTING.md) for deployment, storage, email and backups, and [Authentication](docs/AUTHENTICATION.md) for the JWT settings, sign-in allowlist and administrator setup.

## Documentation

| I want to…                                                                | Read                                     |
| ------------------------------------------------------------------------- | ---------------------------------------- |
| Watch the product before installing it                                    | [Visual walkthrough](docs/DEMO.md)       |
| Create a workspace, save a view, or calculate totals                      | [Using Panda Tasker](docs/USAGE.md)      |
| Deploy with Docker, apply migrations, or configure file storage and email | [Self-hosting](docs/SELF-HOSTING.md)     |
| Set up sign-in or share selected projects                                 | [Authentication](docs/AUTHENTICATION.md) |
| Connect an MCP client or import ClickUp lists                             | [Integrations](docs/INTEGRATIONS.md)     |
| Find the code behind a request                                            | [Architecture](docs/ARCHITECTURE.md)     |

See the [documentation index](docs/README.md) for all guides.

## Contributing

Use the quickstart to set up a local checkout. The [contributing guide](CONTRIBUTING.md) covers contribution terms, development checks, and releases.

## License

Panda Tasker is [fair source](https://fair.io) under the [Functional Source License 1.1, Apache 2.0 Future License](LICENSE) ([FSL](https://fsl.software)). Use, modify, and self-host it for free, including for internal business use and paid installation or consulting. Offering a competing commercial product or service requires a commercial license. Request one through the [maintainer's GitHub profile](https://github.com/Leen15). Each version becomes available under Apache 2.0 two years after its release.
