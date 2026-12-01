# STI Time Off

Vacation and PTO requests for STI Group (SETX Industries, Beaumont, Texas). Employees request time off from a phone or a desk. Managers approve from an email link or the queue. HR sets accrual rules, starting balances, sites, and the payroll export.

About 400 people across 12 sites and rotating jobsites can use it. The demo ships with a slice of that directory so the calendar, queue, and balances are already full.

## What it does

- Google sign-in (OpenID Connect), limited to the `setxind.com` Workspace domain.
- Roles: employee, manager, and HR admin.
- Requests with a type (vacation, sick, personal, floating holiday, unpaid, bereavement, jury duty), a date range, full day or morning/afternoon, hours, and a note.
- Employees see status and history and can cancel a pending request. HR can also cancel an approved request, which puts the hours back.
- The manager gets an email. The link opens the request; a button approves or denies it. Mail clients prefetch links, so the email itself never decides anything.
- A team calendar in month and week views, filtered by site and department. Approved time is solid, pending is dashed. Overlapping your own request is blocked. A teammate who is already off is a warning, not a block.
- Balances per type. Policies are an annual grant or a per-period grant (monthly, semimonthly, or biweekly) with an optional cap and carryover max. Adjustments land in a ledger. CSV import sets starting balances and the employee/manager map. CSV export is approved time off for payroll.
- Company holidays are excluded from the hour count.
- Optional Google Calendar sync for approved requests. It stays off until a service account with domain-wide delegation is configured.

## Stack

React and TypeScript (Vite), Node and Express, PostgreSQL. One container serves the API and the built client. It is set up for Cloud Run and Cloud SQL.

## Run it locally

You need Node 22 and PostgreSQL 16.

```bash
cp .env.example .env
docker compose up -d db
npm install
npm run migrate
npm run seed
npm run dev
```

The API is on port 4000. The app is at [http://localhost:5173](http://localhost:5173). Vite proxies `/api`, which is what keeps the session cookie on one origin.

`npm run dev` also migrates on startup. With `SEED_DEMO=true` it loads the demo directory only when the users table is empty.

To replace demo data:

```bash
npm run seed -- --force
```

That refuses to run when `NODE_ENV=production` unless `ALLOW_DEMO_SEED=true`.

### Demo sign-in

`DEV_AUTH_BYPASS=true` puts demo people on the login page. Turn it off anywhere the app is shared. There are no passwords.

| Person | Role | What to look at |
| --- | --- | --- |
| Shane Trahan | HR admin | Sites, policies, balances, payroll export |
| Patricia Nguyen | HR admin | Same tools, plus Emily Frost's queue |
| James Boudreaux | Manager | Beaumont operations queue |
| Dana Hebert | Manager | Field and jobsite queue |
| Cody Guidry | Employee | Balances, history, a pending Christmas request |
| Haley Fontenot | Employee | A field worker on the ExxonMobil jobsite |

Cody's pending December 22–23 request overlaps Megan Arceneaux, who is already approved off. Submitting those dates on the request form shows the coverage warning.

Balances in the demo are a snapshot through December 1, 2026. Vacation accrues 4.62 hours every two weeks from January 2 (about 120 hours a year), capped at 200, with 40 hours of carryover. Sick is 40 hours on January 1, personal is 16, and the floating holiday is 8. Use **Admin → Import & payroll → Run accrual** to post anything due through a later date. Running it twice does not double-post.

## Tests

```bash
npm test
```

Accrual tests cover caps, carryover, biweekly/monthly/semimonthly/annual grant dates, and the workday hour count (weekends, holidays, half days, a hand-entered total split across a year boundary).

Approval tests run against a database named `sti_pto_test` (override with `TEST_DATABASE_URL`). They submit a request, check the pending hold, approve it into used hours, deny and cancel (both release the hold), reject overlaps and insufficient balances, block an employee or the wrong manager, accept an HR decision and a one-time email link, and open the next year with the carryover cap exactly once.

## Google sign-in

Create this in the Google Cloud project for `setxind.com`. Shane Trahan, as Workspace super admin, can set the consent screen to **Internal** so only `setxind.com` accounts see it.

1. APIs & Services → OAuth consent screen → Internal. App name: STI Time Off.
2. Create an OAuth client ID → Web application.
3. Authorized JavaScript origin: the app origin (`http://localhost:5173` locally, the Cloud Run URL in production).
4. Authorized redirect URI: `{APP_BASE_URL}/api/auth/google/callback`.
   Locally that is `http://localhost:5173/api/auth/google/callback` because the Vite dev server proxies `/api`.
5. Put the client id and secret in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

The server checks the ID token against Google's certificates, requires a verified email, and requires either the `hd` claim or the email domain to be `setxind.com` (`HOSTED_DOMAIN`).

If the users table is empty, the first person to sign in becomes an HR admin so the directory can be imported. After that, someone can sign in only if HR already imported them, unless `AUTO_PROVISION=true` (new people are then employees with no manager, and HR has to approve their requests).

## Email

`EMAIL_PROVIDER` is `console`, `smtp`, or `gmail`.

- **console** prints the message and stores it. Signed-in users can read it at `/dev/inbox` while demo sign-in is on.
- **smtp** uses `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM`.
- **gmail** sends through the Gmail API as `GMAIL_SENDER`. Use either an OAuth refresh token (`GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`) or a service account with domain-wide delegation (`GMAIL_SERVICE_ACCOUNT_EMAIL`, `GMAIL_SERVICE_ACCOUNT_PRIVATE_KEY`, `GMAIL_IMPERSONATE`). The Workspace admin authorizes the service account's client id for the scope `https://www.googleapis.com/auth/gmail.send`.

A failed send does not roll back the request. It stays in the queue.

## Google Calendar

Leave `GOOGLE_CALENDAR_SYNC=false` until this is in place. Approval still works, and the request is marked `disabled`.

1. Create a service account in the same Cloud project. Enable domain-wide delegation on it.
2. In the Admin console: Security → Access and data control → API controls → Domain-wide delegation. Add the service account's client id with the scope `https://www.googleapis.com/auth/calendar.events`.
3. Set `GOOGLE_CALENDAR_SYNC=true`, `GOOGLE_CALENDAR_SERVICE_ACCOUNT_EMAIL`, and `GOOGLE_CALENDAR_PRIVATE_KEY` (the PEM, with newlines as `\n`).
4. On approval the app impersonates the employee and creates an all-day event on their primary calendar. If HR later cancels that approval, it deletes the event.

A calendar failure does not undo the approval. The request stores `calendar_sync_status` of `synced`, `error`, or `misconfigured`.

## Accrual rules

Hours are tracked in a ledger, not a single balance cell.

- **Available** = carryover in + accrual + adjustments and imports − used − forfeited − carried out − pending.
- A **cap** limits the unused bank. Pending requests do not make room under the cap. Using time does. Hours that do not fit are forfeited and written to the ledger so a later run does not grant them again.
- **Carryover** runs the first time you post accruals for a new year. Unused available time moves forward, up to the carryover max. The rest is forfeited in the old year. A negative balance stays behind. Pending requests are not carried; if one is denied after the year opens, the hours return to the old year and HR can adjust them.
- Biweekly grants fall on the anchor date and every 14 days after. The demo anchor is January 2, 2026, which is 26 grants in a full year.
- Semimonthly grants on the 1st and the 15th. Monthly grants once a month. Annual grants once, on the month and day you set.

A work day is 8 hours (`HOURS_PER_DAY`). A half day is 4. Weekends and holidays are skipped. You can type a different hour total; it is split across calendar years by the workday count.

## CSV

People:

```text
email,name,role,site_code,department_code,manager_email,employee_number,active
cody.guidry@setxind.com,Cody Guidry,employee,BMT-HQ,OPS,james.boudreaux@setxind.com,E-1104,yes
```

Roles are `employee`, `manager`, or `hr_admin`. New rows need a site code and a department code. Re-importing updates the person. Managers are linked after every row exists.

Balances. `hours` is the available balance you want, not an amount to add. Importing the same file again changes nothing.

```text
email,leave_type_code,year,hours,note
cody.guidry@setxind.com,VAC,2026,80,Opening balance from payroll
```

Leave codes in the demo: `VAC`, `SICK`, `PER`, `FLT`, `UNP`, `BEREAV`, `JURY`.

Payroll export is approved requests that overlap the dates you pick: employee number, name, email, site, department, type, dates, portion, hours, and the decision note.

## Deploy

### Container

```bash
docker build -t sti-time-off .
docker run --rm -p 8080:8080 --env-file .env sti-time-off
```

The image listens on port 8080, runs migrations at startup, and serves the React app from the same origin.

### Cloud Run and Cloud SQL

1. Create a Postgres 16 instance and a database named `sti_pto`.
2. Store the connection string in Secret Manager. From Cloud Run the URL looks like `postgres://USER:PASSWORD@/sti_pto?host=/cloudsql/PROJECT:REGION:INSTANCE`. Encode any special characters in the password.
3. Give the Cloud Run service account `roles/cloudsql.client`.
4. Create the OAuth client with the Cloud Run origin and `{service url}/api/auth/google/callback`.
5. Set `APP_BASE_URL` to that service URL, `NODE_ENV=production`, `DEV_AUTH_BYPASS=false`, and `SEED_DEMO=false`.

`cloudbuild.yaml` builds the image and deploys it. Pass the instance name:

```bash
gcloud builds submit --config cloudbuild.yaml \
  --substitutions _SQL_INSTANCE=PROJECT:REGION:INSTANCE,_REGION=us-central1
```

The Cloud Build step sets only non-secret env vars. Put `DATABASE_URL`, `SESSION_SECRET`, and the OAuth client in Secret Manager, then attach them on the service (see `scripts/deploy.sh`). After the first deploy, set `APP_BASE_URL` and `GOOGLE_REDIRECT_URI` to the URL Cloud Run assigned.

Sign in once as the Workspace admin (the empty directory makes that account HR), then import people and starting balances. Do not load the demo seed in production.

## Project layout

- `client` — React app
- `server/src/domain` — accrual math, hour counts, and who may approve
- `server/src/services` — requests, ledger, imports, accrual runs
- `server/src/email` — console, SMTP, and Gmail providers
- `server/src/calendar` — Google Calendar sync
- `server/sql` — schema, applied on startup
