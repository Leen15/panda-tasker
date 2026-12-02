# Contributing to Panda Tasker

These guidelines apply throughout the repository. See the [README](README.md) for local setup, the [usage guide](docs/USAGE.md) for product behavior, and the [architecture guide](docs/ARCHITECTURE.md) for code and data boundaries. Update the relevant documentation when behavior changes.

## Development checks

With the development dependencies installed and local PostgreSQL running, use:

```bash
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
```

Run `npm run test:e2e` for changes to browser workflows. Use `npm run format` to apply the repository's Prettier rules. Unit and integration tests use a dedicated database configured by `POSTGRES_TEST_DB`, defaulting to `panda_tasker_test`. Keep that database separate from development data. Check the configured port before starting a development server.

## Backend conventions

- Keep controllers thin. Validate input with DTOs and reuse domain services across REST, MCP, and the importer. Map entities to response objects explicitly.
- Use strict TypeScript and `.js` extensions for relative backend imports. Keep one entity per file and use kebab-case filenames.
- Use plural snake_case tables and explicit foreign-key deletion rules. Generate schema migrations with `npm run migration:generate -- src/migrations/DescriptiveName`, review the generated migration, and apply it locally using `npm run migration:run`. Keep TypeORM schema synchronization disabled.
- Validate scope and access for client-supplied identifiers. Use application exceptions and codes from [error-codes.ts](src/utils/error-codes.ts). Sanitize rich text before storing it.
- Make bulk changes and their activity records atomic. Keep numeric calculations in PostgreSQL or `decimal.js` and derive aggregates from the same filters as the result set. Parse and validate formulas before compilation.

## Frontend conventions

- Use existing shadcn/ui components and Lucide icons. Preserve the compact desktop task table and the responsive mobile layout.
- Use TanStack Query for optimistic edits, with saving and error states and rollback on failure. Invalidate related data at the smallest useful scope.
- Keep project, list, and task views directly addressable. Present and verify features through their real data flows.
- Keep documentation and code comments in English. Supply credentials through the environment and keep them out of source control.
