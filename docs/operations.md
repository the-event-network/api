# Operations runbook

Data safety, staging and production procedures for `apps/api`. Run every command from `apps/api`.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | `development`, `test`, `staging`, `production`. With `staging` the API and scripts require a database name ending in `_staging` and reject unfilled `{{...}}` placeholders; with `production` a `_staging` database is rejected. |
| `MONGODB_URI` | MongoDB connection string; the database name is the path segment before `?`. |
| `REDIS_URL` | Redis connection string; staging uses a distinct DB index (`/1`). |
| `PORT`, `ORIGIN`, `TRUST_PROXY` | HTTP listener and proxy settings. |
| `JWT_SECRET` | Token signing secret (per environment). |
| `CLOUDINARY_*`, `TWILIO_*`, `EMAIL_*` | Third-party credentials (placeholders in the templates). |
| `GEOCODER_USER_AGENT`, `GEOCODER_CONTACT_EMAIL`, `GEO_BACKFILL_DEFAULT_COUNTRY` | Geocoder and backfill defaults (`MX`). |
| `ALLOW_DESTRUCTIVE_SEED` | Must be exactly `1` to permit drop-all seeding (still requires `--confirm-drop`). Keep `0` everywhere except disposable dev DBs. |
| `ALLOW_PURGE_FAKE` | Must be exactly `1` to permit `db:purge-fake --apply` in production. Dry-run needs no guard. Keep `0` unless performing the gated purge. |
| `ALLOW_RESTORE` | Must be exactly `1` to permit `db:restore` in production. Keep `0` unless performing a restore. |

## Staging setup

1. On the staging host (Node `>=20.19.0`), install dependencies and build: `npm ci && npm run build` (`dist/` is gitignored, required by `npm start`).
2. Copy `.env.staging.example` to `.env`, replace every `{{...}}` placeholder (Mongo host `{{MONGO_HOST}}`, JWT, Cloudinary, Twilio `TWILIO_SID`/`TWILIO_TOKEN`/`TWILIO_NUMBER`, email) and point `REDIS_URL` at the staging Redis. Startup refuses unresolved `{{...}}` placeholders when `NODE_ENV=staging` and names the offending variables.
3. Use a dedicated database named `eventnetwork_staging` (any name ending in `_staging`). Keep `NODE_ENV=staging` and `ALLOW_DESTRUCTIVE_SEED=0`.
4. Start the API with `npm start`. The env guard runs before `mongoose.connect` and refuses to start if the database name does not end in `_staging` or if placeholders remain.
5. Seed the empty staging database with the idempotent category seed (pass `--uri` if it differs from `.env`):
   `npm run seed:base`
   Output: `seed:base created=35 existing=0 total=35`; a second run reports `created=0`.
6. Never run destructive `npm run seed` against staging or production.

## Backup

```sh
npm run db:backup
npm run db:backup -- --out-dir /var/backups/eventnetwork --uri "$MONGODB_URI"
```

- Run from `apps/api`: the default `backups/` directory is relative to the current working directory, and only `apps/api/backups/` is gitignored. Running from another directory writes password hashes/emails/phones outside the ignored path.
- Writes `<out-dir>/<database>-<YYYYMMDDTHHmmssZ>.json.gz` (UTC) with Extended JSON (relaxed) so `ObjectId` and `Date` survive restore. If the file name already exists for the same second, a `-1`, `-2`, ... suffix is appended instead of overwriting.
- Prints `collection=<name> documents=<n>` per collection and `backup file=<path> database=<db> collections=<n> documents=<n>`. Never prints the URI, credentials or document contents.
- Backups contain password hashes, emails and phones: keep them off public storage and store them securely.

## Restore

```sh
npm run db:restore -- --file backups/<file>.json.gz
npm run db:restore -- --file backups/<file>.json.gz --drop
```

- Refuses to write into any collection named in the backup that already has documents unless `--drop` is passed.
- `--drop` clears documents only in collections named in the backup; collections present in the target but absent from the backup survive unchanged. Prefer restoring into an empty database.
- A failure mid-restore can leave partial data: take a fresh backup before restoring.
- In production, requires `ALLOW_RESTORE=1` (exactly `1`).
- Restoring a backup into an empty database reproduces identical documents (counts, `_id`s, nested references, dates).

## Production fake-data purge (human-gated, after merge)

Do not run this during build/review. When approved by the human:

1. Verify environment: `NODE_ENV=production`, `MONGODB_URI` points to the production database (name without `_staging`), `ALLOW_PURGE_FAKE` unset or `0`.
2. Take a fresh backup and keep it safe:
   `npm run db:backup -- --out-dir /var/backups/eventnetwork`
3. Dry-run and review who and what will be removed (zero writes). Use the same `--uri` for dry-run and apply when passing it explicitly:
   `npm run db:purge-fake -- --uri "$MONGODB_URI"`
   Output lists each matched `seed user username=<username> email=<email>`, then `purge dryRun=true users=<n> events=<n> comments=<n> ratings=<n> attendanceLinks=<n>` and a hint to re-run with `--apply`.
4. Confirm that only seed users (`src/seeder/data.json`, or disabled `@example.com` accounts), events they created, their comments/ratings and attendance links will be removed. Real users and the categories stay. The curated AR/MX/US accounts created by `seed:curated` are **not** matched: the filter selects only the old seed usernames/emails from `src/seeder/data.json` and `@example.com` emails, and curated accounts use none of those identifiers (their emails are on regular mailbox domains). The same filter drives `security:disable-seed-users`, so it does not touch curated accounts either. Note that events created by seed users are deleted even if real users attended them; those attendance links disappear from real profiles.
5. Apply with the explicit guard:
   `ALLOW_PURGE_FAKE=1 npm run db:purge-fake -- --apply --uri "$MONGODB_URI"`
   PowerShell equivalent:
   `$env:ALLOW_PURGE_FAKE = "1"; npm run db:purge-fake -- --apply --uri "$env:MONGODB_URI"; Remove-Item Env:ALLOW_PURGE_FAKE`
   Expected output includes `purge dryRun=false ...` and `remaining users=<n> events=<n> comments=<n> ratings=<n>`. Passing `--apply --dry-run` together prints a warning and runs dry-run (no writes).
6. Verify the remaining counts and data in the database. A second `npm run db:purge-fake -- --uri "$MONGODB_URI"` (dry-run) must report all zeros (idempotent).
7. Clear Redis event cache keys so deleted events are not served until TTL:
   `redis-cli -u "$REDIS_URL" --scan --pattern 'events:*' | xargs -r redis-cli -u "$REDIS_URL" DEL`
8. Unset `ALLOW_PURGE_FAKE`. Keep the backup until the purge is verified.

Cloudinary assets and Pixabay image URLs are not touched by the purge; deleting or re-hosting images is a separate decision. No Cloudinary API calls are made by any purge script.

## Disabled seed accounts

`npm run security:disable-seed-users` applies by default: it sets `disabled: true` and rotates the password of each seed account it newly disables in that run; accounts already disabled are left untouched. Preview first with `npm run security:disable-seed-users -- --dry-run` (prints `matched=<n> updated=<n> dryRun=<bool>` and writes nothing), then run `npm run security:disable-seed-users` to apply. This script has no `_staging`/production guard because it is the remediation itself: verify `MONGODB_URI` and `NODE_ENV` target the intended database before running. Disabled accounts are rejected on login and on any authenticated request even with a token issued before disabling; `optionalAuth` routes treat them as anonymous.

The curated AR/MX/US accounts created by `seed:curated` are not matched by `security:disable-seed-users` or `db:purge-fake`: both scripts select only the old seed usernames/emails from `src/seeder/data.json` and `@example.com` emails, and curated accounts use none of those identifiers. They are created `disabled: true` with a random unusable password on purpose (so nobody can log in as them) and keep appearing as event organizers, attendees and commenters with realistic names.

## Curated dataset (AR/MX/US) seed

`npm run seed:curated` populates the curated past-event dataset (`src/seeder/curated/people.json` and `events.json`): 32 people (12 AR / 10 MX / 10 US) created `disabled: true`, 24 past events (9 AR, 7 MX, 8 US across New York, Los Angeles, Chicago, Austin, Miami and Seattle), 87 comments, 109 ratings and 111 attendance links. It is additive only: it never drops or truncates collections, never deletes documents, matches people by username/email, events by `(title, start_date, location)` and links by `(event, user)`, so re-runs create nothing. It needs no `ALLOW_*` flag for that reason and runs `assertEnvironmentTarget` before connecting (staging requires a `_staging` database).

1. Dry-run first (the default, writes nothing):
   `npm run seed:curated -- --uri "$MONGODB_URI"`
   Output starts with `target db=<name>` (no URI or credentials), then `seed:curated dryRun=true`, per-collection `created=<n> existing=<n>`, and the dry-run hint. Unrecognised `--` flags print `warning: ignoring unknown flags: ...`; a typo still runs the dry-run.
2. Apply (a backup dated 2027-01-01 already exists for the first production run):
   `npm run seed:curated -- --apply --uri "$MONGODB_URI"`
   Expected on a database that only has the 35 categories: `users created=32 existing=0 disabled=0`, `events created=24`, `comments created=87`, `ratings created=109`, `attendees created=111`, then `totals users=32 events=24 comments=87 ratings=109` and `cache invalidated pattern=events:*`. A second `--apply` must report `created=0` for every collection. Passing `--apply --dry-run` together warns and runs the dry-run.
3. If the output shows `cache invalidation failed` plus the stale-cache hint, the DB write is done but the feed can still serve cached `events:*` entries: purge Redis manually with
   `redis-cli -u "$REDIS_URL" --scan --pattern 'events:*' | xargs -r redis-cli -u "$REDIS_URL" DEL`
4. Verify with a real client IP: `GET /api/events` from an AR IP returns the 9 Argentine events, from a MX IP the 7 Mexican ones, from a US IP the 8 American ones (New York, Los Angeles, Chicago, Austin, Miami and Seattle); a curated organizer/attendee profile shows realistic names and photos.
5. Verify curated accounts cannot log in: `POST /api/auth/login` with any curated username (e.g. `maru.suarez`) and any password returns 401.
6. Rollback: restore the backup with `db:restore`, or remove the 32 curated usernames, their 24 events and the linked comments/ratings. Do not run `db:purge-fake` for them, it does not match this dataset.
