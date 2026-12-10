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
  tg_user_id bigint unique, -- set by the server when they link their Telegram in the Mini App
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
  parking smallint not null check (parking in (0, 2, 3)),
  ends smallint not null check (ends between 0 and 2),
  proof smallint not null check (proof in (0, 1, 3, 4, 5)),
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

create policy "Signed-in users read the rules" on public.rules
  for select to authenticated using (true);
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
  using ((organizer_id = (select auth.uid()) and status in ('submitted', 'info')) or (select public.is_staff()));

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
  action text not null check (action in ('approve', 'decline')),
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
-- Organizers upload only into their own folder (named by their user id). Staff read every file.
create policy "docs upload own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'docs' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "docs read own or staff" on storage.objects for select to authenticated
  using (bucket_id = 'docs' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_staff())));

-- Access through Telegram (supabase/functions/tg-bot and tma).
-- The whole app runs inside the Telegram Mini App. The tma function signs people in from Telegram's signed launch data.

-- The account each Telegram user has open in the Mini App: 'organizer', 'staff', or null after they sign out.
-- With no row, the Mini App opens their organizer account first, then their staff account.
-- Signing out does not unlink Telegram, so Event Partner messages still arrive.
-- signed_out_at: when this Telegram user last signed out, in the Mini App or with /logout in the bot. An email or demo
-- session that the Mini App started before then ends on the next open.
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

-- To make an account a demo account (run as admin in the SQL editor). A demo account signs in with email and
-- password in any browser, stays signed in until Sign out, and is never linked to anyone's Telegram:
--   update auth.users set raw_app_meta_data = raw_app_meta_data || '{"demo": true}'::jsonb where email = 'someone@example.com';

-- To make an existing account Grab staff (run as admin in the SQL editor):
--   insert into public.staff (user_id, display_name)
--   select id, 'Grab partnerships reviewer' from auth.users where email = 'someone@example.com';
--   delete from public.organizers where id = (select id from auth.users where email = 'someone@example.com');
