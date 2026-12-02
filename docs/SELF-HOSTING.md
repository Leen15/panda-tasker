# Self-hosting Panda Tasker

Use the local Compose stack to try the complete app, or run the application image with your own PostgreSQL database and private attachment storage. For remote or shared access, configure `AUTH_MODE=oauth` behind an identity-aware HTTPS proxy. The proxy handles OAuth/OIDC sign-in and Panda Tasker verifies the signed identity JWT it forwards.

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

## Run locally with Docker

You need Docker with the Compose plugin, a checkout of this repository, and free host ports 4000 and 5432. Run this stack on a trusted development machine. Compose binds the application to loopback and publishes the development database port on the host.

```bash
cp .env.example .env
docker compose up -d --wait postgres
docker compose --profile app build app
docker compose --profile app run --rm app npm run migration:run:prod
docker compose --profile app up -d app
curl -fsS --retry 10 --retry-connrefused http://127.0.0.1:4000/api/health
```

The migration command creates the application tables. The probe should return `{"status":"ok","service":"panda-tasker"}`. Open <http://127.0.0.1:4000> and create a project to check database access. This profile runs the production image with explicit local authentication and forwards only the environment settings declared in the Compose file. Use the deployment steps below for `oauth` mode or SMTP configuration.

If the host ports are busy, set `PORT` or `POSTGRES_PORT` in `.env` before starting. Use the new application port in the health URL. The app container still connects to PostgreSQL on port 5432 inside Compose. To stop both services and keep the named database and upload volumes, run:

```bash
docker compose --profile app stop app postgres
```

## Deploy the application image

1. **Prepare the dependencies.** Provision a PostgreSQL 17 database and an account that can create and update its schema. The examples assume the database is reachable from the Docker container. Prepare the HTTPS proxy and choose a persistent location for attachments. [Proxy examples and admin setup](AUTHENTICATION.md).
2. **Choose an image.** Pull the release with `docker pull ghcr.io/leen15/panda-tasker:0.1`. For repeatable deploys, pin the full release tag or image digest.
3. **Create a private deployment environment file.** The image sets `NODE_ENV=production` and `WORKLOAD=api-gateway`. Save the following settings as `.env.deploy`, replace the database values, then add the `AUTH_MODE=oauth` settings from the authentication guide. Give the app container network access to the database and to the proxy's HTTPS JWKS endpoint.

   ```dotenv
   POSTGRES_HOST=db.example.com
   POSTGRES_PORT=5432
   POSTGRES_DB=panda_tasker
   POSTGRES_USER=panda_tasker
   POSTGRES_PASSWORD=REPLACE_WITH_DATABASE_PASSWORD
   APP_PUBLIC_URL=https://tasks.example.com
   ```

   PostgreSQL uses TLS with certificate verification by default. Set `POSTGRES_SKIP_SSL=true` only for a trusted private connection that does not use TLS. Keep the environment file readable only by the operator.

4. **Apply migrations and start the app.** This example assumes the HTTPS proxy runs on the Docker host and can reach `http://127.0.0.1:4000`. Use that address in the selected proxy route. When the proxy is also containerized, put both containers on a shared private Docker network, use the app's container name as the upstream, and omit the host port publication.

   ```bash
   docker run --rm --env-file .env.deploy      ghcr.io/leen15/panda-tasker:0.1 npm run migration:run:prod

   docker run -d --name panda-tasker --env-file .env.deploy      -e PORT=4000 -p 127.0.0.1:4000:4000      --mount type=volume,source=panda-tasker-uploads,target=/app/.data/uploads      ghcr.io/leen15/panda-tasker:0.1

   curl -fsS --retry 10 --retry-connrefused http://127.0.0.1:4000/api/health
   ```

   A healthy app returns HTTP 200 on the probe. Open the public HTTPS URL and sign in as the bootstrap administrator to check the proxy and application together.

5. **Back up and upgrade.** Save PostgreSQL and the attachment volume or bucket together. Before switching versions, apply pending migrations using the new image and the same database settings. Replace the app container using the same environment and upload volume. Check the probe and sign in after the change.

If startup fails, use `docker logs --tail 100 panda-tasker`. Connection errors usually point to database DNS, port, or TLS settings. Errors about missing tables mean migrations need to run against the same database as the app. For sign-in failures, see [authentication troubleshooting](AUTHENTICATION.md#verify-and-troubleshoot).

## Attachment storage

The app stores attachment metadata in PostgreSQL and file bytes separately. With the default `local` driver, files go into `ATTACHMENT_LOCAL_DIR` (default `.data/uploads`). The image runs as the non-root `node` user. If you use a bind mount, make its destination writable by that user. The file size limit defaults to 20 MiB (`ATTACHMENT_MAX_BYTES=20971520`).

To use S3-compatible storage, create the bucket first and configure the application:

```dotenv
ATTACHMENT_STORAGE=s3
S3_BUCKET=panda-tasker-uploads
S3_REGION=us-east-1
```

For a provider with a custom API origin, also set `S3_ENDPOINT` and enable `S3_FORCE_PATH_STYLE=true` if your provider requires path-style addressing. The AWS SDK credential chain supplies credentials. Give the app permission to put, read, and delete objects in the bucket. Upload and download a small file to verify access. Changing the driver requires moving existing files to the new storage too.

For local S3 development, set development credentials in `MINIO_ROOT_USER` and `MINIO_ROOT_PASSWORD` in `.env`, then run `docker compose --profile storage up -d --build minio`. Create the bucket in the console at <http://127.0.0.1:4901>. The S3 API is at `http://127.0.0.1:4900` from the host or `http://minio:9000` from Compose. Set the development credentials in the AWS SDK environment and use `npm run test:storage:s3` for a loopback storage check.

## Email

Email delivery is off by default. To enable it, get credentials and an approved sender from an SMTP provider. Set `APP_PUBLIC_URL` to the URL users visit so task links point to the deployed workspace.

```dotenv
NOTIFICATIONS_ENABLED=true
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=REPLACE_WITH_SMTP_USERNAME
SMTP_PASSWORD=REPLACE_WITH_SMTP_PASSWORD
MAIL_FROM=REPLACE_WITH_APPROVED_SENDER
APP_PUBLIC_URL=https://tasks.example.com
NOTIFICATIONS_TIMEZONE=Europe/Rome
REMINDER_TIME=07:00
REMINDER_DAYS_BEFORE=[1,0]
```

This example uses STARTTLS. Use `SMTP_SECURE=true` with your provider's implicit TLS endpoint. The schedule sends eligible reminders on the day before and the day of a due date, at or after 07:00 in the configured time zone. `REMINDER_DAYS_BEFORE=[]` disables reminders at the environment level. Check **System settings** for database overrides, which take precedence.

Run `npm run email:preview` from a development checkout to render local previews without sending mail. If delivery stays disabled, check that every SMTP field and the public URL are set. If one user misses a notification, check their task assignment and **Settings → Notifications** preferences.
