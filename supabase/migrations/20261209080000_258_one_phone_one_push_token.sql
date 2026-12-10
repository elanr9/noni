-- 258: one phone gets a push once (owner, 2026-12-09: "don't ever send double
-- notifications anywhere"). The app saves the phone's push token on the
-- profile that signs in and never clears it on sign out, so a phone that
-- signed in to a second account kept its token on both, and a push that goes
-- to both accounts (two managers of one company) rang twice. A token now
-- belongs to the last profile that saved it; every other profile loses it.
create or replace function public.one_profile_per_push_token()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.expo_push_token is not null then
    update public.profiles
    set expo_push_token = null
    where expo_push_token = new.expo_push_token
      and id <> new.id;
  end if;
  return new;
end;
$$;
revoke all on function public.one_profile_per_push_token() from public, anon, authenticated;

drop trigger if exists profiles_one_push_token on public.profiles;
create trigger profiles_one_push_token
  after insert or update of expo_push_token on public.profiles
  for each row
  when (new.expo_push_token is not null)
  execute function public.one_profile_per_push_token();
