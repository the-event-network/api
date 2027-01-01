# Operations runbook

Data safety, staging and production procedures for `apps/api`.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | `development`, `test`, `staging`, `production`. With `staging` the API and scripts require a database name ending in `_staging`; with `production` a `_staging` database is rejected. |
| `MONGODB_URI` | MongoDB connection string; the database name is the path segment before `?`. |
| `REDIS_URL` | Redis connection string; staging uses a distinct DB index (`/1`). |
| `PORT`, `ORIGIN`, `TRUST_PROXY` | HTTP listener and proxy settings. |
| `JWT_SECRET` | Token signing secret (per environment). |
| `CLOUDINARY_*`, `TWILIO_*`, `EMAIL_*` | Third-party credentials (placeholders in the templates). |
| `GEOCODER_USER_AGENT`, `GEOCODER_CONTACT_EMAIL`, `GEO_BACKFILL_DEFAULT_COUNTRY` | Geocoder and backfill defaults (`MX`). |
| `ALLOW_DESTRUCTIVE_SEED` | Set to `1` to permit drop-all seeding (still requires `--confirm-drop`). Keep `0` everywhere except disposable dev DBs. |
| `ALLOW_PURGE_FAKE` | Set to `1` to permit `db:purge-fake --apply` in production. Keep `0` unless performing the gated purge. |
| `ALLOW_RESTORE` | Set to `1` to permit `db:restore` in production. Keep `0` unless performing a restore. |

## Staging setup

1. On the staging host, copy `.env.staging.example` to `.env` and fill the placeholders (Mongo host, Redis host/index, JWT, Cloudinary, Twilio, email, `ORIGIN`).
2. Use a dedicated database named `eventnetwork_staging` (any name ending in `_staging`). Keep `NODE_ENV=staging` and `ALLOW_DESTRUCTIVE_SEED=0`.
3. Start the API (`npm start`). The env guard runs before `mongoose.connect` and refuses to start if the database name does not end in `_staging`.
4. Seed the empty staging database with the idempotent category seed:
   `npm run seed:base`
   Output: `seed:base created=35 existing=0 total=35`; a second run reports `created=0`.
5. Never run destructive `npm run seed` against staging or production.

## Backup

```sh
npm run db:backup
npm run db:backup -- --out-dir /var/backups/eventnetwork --uri "$MONGODB_URI"
```

- Writes `<out-dir>/<database>-<YYYYMMDDTHHmmssZ>.json.gz` (UTC) with Extended JSON (relaxed) so `ObjectId` and `Date` survive restore.
- Prints `collection=<name> documents=<n>` per collection and `backup file=<path> database=<db> collections=<n> documents=<n>`. Never prints the URI, credentials or document contents.
- `backups/` is gitignored. Backups contain password hashes, emails and phones: keep them off public storage and store them securely.
- Default output directory is `backups/` relative to the current working directory.

## Restore

```sh
npm run db:restore -- --file backups/<file>.json.gz
npm run db:restore -- --file backups/<file>.json.gz --drop
```

- Refuses to write into any collection named in the backup that already has documents unless `--drop` is passed.
- In production, requires `ALLOW_RESTORE=1`.
- Restoring a backup into an empty database reproduces identical documents (counts, `_id`s, dates).

## Production fake-data purge (human-gated, after merge)

Do not run this during build/review. When approved by the human:

1. Verify environment: `NODE_ENV=production`, `MONGODB_URI` points to the production database (name without `_staging`), `ALLOW_PURGE_FAKE` unset or `0`.
2. Take a fresh backup and keep it safe:
   `npm run db:backup -- --out-dir /var/backups/eventnetwork`
3. Dry-run and review the counts (zero writes):
   `npm run db:purge-fake`
   Expected output: `purge dryRun=true users=<n> events=<n> comments=<n> ratings=<n> attendanceLinks=<n>`.
4. Confirm that only seed users (`src/seeder/data.json`, or disabled `@example.com` accounts), events they created, their comments/ratings and attendance links will be removed. Real users and the categories stay. Note that events created by seed users are deleted even if real users attended them; those attendance links disappear from real profiles.
5. Apply with the explicit guard:
   `ALLOW_PURGE_FAKE=1 npm run db:purge-fake -- --apply`
   Expected output includes `purge dryRun=false ...` and `remaining users=<n> events=<n> comments=<n> ratings=<n>`.
6. Verify the remaining counts and data in the database. A second `npm run db:purge-fake` (dry-run) must report all zeros (idempotent).
7. Clear Redis event cache keys so deleted events are not served until TTL:
   `redis-cli -u "$REDIS_URL" --scan --pattern 'events:*' | xargs -r redis-cli -u "$REDIS_URL" DEL`
8. Unset `ALLOW_PURGE_FAKE`. Keep the backup until the purge is verified.

Cloudinary assets and Pixabay image URLs are not touched by the purge; deleting or re-hosting images is a separate decision. No Cloudinary API calls are made by any purge script.

## Disabled seed accounts

`npm run security:disable-seed-users` (dry-run by default, pass `--dry-run` explicitly to preview) disables seed accounts and replaces their passwords. Disabled accounts are rejected on login and on any authenticated request even with a token issued before disabling; `optionalAuth` routes treat them as anonymous.
