-- Every creator posts their own wording of a guided brief (migration 183):
-- the pool of rewordings and orders is written by the clip-variants and
-- long-text-variants functions. Until now only the app's own save asked for
-- it, so a brief saved from the website, an import or a link had no pool
-- until the first creator opened it, and that creator could be shown the
-- manager's words as they stand. The pool is now asked for the moment a
-- guided brief's clips or text are saved, from anywhere.

create or replace function public.library_brief_request_copies()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fn text;
begin
  if new.kind <> 'Guided' then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and new.clips is not distinct from old.clips
     and new.lt is not distinct from old.lt
     and new.type is not distinct from old.type
     and new.kind is not distinct from old.kind then
    return new;
  end if;
  v_fn := case when new.type = 'Long Text' then 'long-text-variants' else 'clip-variants' end;
  begin
    perform net.http_post(
      url := 'https://zdcmmzofnrdqbwexuqnm.supabase.co/functions/v1/' || v_fn,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
      ),
      body := jsonb_build_object('brief_id', new.id, 'company_id', new.company_id),
      timeout_milliseconds := 150000
    );
  exception when others then
    -- A save never fails for this: the creator's app asks again when it opens the brief.
    raise warning 'brief copies: %', sqlerrm;
  end;
  return new;
end;
$$;

revoke all on function public.library_brief_request_copies() from public;

drop trigger if exists library_brief_request_copies on public.library_briefs;
create trigger library_brief_request_copies
  after insert or update of clips, lt, type, kind on public.library_briefs
  for each row execute function public.library_brief_request_copies();
