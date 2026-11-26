-- Shareable report snapshots: the "שתף קישור צפייה" feature of the budget export dialog.
-- Idempotent; safe to run any number of times.
--
-- A snapshot is a frozen copy of the *filtered* figures the family chose to share (the app strips what
-- the sharer switched off BEFORE saving, so hidden data is never stored). Whoever has the link
-- /share/<token> can read it -- and only it -- with no access to the rest of the app.
--
-- Access model ("read by token only"):
--   * The table has Row Level Security ON and a policy that denies every direct read and write, and the
--     anon / authenticated roles have no table privileges at all. Nobody can list tokens or read rows
--     with the anon key.
--   * The only doors are four SECURITY DEFINER functions, each of which needs the token:
--       create_shared_report(...)        -> stores a snapshot, returns a new random token
--       get_shared_report(token)         -> the snapshot, unless the link is missing or expired
--       shared_report_statuses(tokens[]) -> which of YOUR tokens are still active (for the "active links" list)
--       revoke_shared_report(token)      -> deletes the link immediately ("בטל שיתוף")
--   * A token is 64 hex characters of randomness, so it can't be guessed.
--
-- Why an explicit deny policy instead of none: migration 0025's sweep gives any table that has NO policy
-- the app's "anon full access" policy whenever it is re-run, which would open this table. A policy that
-- already exists is left alone.

create table if not exists public.shared_reports (
  id uuid primary key default gen_random_uuid(),
  token text not null unique,
  title text not null default '',
  payload jsonb not null,
  options jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz
);

create index if not exists shared_reports_expires_at_idx on public.shared_reports (expires_at);

alter table public.shared_reports enable row level security;

drop policy if exists "no direct access" on public.shared_reports;
create policy "no direct access" on public.shared_reports
  for all to anon, authenticated
  using (false) with check (false);

revoke all on table public.shared_reports from anon, authenticated;

-- ---------------------------------------------------------------------------
-- The four doors
-- ---------------------------------------------------------------------------

create or replace function public.create_shared_report(
  p_title text,
  p_payload jsonb,
  p_options jsonb default '{}'::jsonb,
  p_expires_at timestamptz default null
)
returns text
language plpgsql
security definer
set search_path = public, pg_catalog
as $fn$
declare
  v_token text;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'invalid report payload' using errcode = '22023';
  end if;
  if length(p_payload::text) > 2000000 then
    raise exception 'report is too large to share' using errcode = '54000';
  end if;
  if p_expires_at is not null and p_expires_at <= now() then
    raise exception 'expiry must be in the future' using errcode = '22023';
  end if;

  -- housekeeping: drop links that expired a while ago
  delete from public.shared_reports
   where expires_at is not null and expires_at < now() - interval '30 days';

  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.shared_reports (token, title, payload, options, expires_at)
  values (v_token, coalesce(left(p_title, 200), ''), p_payload, coalesce(p_options, '{}'::jsonb), p_expires_at);
  return v_token;
end
$fn$;

create or replace function public.get_shared_report(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_catalog
as $fn$
  select jsonb_build_object(
           'title', r.title,
           'payload', r.payload,
           'options', r.options,
           'created_at', r.created_at,
           'expires_at', r.expires_at
         )
    from public.shared_reports r
   where r.token = p_token
     and (r.expires_at is null or r.expires_at > now());
$fn$;

create or replace function public.shared_report_statuses(p_tokens text[])
returns table (token text, title text, created_at timestamptz, expires_at timestamptz)
language sql
stable
security definer
set search_path = public, pg_catalog
as $fn$
  select r.token, r.title, r.created_at, r.expires_at
    from public.shared_reports r
   where r.token = any (p_tokens[1:50])
     and (r.expires_at is null or r.expires_at > now());
$fn$;

create or replace function public.revoke_shared_report(p_token text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_catalog
as $fn$
declare
  v_deleted integer;
begin
  delete from public.shared_reports where token = p_token;
  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end
$fn$;

revoke all on function public.create_shared_report(text, jsonb, jsonb, timestamptz) from public;
revoke all on function public.get_shared_report(text) from public;
revoke all on function public.shared_report_statuses(text[]) from public;
revoke all on function public.revoke_shared_report(text) from public;

grant execute on function public.create_shared_report(text, jsonb, jsonb, timestamptz) to anon, authenticated;
grant execute on function public.get_shared_report(text) to anon, authenticated;
grant execute on function public.shared_report_statuses(text[]) to anon, authenticated;
grant execute on function public.revoke_shared_report(text) to anon, authenticated;

-- Let the API pick up the new functions right away.
notify pgrst, 'reload schema';
