-- 247: a name typed in all capitals or all lowercase is stored the way a name
-- is written ("MATILDE GIORDANI" -> "Matilde Giordani"). A name with mixed
-- case is left exactly as typed (owner, 2026-12-08).

create or replace function public.tidy_profile_name()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.full_name is not null
     and new.full_name ~ '[[:alpha:]]'
     and (new.full_name = upper(new.full_name) or new.full_name = lower(new.full_name)) then
    new.full_name := initcap(new.full_name);
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_tidy_name on public.profiles;
create trigger profiles_tidy_name
  before insert or update of full_name on public.profiles
  for each row execute function public.tidy_profile_name();

update public.profiles
set full_name = initcap(full_name)
where full_name ~ '[[:alpha:]]'
  and (full_name = upper(full_name) or full_name = lower(full_name));
