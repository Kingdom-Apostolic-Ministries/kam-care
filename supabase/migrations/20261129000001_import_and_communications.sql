-- Bulk import from a spreadsheet, contact groups, and communications (in-app, email, text).

-- ─── Access given in KAM Care ───────────────────────────────────────────────
-- Normally a role comes from OneChurch groups. A bulk import (e.g. pilot leaders) can grant one
-- by hand: it's stored on the person and applied to their sign-in when it matches, even if they
-- sign in for the first time weeks later. It only ever raises a role, never lowers it.
alter table people add column granted_role app_role;

-- ─── Contact groups ─────────────────────────────────────────────────────────
-- Named lists of people to message together ("Pilot leaders", "Pilot members").
create table contact_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index contact_groups_name_uniq on contact_groups (lower(name));

create table contact_group_members (
  group_id uuid not null references contact_groups(id) on delete cascade,
  person_id uuid not null references people(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (group_id, person_id)
);
create index contact_group_members_person_idx on contact_group_members (person_id);

-- ─── Import log ─────────────────────────────────────────────────────────────
create table people_imports (
  id uuid primary key default gen_random_uuid(),
  file_name text,
  granted_role app_role not null default 'member',
  group_id uuid references contact_groups(id) on delete set null,
  stats jsonb not null default '{}',          -- { created, updated, skipped }
  results jsonb not null default '[]',        -- [{ row, name, outcome, detail, personId }]
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- ─── Communications ─────────────────────────────────────────────────────────
create table communications (
  id uuid primary key default gen_random_uuid(),
  subject text not null,
  body text not null,
  channels text[] not null check (channels <@ array['app', 'email', 'text'] and cardinality(channels) > 0),
  audience text not null,                     -- "Pilot leaders, Sis. A. Jordan"
  recipient_count int not null default 0,
  stats jsonb not null default '{}',          -- { email: { sent, failed, ... }, text: { ... } }
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index communications_created_idx on communications (created_at desc);

create table communication_recipients (
  communication_id uuid not null references communications(id) on delete cascade,
  person_id uuid not null references people(id) on delete cascade,
  email_status text,                          -- sent, failed, not_configured, opted_out, no_contact
  text_status text,
  in_app boolean not null default false,
  read_at timestamptz,
  primary key (communication_id, person_id)
);
create index communication_recipients_person_idx on communication_recipients (person_id);

-- Members and leaders mark their own in-app messages read through this, not direct writes.
create or replace function public.mark_message_read(p_communication uuid) returns void
language sql security definer set search_path = public as $$
  update communication_recipients set read_at = coalesce(read_at, now())
  where communication_id = p_communication and person_id = current_person_id()
$$;
grant execute on function public.mark_message_read(uuid) to authenticated;

-- ─── Row-level security ─────────────────────────────────────────────────────
alter table contact_groups enable row level security;
alter table contact_group_members enable row level security;
alter table people_imports enable row level security;
alter table communications enable row level security;
alter table communication_recipients enable row level security;

create policy contact_groups_staff on contact_groups for all to authenticated using (is_care_staff()) with check (is_care_staff());
create policy contact_group_members_staff on contact_group_members for all to authenticated using (is_care_staff()) with check (is_care_staff());
create policy people_imports_staff on people_imports for select to authenticated using (is_care_staff());

-- Recipients read the messages sent to them in the app; staff read everything.
create policy communications_read on communications for select to authenticated using (
  is_care_staff()
  or exists (
    select 1 from communication_recipients r
    where r.communication_id = communications.id and r.person_id = current_person_id() and r.in_app
  )
);
create policy communication_recipients_read on communication_recipients for select to authenticated using (
  is_care_staff() or (person_id = current_person_id() and in_app)
);
