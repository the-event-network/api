# the-event-network-api

API Documentation:  
http://localhost:(port_number)/api-doc/

Before running the server, you must create the following environment variable:  
`NODE_ENV=swagger-test`

`NODE_ENV` will ensure that the Swagger tests return the expected results without affecting the main database.  
If you want to manipulate the main database, you should rename it, shut down the server, and restart it. This will allow the environment variable to reload.

## Data operations

Environment and runbook: [`docs/operations.md`](docs/operations.md).
Staging template: [`.env.staging.example`](.env.staging.example). Run scripts from `apps/api` (Node `>=20.19.0`).

| Script | Purpose |
| --- | --- |
| `npm run db:backup` | Snapshot every collection to `backups/<database>-<UTC timestamp>.json.gz` (gitignored). Flags: `--out-dir`, `--uri`. |
| `npm run db:restore` | Restore a backup file. Flags: `--file <path>`, `--uri`, `--drop`. Requires `ALLOW_RESTORE=1` in production. |
| `npm run db:purge-fake` | Remove seed data. Dry-run by default; `--apply` deletes and requires `ALLOW_PURGE_FAKE=1` in production. Flags: `--apply`, `--dry-run`, `--uri`. |
| `npm run seed:base` | Idempotent upsert of the curated categories (`src/seeder/categories.json`). Never drops collections. Flags: `--uri`. |
| `npm run seed:curated` | Idempotent, non-destructive seed of the curated AR/MX/US dataset (`src/seeder/curated/*.json`): 32 disabled people, 24 past events (9 AR, 7 MX, 8 US) with attendees, comments and ratings. Dry-run by default; `--apply` writes and invalidates `events:*` in Redis. Flags: `--apply`, `--dry-run`, `--uri`. Curated accounts are disabled and are not targeted by `db:purge-fake` or `security:disable-seed-users`. |
| `npm run security:disable-seed-users` | Applies by default (disables seed accounts and rotates passwords). Preview with `-- --dry-run`. No staging/production guard: verify `MONGODB_URI` first. |
| `npm run seed` | **Dev-only, destructive**: drops every collection and loads fake data. Requires `ALLOW_DESTRUCTIVE_SEED=1` and `--confirm-drop`. |
