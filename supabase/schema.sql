-- Event Partner database for Supabase (Postgres).
-- Organizers ask Grab for in-kind event support. Grab staff review a ranked queue.
-- Run this once in a new Supabase project (SQL editor), then deploy the functions in supabase/functions.
-- Each function file says how it is deployed and which secrets it needs.

create table public.organizers (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null default '',
  org_name text not null check (char_length(org_name) between 2 and 120),
  contact_name text not null check (char_length(contact_name) between 2 and 120),
  phone text not null default '' check (char_length(phone) <= 40),
  telegram text not null default '' check (char_length(telegram) <= 60),
  tg_chat_id bigint unique, -- set by the Telegram bot for organizers who joined there
  verified boolean not null default false,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 120),
  tg_user_id bigint unique, -- their Telegram, for the bot's messages and link buttons (set by the server)
  created_at timestamptz not null default now()
);

create table public.rules (
  id smallint primary key default 1 check (id = 1),
  -- One weight per scored question: audience fit, likely mobility demand, measurable value, brand visibility.
  weights smallint[] not null default '{30,25,20,25}' check (array_length(weights, 1) = 4),
  -- 60 fits the four-question weights: a typical student event scores about 66.
  review_line smallint not null default 60 check (review_line between 0 and 100),
  budget numeric(12,2) not null default 2000 check (budget >= 0),
  keep_pct smallint not null default 50 check (keep_pct between 1 and 100),
  take_pct smallint not null default 15 check (take_pct between 0 and 100),
  rides_per_rider numeric(4,1) not null default 2 check (rides_per_rider between 1 and 10),
  max_off numeric(6,2) not null default 1.5 check (max_off >= 0),
  min_people integer not null default 500 check (min_people >= 0),
  min_weeks smallint not null default 4 check (min_weeks between 0 and 52),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
insert into public.rules (id) values (1);

create table public.requests (
  id uuid primary key default gen_random_uuid(),
  code text generated always as (upper(substr(replace(id::text, '-', ''), 1, 8))) stored,
  organizer_id uuid not null default auth.uid() references public.organizers(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  name text not null check (char_length(name) between 2 and 140),
  event_type smallint not null check (event_type between 0 and 6),
  event_date date not null,
  venue text not null default '' check (char_length(venue) <= 160),
  in_area boolean not null default true,
  rival_sponsor boolean not null default false,
  people integer not null check (people between 1 and 1000000),
  audience smallint not null check (audience between 0 and 5),
  under25 smallint not null check (under25 in (1, 2, 4, 5)),
  parking smallint not null check (parking between 0 and 3),  -- 0 sufficient, 1 not sure yet, 2 limited, 3 no on-site
  ends smallint not null check (ends between 0 and 2),
  proof smallint not null check (proof in (0, 1, 2, 3, 4, 5)), -- 2: a walk-in event with no registration
  visibility smallint[] not null default '{}' check (visibility <@ array[0,1,2,3]::smallint[]),
  promotion smallint[] not null default '{}' check (promotion <@ array[0,1,2,3]::smallint[]),
  ask_rides boolean not null default true,
  booth_fee numeric(10,2) not null default 0 check (booth_fee between 0 and 100000),
  ask_pickup boolean not null default false,
  ask_app boolean not null default false,
  proof_link text not null default '' check (char_length(proof_link) <= 300),
  notes text not null default '' check (char_length(notes) <= 1000),
  -- The organizer's optional free text for each scored question. Staff read it. It does not change the score.
  audience_note text not null default '' check (char_length(audience_note) <= 500),
  travel_note text not null default '' check (char_length(travel_note) <= 500),
  measure_note text not null default '' check (char_length(measure_note) <= 500),
  brand_note text not null default '' check (char_length(brand_note) <= 500),
  status text not null default 'submitted' check (status in ('submitted', 'info', 'approved', 'declined')),
  decision_note text not null default '' check (char_length(decision_note) <= 1000),
  approved_amount numeric(12,2) check (approved_amount >= 0),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  result_rides integer check (result_rides >= 0),
  result_new_users integer check (result_new_users >= 0),
  result_spent numeric(12,2) check (result_spent >= 0)
);
create index requests_organizer_idx on public.requests (organizer_id);
create index requests_date_idx on public.requests (event_date);
create index requests_code_idx on public.requests (code);

-- Who is Grab staff. Staff rows are added by an admin with SQL, never from the app.
create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.staff s where s.user_id = (select auth.uid())); $$;
revoke all on function public.is_staff() from public, anon;
grant execute on function public.is_staff() to authenticated;

-- Every new sign-up becomes an organizer account, unless an admin creates it as staff.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  org text := trim(coalesce(new.raw_user_meta_data->>'org_name', ''));
  who text := trim(coalesce(new.raw_user_meta_data->>'contact_name', ''));
begin
  if coalesce(new.raw_user_meta_data->>'account_type', 'organizer') = 'staff' then
    return new;
  end if;
  if char_length(org) < 2 then org := 'New organizer'; end if;
  if char_length(who) < 2 then who := 'Organizer'; end if;
  insert into public.organizers (id, email, org_name, contact_name, phone, telegram)
  values (new.id, coalesce(new.email, ''), left(org, 120), left(who, 120),
          left(trim(coalesce(new.raw_user_meta_data->>'phone', '')), 40),
          left(trim(coalesce(new.raw_user_meta_data->>'telegram', '')), 60));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Organizers cannot verify themselves, or move their account to another Telegram chat.
create or replace function public.guard_organizer()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if current_user = 'authenticated' and not public.is_staff() then
    if new.id <> old.id or new.email is distinct from old.email
       or new.verified is distinct from old.verified or new.verified_at is distinct from old.verified_at then
      raise exception 'Only Grab staff can change verification';
    end if;
  end if;
  if current_user = 'authenticated' and new.tg_chat_id is distinct from old.tg_chat_id then
    raise exception 'The Telegram chat is set by the bot';
  end if;
  if new.verified and not coalesce(old.verified, false) then new.verified_at := now(); end if;
  if not new.verified then new.verified_at := null; end if;
  return new;
end $$;
create trigger guard_organizer before update on public.organizers
  for each row execute function public.guard_organizer();

-- Organizers can only send and edit open requests. Only staff can decide.
create or replace function public.guard_request()
returns trigger language plpgsql set search_path = ''
as $$
declare
  is_staff boolean;
begin
  if current_user <> 'authenticated' then
    new.updated_at := now();
    return new;
  end if;
  is_staff := public.is_staff();
  if tg_op = 'INSERT' then
    if not is_staff then
      new.organizer_id := (select auth.uid());
      new.status := 'submitted';
      new.decision_note := '';
      new.approved_amount := null;
      new.reviewed_by := null;
      new.reviewed_at := null;
      new.result_rides := null;
      new.result_new_users := null;
      new.result_spent := null;
      new.grab_package := null;
      new.discuss_packages := null;
      new.ai_status := 'idle';
      new.ai_assessment := null;
      new.rubric_version := null;
      new.agreement_version := null;
      new.agreement_snapshot := null;
      new.agreement_confirmed_at := null;
      new.agreement_confirmed_by := null;
    end if;
    return new;
  end if;
  if is_staff then
    if new.status is distinct from old.status or new.decision_note is distinct from old.decision_note
       or new.approved_amount is distinct from old.approved_amount then
      new.reviewed_by := (select auth.uid());
      new.reviewed_at := now();
    end if;
    new.updated_at := now();
    return new;
  end if;
  if old.status not in ('submitted', 'info') then
    raise exception 'This request is already decided and cannot be changed';
  end if;
  if new.organizer_id <> old.organizer_id
     or new.decision_note is distinct from old.decision_note
     or new.approved_amount is distinct from old.approved_amount
     or new.grab_package is distinct from old.grab_package
     or new.discuss_packages is distinct from old.discuss_packages
     or new.ai_status is distinct from old.ai_status
     or new.ai_assessment is distinct from old.ai_assessment
     or new.rubric_version is distinct from old.rubric_version
     or new.agreement_version is distinct from old.agreement_version
     or new.agreement_snapshot is distinct from old.agreement_snapshot
     or new.agreement_confirmed_at is distinct from old.agreement_confirmed_at
     or new.agreement_confirmed_by is distinct from old.agreement_confirmed_by
     or new.reviewed_by is distinct from old.reviewed_by
     or new.reviewed_at is distinct from old.reviewed_at
     or new.result_rides is distinct from old.result_rides
     or new.result_new_users is distinct from old.result_new_users
     or new.result_spent is distinct from old.result_spent
     or (new.status is distinct from old.status and not (old.status = 'info' and new.status = 'submitted')) then
    raise exception 'Only Grab staff can change review fields';
  end if;
  new.status := 'submitted';
  new.updated_at := now();
  return new;
end $$;
create trigger guard_request before insert or update on public.requests
  for each row execute function public.guard_request();

create or replace function public.touch_rules()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  return new;
end $$;
create trigger touch_rules before update on public.rules
  for each row execute function public.touch_rules();

-- Public ride link: attendees are not signed in, so they only see a few safe fields.
create or replace function public.ride_info(p_code text)
returns json language sql stable security definer set search_path = ''
as $$
  select json_build_object(
    'name', r.name, 'event_date', r.event_date, 'venue', r.venue, 'org_name', o.org_name,
    'approved', r.status = 'approved', 'ask_rides', r.ask_rides,
    'max_off', ru.max_off, 'rides', ru.rides_per_rider)
  from public.requests r
  join public.organizers o on o.id = r.organizer_id
  cross join public.rules ru
  where r.code = upper(left(coalesce(p_code, ''), 8)) and r.status <> 'declined'
  limit 1;
$$;
revoke all on function public.ride_info(text) from public;
grant execute on function public.ride_info(text) to anon, authenticated;

-- Trigger functions are never called directly.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.guard_organizer() from public, anon, authenticated;
revoke execute on function public.guard_request() from public, anon, authenticated;
revoke execute on function public.touch_rules() from public, anon, authenticated;

-- Row-level security
alter table public.organizers enable row level security;
alter table public.staff enable row level security;
alter table public.rules enable row level security;
alter table public.requests enable row level security;

create policy "Organizers read their own account, staff read all" on public.organizers
  for select to authenticated using (id = (select auth.uid()) or (select public.is_staff()));
create policy "Organizers edit their own account, staff edit all" on public.organizers
  for update to authenticated
  using (id = (select auth.uid()) or (select public.is_staff()))
  with check (id = (select auth.uid()) or (select public.is_staff()));

create policy "Staff read their own staff row" on public.staff
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "Signed-in users read the rules" on public.rules;
create policy "Staff and admins read the rules" on public.rules
  for select to authenticated using ((select public.is_staff()) or (select public.is_admin()));
create policy "Staff change the rules" on public.rules
  for update to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));

create policy "Organizers read their own requests, staff read all" on public.requests
  for select to authenticated using (organizer_id = (select auth.uid()) or (select public.is_staff()));
create policy "Organizers send their own requests" on public.requests
  for insert to authenticated with check (organizer_id = (select auth.uid()) or (select public.is_staff()));
create policy "Organizers edit their own requests, staff edit all" on public.requests
  for update to authenticated
  using (organizer_id = (select auth.uid()) or (select public.is_staff()))
  with check (organizer_id = (select auth.uid()) or (select public.is_staff()));
create policy "Organizers withdraw open requests, staff delete" on public.requests
  for delete to authenticated
  using ((organizer_id = (select auth.uid()) and status = 'info') or (select public.is_staff()));

revoke all on public.organizers, public.staff, public.rules, public.requests from anon;

-- Chat between Grab staff and the organizer of one request. Grab's decisions (approve, ask for details,
-- decline) are messages too, marked with their kind.
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests(id) on delete cascade,
  sender_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  from_staff boolean not null default false,
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now(),
  emailed_at timestamptz, -- set by the notify function after it emails the other side
  kind text check (kind in ('approve', 'info', 'decline')) -- set only on a message that carries a Grab decision
);
create index if not exists messages_request_time on public.messages (request_id, created_at);
alter table public.messages enable row level security;
revoke all on public.messages from anon;
revoke update, delete, truncate on public.messages from authenticated;
-- Staff read every thread. An organizer reads the threads of their own requests.
create policy "messages read" on public.messages for select to authenticated using (
  public.is_staff()
  or exists (select 1 from public.requests r where r.id = request_id and r.organizer_id = auth.uid())
);
-- True when Grab staff have written in the chat of this request. It runs as the owner, because a policy
-- on messages cannot read messages itself.
create or replace function public.grab_wrote(p_request uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.messages m where m.request_id = p_request and m.from_staff) $$;
revoke execute on function public.grab_wrote(uuid) from public, anon;
grant execute on function public.grab_wrote(uuid) to authenticated;
-- The sender is the signed-in user, and from_staff must match their role.
-- Grab staff can write on any request, and only they can mark a decision.
-- An organizer writes on their own request once it is approved or Grab has written in its chat.
create policy "messages send" on public.messages for insert to authenticated with check (
  sender_id = (select auth.uid())
  and from_staff = (select public.is_staff())
  and (
    ((select public.is_staff()) and exists (select 1 from public.requests r where r.id = request_id))
    or (
      kind is null
      and exists (
        select 1 from public.requests r
        where r.id = request_id and r.organizer_id = (select auth.uid())
          and (r.status = 'approved' or public.grab_wrote(r.id))
      )
    )
  )
);
-- Live updates for the chat.
alter publication supabase_realtime add table public.messages;

-- Why Grab staff approved or declined a request. Staff only: organizers never see it.
create table if not exists public.decisions (
  request_id uuid primary key references public.requests(id) on delete cascade,
  action text not null check (action in ('approve', 'decline', 'info')),
  reason text not null check (char_length(btrim(reason)) between 3 and 500),
  decided_by uuid not null default auth.uid() references auth.users(id),
  decided_at timestamptz not null default now()
);
alter table public.decisions enable row level security;
revoke all on public.decisions from anon;
create policy "decisions staff read" on public.decisions for select to authenticated using (public.is_staff());
create policy "decisions staff write" on public.decisions for insert to authenticated with check (public.is_staff() and decided_by = auth.uid());
create policy "decisions staff change" on public.decisions for update to authenticated using (public.is_staff()) with check (public.is_staff() and decided_by = auth.uid());

-- A PDF the organizer attaches to a request, in a private bucket.
alter table public.requests
  add column if not exists doc_path text not null default '' check (char_length(doc_path) <= 300),
  add column if not exists doc_name text not null default '' check (char_length(doc_name) <= 200);
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('docs', 'docs', false, 10485760, '{application/pdf}') on conflict (id) do nothing;
-- The organizer's own estimates for "What Grab gets": how many people will see Grab, and how many Grab rides.
alter table public.requests
  add column if not exists est_reach integer check (est_reach between 0 and 10000000),
  add column if not exists est_rides integer check (est_rides between 0 and 10000000);
-- Up to 4 photos of where Grab's brand will show (booth spot, stage, a past event), in the same private bucket.
alter table public.requests add column if not exists brand_images text[] not null default '{}'
  check (cardinality(brand_images) <= 4);
update storage.buckets set allowed_mime_types = '{application/pdf,image/jpeg,image/png,image/webp}' where id = 'docs';
-- Organizers upload only into their own folder (named by their user id). Staff read every file.
create policy "docs upload own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'docs' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "docs read own or staff" on storage.objects for select to authenticated
  using (bucket_id = 'docs' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_staff())));

-- Access through Telegram (supabase/functions/tg-bot). The bot sends link buttons that open the website, signed in.
-- There is no Mini App.

-- The account each Telegram user opens with the bot's link buttons: 'organizer', 'staff', or null after /logout
-- (then the bot asks which account). With no row, the bot opens their organizer account first, then their staff account.
-- Signing out does not unlink Telegram, so Event Partner messages still arrive.
-- signed_out_at: when this Telegram user last sent /logout.
create table if not exists public.tg_signin (
  tg_id bigint primary key,
  account text check (account in ('organizer', 'staff')),
  updated_at timestamptz not null default now()
);
alter table public.tg_signin add column if not exists signed_out_at timestamptz;
alter table public.tg_signin enable row level security;

-- One-time links from the bot's /link. Each one opens Event Partner once in a normal browser, for example on a
-- computer, within 15 minutes (supabase/functions/portal). Only a SHA-256 hash of the link is kept.
create table if not exists public.login_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);
create index if not exists login_links_user on public.login_links (user_id);
alter table public.login_links enable row level security;
-- Only the server functions use these two tables.
revoke all on public.tg_signin, public.login_links from anon, authenticated;

-- portal_links, devices and login_requests below were for the old browser links, which needed a Confirm in Telegram.
-- Nothing uses these three tables now. They can be dropped.

-- One personal portal link per organizer. Only the server reads it.
create table if not exists public.portal_links (
  organizer_id uuid primary key references public.organizers(id) on delete cascade,
  code text not null unique check (char_length(code) >= 24),
  created_at timestamptz not null default now()
);
alter table public.portal_links enable row level security;

-- Browsers the organizer confirmed in Telegram. Each one is trusted for 30 days.
create table if not exists public.devices (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null references public.organizers(id) on delete cascade,
  device_key uuid not null,
  label text not null default '' check (char_length(label) <= 80),
  status text not null default 'trusted' check (status in ('trusted', 'blocked', 'removed')),
  session_id uuid,
  trusted_until timestamptz,
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  unique (organizer_id, device_key)
);
alter table public.devices enable row level security;
create policy "Organizers see their own devices" on public.devices for select to authenticated
  using (organizer_id = (select auth.uid()));

-- A new browser asking to open the portal. The owner confirms or refuses it in Telegram within 2 minutes.
create table if not exists public.login_requests (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null references public.organizers(id) on delete cascade,
  device_key uuid not null,
  label text not null default '' check (char_length(label) <= 80),
  poll_secret text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'denied', 'expired', 'used')),
  tg_message_id bigint,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index if not exists login_requests_org_time on public.login_requests (organizer_id, created_at desc);
alter table public.login_requests enable row level security;

-- Where each person is in the bot's sign-up questions.
create table if not exists public.bot_state (
  chat_id bigint primary key,
  step text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.bot_state enable row level security;

-- Public settings the sign-in page needs, such as the bot's username.
create table if not exists public.app_settings (
  key text primary key,
  value text not null default ''
);
alter table public.app_settings enable row level security;
create policy "Anyone can read app settings" on public.app_settings for select to anon, authenticated using (true);

revoke all on public.portal_links, public.login_requests, public.bot_state from anon, authenticated;
revoke all on public.devices from anon;
revoke insert, update, delete on public.devices, public.app_settings from anon, authenticated;
grant select on public.app_settings to anon, authenticated;
-- Organizers see their devices, but not the device keys or sessions. A key would let a browser in without a Confirm.
grant select (id, organizer_id, label, status, trusted_until, created_at, last_seen) on public.devices to authenticated;

-- Signs one browser out. Only the server calls it, when an organizer removes or blocks a device.
create or replace function public.end_session(p_session uuid)
returns void language sql security definer set search_path = ''
as $$ delete from auth.sessions where id = p_session $$;
revoke execute on function public.end_session(uuid) from public, anon, authenticated;
grant execute on function public.end_session(uuid) to service_role;

-- The web portal: admins, Grab accounts that can be turned off, sign-up links for new organizers, and the history
-- of what each Grab account did. Safe to run more than once.

-- Grab accounts that an admin turned off. A turned-off account cannot sign in, and is not Grab staff any more.
alter table public.staff add column if not exists disabled_at timestamptz;
create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.staff s where s.user_id = (select auth.uid()) and s.disabled_at is null); $$;

-- Admins run the platform for the team: they add Grab accounts and read the history. Grab staff cannot make
-- accounts. The server marks an admin in app_metadata, which a user cannot change.
create or replace function public.is_admin()
returns boolean language sql stable set search_path = ''
as $$ select coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'admin')::boolean, false) $$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- One-time links from Telegram also set up new organizers: a 'join' link belongs to a Telegram user, not to an account.
alter table public.login_links alter column user_id drop not null;
alter table public.login_links add column if not exists purpose text not null default 'login';
alter table public.login_links add column if not exists tg_id bigint;
alter table public.login_links add column if not exists tg_name text not null default '';
alter table public.login_links add column if not exists tg_username text not null default '';
alter table public.login_links drop constraint if exists login_links_purpose;
-- connect: a signed-in person links their Telegram from the website, to get message alerts from the bot.
-- bind: the bot's "Add another account" button. The person signs in or signs up on the website, and that account
-- is linked to their Telegram.
alter table public.login_links add constraint login_links_purpose check (
  (purpose in ('login', 'connect') and user_id is not null) or (purpose in ('join', 'bind') and tg_id is not null));
create index if not exists login_links_tg on public.login_links (tg_id);

-- The history: who did what, and when. Triggers write it, so the app cannot skip it or change it.
create table if not exists public.activity (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid references auth.users(id) on delete set null,
  actor_name text not null default '', -- kept, so the history stays readable after an account is removed
  action text not null check (action in ('approve', 'decline', 'info', 'reopen', 'amount', 'results', 'verify', 'unverify',
    'budget', 'rules', 'account_add', 'account_off', 'account_on', 'password')),
  request_id uuid references public.requests(id) on delete set null,
  organizer_id uuid references public.organizers(id) on delete set null,
  subject text not null default '', -- the event, organizer or Grab account name at that time
  details jsonb not null default '{}'::jsonb
);
create index if not exists activity_at on public.activity (at desc);
alter table public.activity enable row level security;
revoke all on public.activity from anon;
revoke insert, update, delete, truncate on public.activity from authenticated;
drop policy if exists "Grab staff and admins read the history" on public.activity;
create policy "Grab staff and admins read the history" on public.activity for select to authenticated
  using ((select public.is_staff()) or (select public.is_admin()));

create or replace function public.actor_name(p uuid)
returns text language sql stable security definer set search_path = ''
as $$ select coalesce(
  (select s.display_name from public.staff s where s.user_id = p),
  (select coalesce(nullif(u.raw_user_meta_data ->> 'name', ''), u.email) from auth.users u where u.id = p),
  '') $$;
revoke all on function public.actor_name(uuid) from public, anon, authenticated;

-- Grab decides, asks for details, changes an amount or saves results.
create or replace function public.log_request()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  who text;
begin
  if uid is null or not public.is_staff() then return null; end if;
  who := public.actor_name(uid);
  if new.status is distinct from old.status then
    insert into public.activity (actor, actor_name, action, request_id, organizer_id, subject, details)
    values (uid, who,
      case new.status when 'approved' then 'approve' when 'declined' then 'decline' when 'info' then 'info' else 'reopen' end,
      new.id, new.organizer_id, new.name,
      jsonb_strip_nulls(jsonb_build_object('amount', case when new.status = 'approved' then new.approved_amount end,
        'note', nullif(new.decision_note, ''))));
  elsif new.status = 'info' and new.decision_note is distinct from old.decision_note then
    -- Grab asks again, with a new question.
    insert into public.activity (actor, actor_name, action, request_id, organizer_id, subject, details)
    values (uid, who, 'info', new.id, new.organizer_id, new.name, jsonb_strip_nulls(jsonb_build_object('note', nullif(new.decision_note, ''))));
  elsif new.status = 'approved' and new.approved_amount is distinct from old.approved_amount then
    insert into public.activity (actor, actor_name, action, request_id, organizer_id, subject, details)
    values (uid, who, 'amount', new.id, new.organizer_id, new.name,
      jsonb_build_object('amount', new.approved_amount, 'was', old.approved_amount));
  end if;
  if new.result_rides is distinct from old.result_rides or new.result_new_users is distinct from old.result_new_users
     or new.result_spent is distinct from old.result_spent then
    insert into public.activity (actor, actor_name, action, request_id, organizer_id, subject, details)
    values (uid, who, 'results', new.id, new.organizer_id, new.name,
      jsonb_strip_nulls(jsonb_build_object('rides', new.result_rides, 'new_users', new.result_new_users, 'spent', new.result_spent)));
  end if;
  return null;
end $$;
drop trigger if exists log_request on public.requests;
create trigger log_request after update on public.requests for each row execute function public.log_request();

-- The reason Grab wrote for a decision goes with that decision in the history.
create or replace function public.log_decision()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  update public.activity a set details = a.details || jsonb_build_object('reason', new.reason)
  where a.id = (select a2.id from public.activity a2
                where a2.request_id = new.request_id and a2.action = new.action order by a2.at desc limit 1);
  return null;
end $$;
drop trigger if exists log_decision on public.decisions;
create trigger log_decision after insert or update on public.decisions for each row execute function public.log_decision();

-- The budget and the scoring rules: what changed, from what to what.
create or replace function public.log_rules()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  b jsonb := '{}'::jsonb;
  r jsonb := '{}'::jsonb;
begin
  if uid is null or not (public.is_staff() or public.is_admin()) then return null; end if;
  if new.budget is distinct from old.budget then b := b || jsonb_build_object('budget', jsonb_build_array(old.budget, new.budget)); end if;
  if new.max_off is distinct from old.max_off then b := b || jsonb_build_object('max_off', jsonb_build_array(old.max_off, new.max_off)); end if;
  if new.take_pct is distinct from old.take_pct then b := b || jsonb_build_object('take_pct', jsonb_build_array(old.take_pct, new.take_pct)); end if;
  if new.rides_per_rider is distinct from old.rides_per_rider then
    b := b || jsonb_build_object('rides_per_rider', jsonb_build_array(old.rides_per_rider, new.rides_per_rider));
  end if;
  if new.weights is distinct from old.weights then r := r || jsonb_build_object('weights', jsonb_build_array(to_jsonb(old.weights), to_jsonb(new.weights))); end if;
  if new.review_line is distinct from old.review_line then r := r || jsonb_build_object('review_line', jsonb_build_array(old.review_line, new.review_line)); end if;
  if new.keep_pct is distinct from old.keep_pct then r := r || jsonb_build_object('keep_pct', jsonb_build_array(old.keep_pct, new.keep_pct)); end if;
  if new.min_people is distinct from old.min_people then r := r || jsonb_build_object('min_people', jsonb_build_array(old.min_people, new.min_people)); end if;
  if new.min_weeks is distinct from old.min_weeks then r := r || jsonb_build_object('min_weeks', jsonb_build_array(old.min_weeks, new.min_weeks)); end if;
  if b <> '{}'::jsonb then
    insert into public.activity (actor, actor_name, action, details) values (uid, public.actor_name(uid), 'budget', b);
  end if;
  if r <> '{}'::jsonb then
    insert into public.activity (actor, actor_name, action, details) values (uid, public.actor_name(uid), 'rules', r);
  end if;
  return null;
end $$;
drop trigger if exists log_rules on public.rules;
create trigger log_rules after update on public.rules for each row execute function public.log_rules();

-- Grab verifies an organizer, or takes the verification away.
create or replace function public.log_organizer()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null or not public.is_staff() or new.verified is not distinct from old.verified then return null; end if;
  insert into public.activity (actor, actor_name, action, organizer_id, subject)
  values (uid, public.actor_name(uid), case when new.verified then 'verify' else 'unverify' end, new.id, new.org_name);
  return null;
end $$;
drop trigger if exists log_organizer on public.organizers;
create trigger log_organizer after update on public.organizers for each row execute function public.log_organizer();

-- Earlier decisions and questions, so the history does not start empty.
insert into public.activity (at, actor, actor_name, action, request_id, organizer_id, subject, details)
select d.decided_at, d.decided_by, public.actor_name(d.decided_by), d.action, r.id, r.organizer_id, r.name,
  jsonb_strip_nulls(jsonb_build_object('amount', case when d.action = 'approve' then r.approved_amount end, 'reason', d.reason,
    'note', nullif(r.decision_note, '')))
from public.decisions d join public.requests r on r.id = d.request_id
where not exists (select 1 from public.activity a where a.request_id = d.request_id and a.action = d.action);
insert into public.activity (at, actor, actor_name, action, request_id, organizer_id, subject, details)
select r.reviewed_at, r.reviewed_by, public.actor_name(r.reviewed_by), 'info', r.id, r.organizer_id, r.name,
  jsonb_strip_nulls(jsonb_build_object('note', nullif(r.decision_note, '')))
from public.requests r
where r.status = 'info' and r.reviewed_by is not null and r.reviewed_at is not null
  and not exists (select 1 from public.activity a where a.request_id = r.id and a.action = 'info');

-- Ends every session of one user. Only the admin function calls it, when it turns a Grab account off.
create or replace function public.end_user_sessions(p_user uuid)
returns void language sql security definer set search_path = ''
as $$ delete from auth.sessions where user_id = p_user $$;
revoke execute on function public.end_user_sessions(uuid) from public, anon, authenticated;
grant execute on function public.end_user_sessions(uuid) to service_role;

-- To make an account a demo account (run as admin in the SQL editor). A demo account signs in with email and
-- password in any browser, stays signed in until Sign out, and is never linked to anyone's Telegram:
--   update auth.users set raw_app_meta_data = raw_app_meta_data || '{"demo": true}'::jsonb where email = 'someone@example.com';

-- To make an account an admin, who adds Grab accounts on the Admin page (run as admin in the SQL editor):
--   update auth.users set raw_app_meta_data = raw_app_meta_data || '{"admin": true}'::jsonb where email = 'someone@example.com';

-- Grab accounts are made on the Admin page. To make an existing account Grab staff by hand (run as admin in the SQL editor):
--   insert into public.staff (user_id, display_name)
--   select id, 'Grab partnerships reviewer' from auth.users where email = 'someone@example.com';
--   delete from public.organizers where id = (select id from auth.users where email = 'someone@example.com');

-- Grab staff read the scoring rules. Only the Event Partner team (admins) change them. Staff still set the budget.
drop policy if exists "Staff change the rules" on public.rules;
create policy "Staff and admins change the rules" on public.rules
  for update to authenticated using ((select public.is_staff()) or (select public.is_admin())) with check ((select public.is_staff()) or (select public.is_admin()));
create or replace function public.guard_rules()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if not public.is_admin() and (new.weights is distinct from old.weights or new.review_line is distinct from old.review_line
     or new.keep_pct is distinct from old.keep_pct or new.min_people is distinct from old.min_people or new.min_weeks is distinct from old.min_weeks) then
    raise exception 'Only the Event Partner team can change the scoring rules';
  end if;
  return new;
end $$;
drop trigger if exists guard_rules on public.rules;
create trigger guard_rules before update on public.rules for each row execute function public.guard_rules();
-- Sent again after Grab asked for details: when, and the fields the organizer changed ([field, old, new] each).
alter table public.requests add column if not exists resent_at timestamptz;
alter table public.requests add column if not exists changes jsonb;

-- The city of the event (one of Grab's cities in Cambodia, or 'other'), and the last day of an event that runs for
-- more than one day. The app sets in_area from the city.
alter table public.requests add column if not exists city text;
alter table public.requests add column if not exists end_date date;
alter table public.requests drop constraint if exists requests_end_date_check;
alter table public.requests add constraint requests_end_date_check check (end_date is null or end_date >= event_date);

-- The ride costs (max discount per ride, guests who use the link, rides per guest) are admin-only too.
-- Grab staff set only the monthly budget.
create or replace function public.guard_rules()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if not public.is_admin() and (new.weights is distinct from old.weights or new.review_line is distinct from old.review_line
     or new.keep_pct is distinct from old.keep_pct or new.min_people is distinct from old.min_people or new.min_weeks is distinct from old.min_weeks
     or new.max_off is distinct from old.max_off or new.take_pct is distinct from old.take_pct or new.rides_per_rider is distinct from old.rides_per_rider) then
    raise exception 'Only the Event Partner team can change the scoring rules and ride costs';
  end if;
  return new;
end $$;

-- The organizer's package Grab took when it approved (the tier name as saved in brand_note), if any.
alter table public.requests add column if not exists grab_package text;
-- guard_request (live): organizers cannot set grab_package. On insert it is cleared, and an organizer's edit keeps
-- the old value. See the migration guard_request_grab_package.
-- Organizers edit or withdraw only while Grab asks for more details (status 'info'). Migration: organizer_edit_only_on_info.
-- Guest groups the organizer ticked (positions in AUDG in app.js). audience keeps the score of the best group.
alter table public.requests add column if not exists audience_groups smallint[] not null default '{}'
  check (cardinality(audience_groups) <= 8 and audience_groups <@ array[0,1,2,3,4,5,6,7]::smallint[]);
-- Optional audience details (INTL, MINORS in app.js). Null means not answered. Not scored.
alter table public.requests add column if not exists intl smallint check (intl between 0 and 4);
alter table public.requests add column if not exists minors smallint check (minors between 0 and 2);
-- Age ranges (AGES) and ways guests travel (TRAVEL), ticked by the organizer. Not scored.
alter table public.requests add column if not exists age_groups smallint[] not null default '{}'
  check (cardinality(age_groups) <= 5 and age_groups <@ array[0,1,2,3,4]::smallint[]);
alter table public.requests add column if not exists travel_modes smallint[] not null default '{}'
  check (cardinality(travel_modes) <= 4 and travel_modes <@ array[0,1,2,3]::smallint[]);
-- Largest group of guests: a position in AUDG (0 to 7), 8 mixed, 9 not sure yet. main_share: SHARE in app.js. Not scored.
alter table public.requests add column if not exists main_group smallint check (main_group between 0 and 9);
alter table public.requests add column if not exists main_share smallint check (main_share between 0 and 4);
-- How the organizer knows the number of guests (SRC in app.js), the numbers for that answer, and an optional
-- ticket-sales screenshot in the organizer's private docs folder. Not scored.
alter table public.requests add column if not exists attend_source smallint check (attend_source between 0 and 3);
alter table public.requests add column if not exists attend_info jsonb not null default '{}'::jsonb check (jsonb_typeof(attend_info) = 'object' and pg_column_size(attend_info) <= 2000);
alter table public.requests add column if not exists attend_proof text check (attend_proof is null or char_length(attend_proof) <= 300);
alter table public.requests add column if not exists attend_proof_name text check (attend_proof_name is null or char_length(attend_proof_name) <= 200);
-- Start and end time of the event. The app sets ends (the late-night points) from end_time.
alter table public.requests add column if not exists start_time time;
alter table public.requests add column if not exists end_time time;
-- When most guests arrive and leave ({mode, at | from, to | times}, FLOW in app.js), and the pickup and drop-off
-- area (PUDO), with an optional map link and venue plan in the organizer's private docs folder. Not scored.
alter table public.requests add column if not exists arrival jsonb not null default '{}'::jsonb check (jsonb_typeof(arrival) = 'object' and pg_column_size(arrival) <= 1000);
alter table public.requests add column if not exists departure jsonb not null default '{}'::jsonb check (jsonb_typeof(departure) = 'object' and pg_column_size(departure) <= 1000);
alter table public.requests add column if not exists pudo smallint check (pudo between 0 and 3);
alter table public.requests add column if not exists pudo_link text not null default '' check (char_length(pudo_link) <= 300);
alter table public.requests add column if not exists pudo_plan text check (pudo_plan is null or char_length(pudo_plan) <= 300);
alter table public.requests add column if not exists pudo_plan_name text check (pudo_plan_name is null or char_length(pudo_plan_name) <= 200);
-- Sign-up and add-account links open once (portal openOnce).
alter table public.login_links add column if not exists opened_at timestamptz;
-- Ends every sign-in of these accounts (the bot's /logout). Only the server functions can call it.
create or replace function public.forget_sessions(uids uuid[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from auth.sessions where user_id = any(uids);
  delete from auth.refresh_tokens where user_id = any(select u::text from unnest(uids) u);
end $$;
revoke all on function public.forget_sessions(uuid[]) from public, anon, authenticated;
grant execute on function public.forget_sessions(uuid[]) to service_role;

-- Migration requests_proposal_discuss: the offer form (shared goals, packages, support per package).
-- proposal holds { v: 2, shared, packs, support }. discuss_packages holds the package ids Grab staff pick to discuss.
-- guard_request sets discuss_packages to null on an organizer insert and keeps the old value on an organizer update.
alter table public.requests add column if not exists proposal jsonb, add column if not exists discuss_packages text[];
-- Three-stage backend Gemini workflow: extraction, assessment, and verification results + rubric version.
alter table public.requests add column if not exists ai_status text not null default 'idle' check (ai_status in ('idle', 'extracting', 'assessing', 'verifying', 'done', 'error'));
alter table public.requests add column if not exists ai_assessment jsonb;
alter table public.requests add column if not exists rubric_version text;
-- Immutable agreement confirmation with versioned snapshot (replaces chat-text detection).
alter table public.requests add column if not exists agreement_version text;
alter table public.requests add column if not exists agreement_snapshot jsonb;
alter table public.requests add column if not exists agreement_confirmed_at timestamptz;
alter table public.requests add column if not exists agreement_confirmed_by uuid references auth.users(id) on delete set null;

create or replace function public.confirm_agreement(p_request_id uuid, p_version text, p_snapshot jsonb)
returns public.requests language plpgsql security definer set search_path = '' as $$
declare
  r public.requests;
begin
  select * into r from public.requests where id = p_request_id;
  if not found then
    raise exception 'Request not found';
  end if;
  if r.organizer_id <> (select auth.uid()) then
    raise exception 'Only the organizer can confirm this agreement';
  end if;
  if r.status <> 'approved' then
    raise exception 'Only approved requests can be confirmed';
  end if;
  if r.agreement_confirmed_at is not null then
    return r;
  end if;
  update public.requests
  set agreement_version = left(coalesce(nullif(trim(p_version), ''), '2026-04-v1'), 40),
      agreement_snapshot = coalesce(p_snapshot, '{}'::jsonb),
      agreement_confirmed_at = now(),
      agreement_confirmed_by = (select auth.uid())
  where id = p_request_id
  returning * into r;
  return r;
end $$;
revoke all on function public.confirm_agreement(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.confirm_agreement(uuid, text, jsonb) to authenticated;

-- Backend scoring: private rubric stays on the server; organizers never read public.rules or numeric scores.
create or replace function public.eval_request(r public.requests, ru public.rules)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  aud_pts numeric := 0;
  old_aud integer[] := array[0, 1, 2, 3, 4, 5]; -- map fallback
  grp integer;
  aud_scores integer[] := array[4, 5, 3, 2, 1, 3, 3, 2];
  age_pts numeric := 2;
  age_cnt integer := 0;
  has_young boolean := false;
  park_pts numeric := coalesce(r.parking, 0);
  end_pts numeric := coalesce(r.ends, 0);
  est boolean := (r.est_reach is not null or r.est_rides is not null);
  proof_pts numeric := 0;
  vis_pts numeric := 0;
  vis_map integer[] := array[2, 1, 1, 1];
  v integer;
  s0 numeric; s1 numeric; s2 numeric; s3 numeric;
  w0 numeric; w1 numeric; w2 numeric; w3 numeric; wsum numeric;
  p0 numeric; p1 numeric; p2 numeric; p3 numeric;
  score integer;
  plan numeric; riders numeric; rides numeric; ride_cost numeric; booth numeric; cost numeric;
  sup jsonb; tr jsonb; u_cnt numeric; rpu_cnt numeric; per_ride numeric; other_usd numeric := 0;
  dt integer; sent date; notice integer;
  fi integer := -1;
begin
  if r.audience_groups is not null and array_length(r.audience_groups, 1) > 0 then
    foreach grp in array r.audience_groups loop
      if grp between 0 and 7 then
        aud_pts := greatest(aud_pts, aud_scores[grp + 1]);
      end if;
    end loop;
  elsif r.audience is not null then
    aud_pts := case r.audience when 5 then 5 when 4 then 4 when 3 then 3 when 2 then 2 when 1 then 1 else 0 end;
  end if;

  if r.age_groups is not null and array_length(r.age_groups, 1) > 0 then
    age_cnt := array_length(r.age_groups, 1);
    has_young := (0 = any(r.age_groups));
    age_pts := case when not has_young then 1 when age_cnt = 1 then 5 when age_cnt = 2 then 4 else 2 end;
  elsif r.under25 is not null then
    age_pts := r.under25;
  end if;

  if est then
    proof_pts := (case when r.est_reach is not null then 2 else 0 end)
               + (case when r.est_rides is not null then 2 else 0 end)
               + (case when coalesce(r.doc_path, '') <> '' or coalesce(array_length(r.brand_images, 1), 0) > 0 then 1 else 0 end);
  elsif r.proposal is not null and jsonb_typeof(r.proposal->'packs') = 'array' and jsonb_array_length(r.proposal->'packs') > 0 then
    proof_pts := (case when (r.proposal->'packs'->0->'ben'->'usage'->>'pct') is not null or r.attend_source is not null then 2 else 0 end)
               + (case when jsonb_typeof(r.proposal->'shared') = 'array' and jsonb_array_length(r.proposal->'shared') > 0 then 2 else 0 end)
               + (case when coalesce(r.doc_path, '') <> '' or coalesce(r.attend_proof, '') <> '' or coalesce(r.pudo_plan, '') <> '' or coalesce(array_length(r.brand_images, 1), 0) > 0 then 1 else 0 end);
  elsif r.id is not null then
    proof_pts := coalesce(r.proof, 0);
  end if;

  if r.visibility is not null then
    foreach v in array r.visibility loop
      if v between 0 and 3 then vis_pts := vis_pts + vis_map[v + 1]; end if;
    end loop;
  end if;
  if r.proposal is not null and jsonb_typeof(r.proposal->'packs') = 'array' and jsonb_array_length(r.proposal->'packs') > 0 then
    if not (0 = any(coalesce(r.visibility, '{}'::smallint[])))
       and (r.proposal->'packs'->0->'ben' ? 'social' or r.proposal->'packs'->0->'ben' ? 'passes' or r.proposal->'packs'->0->'ben' ? 'intro'
            or (jsonb_typeof(r.proposal->'packs'->0->'extra') = 'array' and jsonb_array_length(r.proposal->'packs'->0->'extra') > 0)) then
      vis_pts := vis_pts + 2;
    end if;
    if r.pudo = 0 and not (3 = any(coalesce(r.visibility, '{}'::smallint[]))) then
      vis_pts := vis_pts + 1;
    end if;
  end if;
  vis_pts := least(5, vis_pts);

  s0 := (aud_pts + age_pts) / 2.0;
  s1 := least(5, park_pts + end_pts);
  s2 := proof_pts;
  s3 := vis_pts;

  w0 := coalesce(ru.weights[1], 30);
  w1 := coalesce(ru.weights[2], 25);
  w2 := coalesce(ru.weights[3], 20);
  w3 := coalesce(ru.weights[4], 25);
  wsum := greatest(1, w0 + w1 + w2 + w3);

  p0 := s0 / 5.0 * w0 / wsum * 100.0;
  p1 := s1 / 5.0 * w1 / wsum * 100.0;
  p2 := s2 / 5.0 * w2 / wsum * 100.0;
  p3 := s3 / 5.0 * w3 / wsum * 100.0;
  score := round(p0 + p1 + p2 + p3)::integer;

  plan := coalesce(r.people, 0) * coalesce(ru.keep_pct, 50) / 100.0;
  riders := plan * coalesce(ru.take_pct, 15) / 100.0;
  rides := riders * coalesce(ru.rides_per_rider, 2);

  if r.proposal is not null and jsonb_typeof(r.proposal->'support') = 'array' and jsonb_array_length(r.proposal->'support') > 0 then
    if coalesce(r.grab_package, '') <> '' then
      select elem into sup from jsonb_array_elements(r.proposal->'support') elem where elem->>'pkg' = r.grab_package limit 1;
    end if;
    if sup is null then
      sup := r.proposal->'support'->0;
    end if;
    tr := sup->'types'->'rides';
    if tr is not null and jsonb_typeof(tr) = 'object' then
      u_cnt := coalesce((tr->>'users')::numeric, riders);
      rpu_cnt := coalesce((tr->>'rides_per_user')::numeric, coalesce(ru.rides_per_rider, 2));
      per_ride := case when tr->>'khr' is not null then (tr->>'khr')::numeric / 4000.0 else coalesce(ru.max_off, 1.5) end;
      rides := u_cnt * rpu_cnt;
      ride_cost := round(rides * per_ride);
    else
      ride_cost := 0;
    end if;
    booth := round(coalesce((sup->'types'->'booth'->>'usd')::numeric, 0));
    other_usd := round(coalesce((sup->'types'->'other'->>'usd')::numeric, 0));
    cost := ride_cost + booth + other_usd;
  else
    ride_cost := case when r.ask_rides then round(rides * coalesce(ru.max_off, 1.5)) else 0 end;
    booth := round(coalesce(r.booth_fee, 0));
    cost := ride_cost + booth;
  end if;

  dt := (r.event_date - current_date);
  sent := coalesce(r.created_at::date, current_date);
  notice := (r.event_date - sent);

  if notice < coalesce(ru.min_weeks, 4) * 7 then fi := 0;
  elsif not coalesce(r.in_area, false) then fi := 1;
  elsif coalesce(r.rival_sponsor, false) then fi := 2;
  elsif plan < coalesce(ru.min_people, 500) then fi := 3;
  end if;

  return jsonb_build_object(
    's', jsonb_build_array(s0, s1, s2, s3),
    'p', jsonb_build_array(p0, p1, p2, p3),
    'score', score,
    'plan', plan,
    'riders', riders,
    'rides', rides,
    'rideCost', ride_cost,
    'booth', booth,
    'cost', cost,
    'dt', dt,
    'notice', notice,
    'fi', fi,
    'proof', proof_pts,
    'vis', vis_pts,
    'selected', (fi < 0 and score >= coalesce(ru.review_line, 60)),
    'need_est', (proof_pts < 4),
    'need_vis', (vis_pts < 5),
    'max_off', coalesce(ru.max_off, 1.5),
    'rides_per_rider', coalesce(ru.rides_per_rider, 2)
  );
end $$;
revoke all on function public.eval_request(public.requests, public.rules) from public, anon, authenticated;

create or replace function public.organizer_requests()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(
    to_jsonb(r) || jsonb_build_object(
      '_dt', (ev->>'dt')::integer,
      '_fi', (ev->>'fi')::integer,
      '_selected', (ev->>'selected')::boolean,
      '_need_est', (ev->>'need_est')::boolean,
      '_need_vis', (ev->>'need_vis')::boolean,
      '_max_off', (ev->>'max_off')::numeric,
      '_rides', (ev->>'rides_per_rider')::numeric
    ) order by r.event_date asc
  ), '[]'::jsonb)
  from public.requests r
  cross join (select * from public.rules where id = 1 limit 1) ru
  cross join lateral (select public.eval_request(r, ru) as ev) s
  where r.organizer_id = (select auth.uid());
$$;
revoke all on function public.organizer_requests() from public, anon;
grant execute on function public.organizer_requests() to authenticated;

create or replace function public.staff_requests()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_staff() then raise exception 'Only Grab staff can read all requests'; end if;
  return (
    select coalesce(jsonb_agg(
      to_jsonb(r) || jsonb_build_object('_c', public.eval_request(r, ru))
      order by r.event_date asc
    ), '[]'::jsonb)
    from public.requests r
    cross join (select * from public.rules where id = 1 limit 1) ru
  );
end $$;
revoke all on function public.staff_requests() from public, anon;
grant execute on function public.staff_requests() to authenticated;

create or replace function public.reset_rules()
returns public.rules language plpgsql security definer set search_path = '' as $$
declare out_row public.rules;
begin
  if not public.is_admin() then raise exception 'Only admins can reset scoring rules'; end if;
  update public.rules
  set weights = array[30, 25, 20, 25], review_line = 60, budget = 2000, keep_pct = 50,
      take_pct = 15, rides_per_rider = 2, max_off = 1.5, min_people = 500, min_weeks = 4
  where id = 1
  returning * into out_row;
  return out_row;
end $$;
revoke all on function public.reset_rules() from public, anon;
grant execute on function public.reset_rules() to authenticated;
