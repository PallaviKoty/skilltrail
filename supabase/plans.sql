-- Run once in Supabase: SQL Editor > New query > paste > Run. Safe to re-run.
-- Adds plans: Free = 1 activity, Pro = unlimited. Owner emails are Pro for free.

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  license_key text unique,
  pro_until timestamptz
);
alter table public.profiles enable row level security;
drop policy if exists "read own profile" on public.profiles;
create policy "read own profile" on public.profiles for select to authenticated using (user_id = auth.uid());
-- No insert/update policy: only the redeem-license Edge Function (service role) writes here.
grant select on public.profiles to authenticated;

create table if not exists public.owner_emails (email text primary key);
alter table public.owner_emails enable row level security; -- no policies: invisible to the app
insert into public.owner_emails (email) values ('pallavi.koty@gmail.com') on conflict do nothing;

create or replace function public.is_pro(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.user_id = uid and p.pro_until > now())
      or exists (select 1 from auth.users u join public.owner_emails o on lower(o.email) = lower(u.email)
                 where u.id = uid and u.email_confirmed_at is not null);
$$;
revoke execute on function public.is_pro(uuid) from public, anon, authenticated;

create or replace function public.my_plan() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'pro', public.is_pro(auth.uid()),
    'pro_until', (select pro_until from public.profiles where user_id = auth.uid())
  );
$$;
revoke execute on function public.my_plan() from public, anon;
grant execute on function public.my_plan() to authenticated;

create or replace function public.enforce_activity_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.store = 'activities'
     and not exists (select 1 from public.records r where r.user_id = new.user_id and r.store = 'activities' and r.id = new.id)
     and not public.is_pro(new.user_id)
     and (select count(*) from public.records r where r.user_id = new.user_id and r.store = 'activities') >= 1 then
    raise exception 'FREE_LIMIT: The free plan includes 1 activity. Upgrade to Pro for unlimited activities.';
  end if;
  return new;
end $$;

drop trigger if exists records_activity_limit on public.records;
create trigger records_activity_limit before insert on public.records
  for each row execute function public.enforce_activity_limit();
