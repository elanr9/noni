-- 276: a person gets pushes on every phone app they use (owner 2026-12-11).
--
-- profiles.expo_push_token holds one token, the last app that opened. Someone
-- with Noni from TestFlight and Noni in Expo Go on the same phone only got
-- pushes in whichever opened last. Every token a profile registers is now
-- kept here, and pushes go to all of them. The apps keep writing
-- profiles.expo_push_token; a trigger files each one, so no new build is
-- needed. A token belongs to one profile: signing in as someone else on the
-- phone moves it.

create table if not exists public.push_tokens (
  token      text primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  seen_at    timestamptz not null default now()
);

create index if not exists push_tokens_profile_idx on public.push_tokens (profile_id);

-- Read and written by the server only.
alter table public.push_tokens enable row level security;
revoke all on public.push_tokens from anon, authenticated;

create or replace function public.profiles_keep_push_token()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if new.expo_push_token is not null and btrim(new.expo_push_token) <> '' then
    insert into public.push_tokens (token, profile_id)
    values (new.expo_push_token, new.id)
    on conflict (token) do update set profile_id = excluded.profile_id, seen_at = now();
  elsif tg_op = 'UPDATE' and old.expo_push_token is not null then
    -- The app cleared its token: that phone app stops getting pushes.
    delete from public.push_tokens where token = old.expo_push_token and profile_id = new.id;
  end if;
  return new;
end;
$function$;

drop trigger if exists profiles_keep_push_token on public.profiles;
create trigger profiles_keep_push_token
  after insert or update of expo_push_token on public.profiles
  for each row execute function public.profiles_keep_push_token();

insert into public.push_tokens (token, profile_id)
select p.expo_push_token, p.id
  from public.profiles p
 where p.expo_push_token is not null and btrim(p.expo_push_token) <> ''
on conflict (token) do nothing;
