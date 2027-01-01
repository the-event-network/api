# the-event-network-api

API Documentation:  
http://localhost:(port_number)/api-doc/

Before running the server, you must create the following environment variable:  
`NODE_ENV=swagger-test`

`NODE_ENV` will ensure that the Swagger tests return the expected results without affecting the main database.  
If you want to manipulate the main database, you should rename it, shut down the server, and restart it. This will allow the environment variable to reload.

## Data operations

Environment and runbook: [`docs/operations.md`](docs/operations.md).
Staging template: [`.env.staging.example`](.env.staging.example).

| Script | Purpose |
| --- | --- |
| `npm run db:backup` | Snapshot every collection to `backups/<database>-<UTC timestamp>.json.gz` (gitignored). Flags: `--out-dir`, `--uri`. |
| `npm run db:restore` | Restore a backup file. Flags: `--file <path>`, `--uri`, `--drop`. Requires `ALLOW_RESTORE=1` in production. |
| `npm run db:purge-fake` | Remove seed data. Dry-run by default; `--apply` deletes. Requires `ALLOW_PURGE_FAKE=1` in production. |
| `npm run seed:base` | Idempotent upsert of the curated categories (`src/seeder/categories.json`). Never drops collections. |
| `npm run seed` | **Dev-only, destructive**: drops every collection and loads fake data. Requires `ALLOW_DESTRUCTIVE_SEED=1` and `--confirm-drop`. |
