# KAM Care

The care platform for pastors, deacons and care leaders across Kingdom Apostolic Ministries
(Indianapolis, Detroit, Atlanta and the Global Campus). Lives at **care.kam.church** and syncs
with **kam.onechurchsoftware.com**.

| Who | Where | What they see |
|---|---|---|
| Pastors & staff | `/admin` | Care queue, members, communications, import, insights, teams, templates, OneChurch connection |
| Care leaders | `/leader` | Only their own tasks, and only while the task is open |
| Members | `/home` | Weekly check-in, prayer, practical help, life moments, their requests, privacy |

## Stack

- **Next.js 16** (App Router, Cache Components) on **Vercel**
- **Supabase**: Postgres, Auth (Google, Facebook, Apple, email + two-step verification, Cloudflare Turnstile), row-level security
- **OneChurch API**: server-side only, API key in Vercel env vars
- **Twilio** (texts) and **Resend** (email), both optional; without them, messages are logged as `not_configured`

```
src/
  app/
    admin/(portal)/      admin portal screens
    admin/login, mfa     staff sign-in and two-step verification
    (member)/            member portal (phone-first)
    leader/              care leader task list
    login/               member sign-in
    auth/callback        OAuth return → OneChurch matching → role home
    api/webhooks/onechurch/[token]/[event]   webhook receiver
    api/cron/*           reconcile, engine, escalate, attendance, retry
  lib/
    onechurch/           API client (rate limited) and sync
    care/engine.ts       signals → cases → tasks, playbooks, escalation, care scores
    auth.ts              viewer, roles, two-step enforcement
    matching.ts          sign-in → OneChurch person
supabase/
  migrations/            schema, row-level security, reference data
  seed.sql               local sample data (mirrors the design mockup)
```

## How privacy is enforced

Rules live in the database (`supabase/migrations/*_security.sql`), so a bug in a page can't leak data.

- **Sensitive matters** marked *Pastors only* are invisible to staff and leaders. Every view is written to `access_log`.
- **Giving**: only a pattern is kept (first gift, lapse, increase, recurring started or stopped). Amounts are read from OneChurch to compute it, then discarded; only record numbers are saved from its deliveries. Only pastors can read patterns, and only for members who opted in. A lapse creates a care call, never a giving ask.
- **Leaders** see a person's name and phone only while they hold an open task for them, and the task text, not the file. They log outcomes through a database function, not direct writes.
- **Safety words** open an urgent, pastors-only case. Pastors edit the list on **Safety words** in the admin portal; the built-in list is in `src/lib/care/safety.ts`, and their changes are saved in `app_settings` under `safety_words`.
- **Pastoral Office and Counseling Services** members see private tasks, so only pastors can change those teams or who is on them. The database enforces it. The Pastoral Office can't be removed, because it gets the safety alerts.
- **Check-in notes** can be read only by the member and pastors. Staff see scores, and a note only where it is quoted on a case or signal they may see.
- **Private cases** make every task on them private, and "last touch" says only "Contacted by the care team". Database triggers do both.
- **Members** see only their own records. Their timeline shows friendly steps ("Deacon Hayes called you"), never internal notes.
- **Sensitive matters never leave KAM Care.** Non-sensitive care touches can be written back to OneChurch as private Notes (toggle on the OneChurch connection page).
- **Safety concerns** (words like "suicide" or "not safe at home", listed in `src/lib/care/safety.ts`) are checked in every member form and leader report. A match opens an urgent, pastors-only case for the Pastoral office, and the member sees 988 and 911 right away. Keep at least one pastor on the **Pastoral office** care team: they get the texts for these and for "Needs a pastor".
- **Two-step verification** is off for everyone. To require it again, change `mfaRequired` in `src/lib/auth.ts`.

## Local development

Requires Docker.

```bash
npm install
npm run db:start      # local Supabase (first run pulls images)
npm run db:reset      # applies migrations + seed
npm test              # needs local Supabase running; never emails, texts or calls OneChurch
npm run dev           # http://localhost:3000
```

`.env.local` is already set up for the local Supabase. Demo logins (password `kamcare-demo`):

| Email | Role |
|---|---|
| pastor@kam.test | Pastor + admin |
| staff@kam.test | Staff |
| hayes@kam.test | Care leader (Dcn. R. Hayes) |
| kevin@kam.test | Member (Kevin Ortiz) |

Local email (magic links, sign-up confirmations) goes to Mailpit at http://127.0.0.1:54324.

After changing a migration: `npm run db:reset && npm run db:types`.

## Deploying to care.kam.church

### 1. Supabase (Pro)

1. Create a project (US East, to sit near Vercel `iad1`).
2. Link and push the schema. Don't run `seed.sql` against production.
   ```bash
   npx supabase login
   npx supabase link --project-ref <project-ref>
   npx supabase db push
   ```
3. **Authentication → URL Configuration**: Site URL `https://care.kam.church`; redirect URLs `https://care.kam.church/auth/callback` (add your Vercel preview URL pattern too).
4. **Authentication → Sign In / Providers**:
   - **Google**: OAuth client in Google Cloud; same redirect URI.
   - **Facebook**: member portal only; same redirect URI.
   - **Apple**: member portal only. Services ID + Sign in with Apple key in the Apple Developer account; return URL `https://<project-ref>.supabase.co/auth/v1/callback`. The secret Apple issues expires every 6 months, so regenerate it before then.

   Sign-in buttons appear on their own once a provider is switched on (checked about once a minute).
   - **Email**: on, with "Confirm email" on.
5. **Cloudflare Turnstile** ("I am human" box on the email forms):
   1. Cloudflare dashboard → **Turnstile** → **Add widget**. Hostnames: `care.kam.church` (and `vercel.app` for test deploys). Mode: **Managed**.
   2. Put the **site key** in Vercel as `NEXT_PUBLIC_TURNSTILE_SITE_KEY` and redeploy.
   3. Then Supabase → **Authentication → Attack Protection** → enable CAPTCHA, provider **Turnstile**, paste the **secret key**.

   Do it in that order: once Supabase requires CAPTCHA, email sign-in fails until the site shows the box.
6. **Authentication → Multi-Factor**: enable TOTP (authenticator app). WebAuthn passkeys can be turned on there too.
7. **Authentication → Emails → SMTP**: use Resend (or similar) so sign-in emails come from `care@kam.church`.

### 2. Vercel (Pro)

1. Import this repo. Framework preset: Next.js.
2. Add the environment variables from `.env.example` (Production and Preview). Generate the two secrets with `openssl rand -hex 32`.
3. **Domains**: add `care.kam.church`, then at the DNS host for kam.church add `CNAME care → cname.vercel-dns.com`.
4. Deploy. The cron jobs in `vercel.json` register automatically:
   - `reconcile` at 2 AM Eastern: people, roles, giving patterns
   - `engine` at 6 AM Eastern: milestones, missed Sundays, shut-in visits, care scores
   - `escalate` hourly: new-task alerts, late tasks moving to the membership pastor, and once a day at the chosen time, the morning email, membership pastor email and sign-in reminders
   - `attendance` every 30 minutes: attendance in slices of 250 people
   - `retry` every 10 minutes: member check-ins and requests the care engine didn't finish, urgent safety alerts that didn't send, and OneChurch deliveries that failed

### 3. OneChurch

API and webhooks require the **Core Plus or Premium** plan.

1. **Settings & Tools → API / Webhooks → API Keys → Add New**. Name: `KAM Care backend`. Access: **Custom**, never Super User:

   | Section | Tick only |
   |---|---|
   | Account Settings | nothing |
   | People | Limited Read People, Full Read Connections, Write Notes |
   | Groups | Full Read Groups |
   | Other | API |
   | Giving / Contributions | Limited Read Contributions |
   | Events / Check-In | read attendance |
   | Forms | Full Read Forms |

   Leave everything else off, including any write, delete, merge, import, safeguards, files and billing permission.
   Under the key's **Campuses** tab, select all four campuses.

   Put the key in Vercel as `ONECHURCH_API_KEY` and redeploy. Rotate every 90 days.
2. Sign in as an admin → **OneChurch connection** → **Test connection**, then **Register webhooks**. KAM Care subscribes one URL per event (`/api/webhooks/onechurch/<token>/<event>`).
3. Click **Run full reconcile** to import people, households and giving patterns.
4. Map OneChurch to KAM Care (SQL editor, or the screens noted):
   ```sql
   -- campuses: OneChurch location ids
   update campuses set oc_location_id = <id> where id = 'indianapolis';  -- repeat per campus
   -- which OneChurch groups grant which role (also editable on Signals & consent)
   insert into role_mappings (oc_group_id, group_name, role, grants_admin) values
     (<id>, 'Pastoral Staff', 'pastor', false),
     (<id>, 'Church Staff', 'staff', false),
     (<id>, 'Care Deacons', 'care_leader', false),
     (<id>, 'IT Admins', 'staff', true);
   -- website prayer/care forms that should create care tasks (without this row, only form 29, Prayer and Support Request)
   insert into app_settings (key, value) values ('care_form_ids', '[<formId>, <formId>]')
     on conflict (key) do update set value = excluded.value;
   ```
5. Create care teams on **Care teams** (or link a team to a OneChurch group so membership syncs).

### First admin

Nobody has a role until OneChurch says so. To bootstrap before role mappings exist, sign in once, then run:

```sql
update profiles set role = 'pastor', is_admin = true, role_source = 'manual'
where user_id = (select id from auth.users where email = 'you@kam.church');
```

## Needs a test with KAM's own OneChurch account

These follow OneChurch's public API reference. Confirm them with real data:

- **Webhook payload shape.** OneChurch doesn't document it, and deliveries aren't signed yet. KAM Care only takes the record id from the payload (it looks in common places) and re-fetches the record from the API. Check the first deliveries on the OneChurch connection page.
- **Attendance**: event and category names are matched against keywords (`sunday`, `worship`, `bible study`…). Adjust with the `attendance_event_keywords` setting.
- **Livestream** (Global Campus) isn't in OneChurch. It needs the streaming platform's export or API. Until then, Global Campus attendance comes from OneChurch check-ins only.
- **Life dates**: birthday and anniversary come from People. Work anniversaries and shut-in status need their Custom Field ids.
- **Notes write-back**: confirm the `private` privacy level and note type.

## Importing people and sending messages

- **Import people** (`/admin/import`): upload an Excel (.xlsx) or CSV file, or paste cells from Excel. Columns: Name, Role, Campus, Email Address, Phone Number, Verification, Notes, optional Groups (`;`-separated). Choose the KAM Care access for the sheet (member, care leader; staff and pastor need a pastor) and a group to add everyone to. The import is silent: no invite, email or text goes out. People are matched by email (phone only when there's no email); existing OneChurch details are kept and only blanks are filled. The access is stored on the person (`people.granted_role`) and applied when they first sign in. It only ever raises a role.
- **Communications** (`/admin/communications`): send to groups, "all care leaders", "all staff and pastors" and/or individual people, in the app (shown on their home or leader page), by email (Resend batch API) and/or text (Twilio). Members who turned off texts or emails are skipped for that channel. **Texting** has one switch on this page (admins only, `app_settings.texting_enabled`, off by default): off hides every way to text a member from KAM Care and `sendSms` sends nothing. `{first_name}` and `{sign_in_link}` are filled in per person. Each send records per-person delivery and in-app read status. Groups are managed from the same page.

## Notifications to care leaders

Sent by email (Resend) and, once Twilio is configured, by text. Code: `src/lib/care/notify.ts`.

| Notification | When | To |
|---|---|---|
| New task | Right away when a task is created due within two days or is reassigned. Tasks made by the 2 AM reconcile and 6 AM engine don't alert; they appear in the morning email | Everyone behind the assigned care team |
| Morning email | Once a day at `notify_send_hour` (default 9 AM Eastern), when the person has anything overdue, due today or new since yesterday. Lists Overdue, Due today, New since yesterday and Coming up this week (first 5) | Everyone behind each care team with open tasks, if they've signed in with a leader role or have one waiting |
| Sign-in reminder | Every `login_reminder_days` (7), on days with no morning email, while they hold open tasks and have never signed in (the morning email carries the same sign-in line) | Leaders whose care leader, staff or pastor role is waiting for their first sign-in |

- **Daily send:** each person gets at most one email a day from it, the morning email or a sign-in reminder. If that hour's run is missed, the next hourly run catches up the same day. Skipped entirely until `RESEND_API_KEY` is set. New-task alerts send right away, at any hour.
- **Settings:** admins change the morning email time and the sign-in reminder interval under **Message templates → Leader notifications**. Other staff see them read-only.
- **Private tasks** never put the member's name or the task in a message: it reads "A private care task".
- `tasks.notified_at` is stamped only when a message was delivered, so a task no longer looks notified when nobody heard.
- Every message is written to `notification_log` (kind, person, tasks, channel, delivery status), readable by staff.
- Team members without a role (they'd sign in as members and still see nothing) get no morning email or reminder; the hourly run counts them as `needsRole` in `sync_runs.stats`. Overdue tasks whose team has no one with an email are counted as `unreachable`.
- **Escalation has two levels** (`src/lib/care/membership-pastor.ts`). Level 1 is the care team: whoever holds the task. Level 2 is the membership pastor of the member's campus, who gets one daily email of tasks 3 or more days late (`escalate_after_hours`) or with nobody to remind, and can reassign them on **Late tasks** (`/admin/teams/late`). The leader keeps the task until then. "Needs a pastor" goes to the membership pastor too. Their own late tasks go to the rest of the pastoral office. Pastors choose each campus's membership pastor and switch it on under **Care teams** (`membership_pastors`); where it's off, late tasks stay at level 1 and handoffs go to the pastoral office. Safety concerns always alert the pastoral office right away.

## Not built yet

- Reading social media (member-connected or KAM pages). The consent switch and UI copy exist; the connector doesn't.
- Inbound texts (replying to the weekly check-in by SMS). Outbound texts work once Twilio is configured.
