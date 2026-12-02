-- A Long Text is one text on screen, and ten creators posting the same one is
-- a ban. Each creator's copy is told apart by its exact characters: two copies
-- that differ only in how they end, where they break or how they open are
-- different posts, so the signature of a Long Text no longer folds case and
-- punctuation away (migration 212 did). Guided clips keep the folded form.

create or replace function public.post_variant_sig(p_clips jsonb, p_long_text text)
returns text
language sql
immutable
set search_path = public
as $$
  with words as (
    select case
      when nullif(btrim(coalesce(p_long_text, '')), '') is not null then
        't:' || btrim(regexp_replace(replace(p_long_text, E'\r', ''), '[ \t]+', ' ', 'g'))
      when p_clips is not null and jsonb_typeof(p_clips) = 'array' then (
        select string_agg(
          btrim(regexp_replace(lower(
            case
              when jsonb_typeof(c.clip -> 'doc' -> 'texts') = 'array' and jsonb_array_length(c.clip -> 'doc' -> 'texts') > 0 then (
                select coalesce(string_agg(coalesce(t.txt ->> 'text', ''), ' ' order by t.ord), '')
                from jsonb_array_elements(c.clip -> 'doc' -> 'texts') with ordinality as t (txt, ord)
              )
              else coalesce(c.clip ->> 'onScreen', '')
            end
          ), '[^[:alnum:]]+', ' ', 'g')),
          '|' order by c.ord
        )
        from jsonb_array_elements(p_clips) with ordinality as c (clip, ord)
      )
      else null
    end as said
  )
  select case when said is null or said !~ '[[:alnum:]]' then null else md5(said) end from words;
$$;

update public.post_variants
set sig = public.post_variant_sig(clips, long_text)
where long_text is not null;

-- The manager's own text is never a creator's version: it is the one string
-- every other copy is closest to, and the one an old app build falls back to.
create or replace function public.save_post_variant(
  p_library_brief_id text,
  p_clips jsonb default null,
  p_long_text text default null,
  p_force boolean default false
)
returns public.post_variants
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.post_variants;
  v_sig text;
  v_long boolean;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if p_clips is not null and (jsonb_typeof(p_clips) <> 'array' or pg_column_size(p_clips) > 400000) then
    raise exception 'bad clips';
  end if;
  if p_long_text is not null and length(p_long_text) > 4000 then
    raise exception 'bad text';
  end if;

  select * into v_row from public.post_variants
  where library_brief_id = p_library_brief_id and creator_id = auth.uid();
  if not found then
    raise exception 'no slot claimed';
  end if;
  if v_row.clips is not null or v_row.long_text is not null then
    return v_row;
  end if;

  v_long := nullif(trim(p_long_text), '') is not null;
  v_sig := public.post_variant_sig(p_clips, nullif(trim(p_long_text), ''));
  -- One freeze at a time per brief, so two creators cannot both pass the check with the same words.
  perform pg_advisory_xact_lock(hashtext('post_variants:' || p_library_brief_id));
  -- A Long Text is never forced: the same text on two accounts is the thing this exists to stop.
  if v_sig is not null and (v_long or not p_force) and exists (
    select 1 from public.post_variants
    where library_brief_id = p_library_brief_id and creator_id <> auth.uid() and sig = v_sig
  ) then
    raise exception 'version taken';
  end if;
  if v_long and exists (
    select 1 from public.library_briefs lb
    where lb.id = p_library_brief_id
      and public.post_variant_sig(null, coalesce(nullif(lb.clips -> 0 ->> 'onScreen', ''), lb.lt ->> 'onScreen')) = v_sig
  ) then
    raise exception 'version taken';
  end if;

  update public.post_variants
  set clips = coalesce(clips, p_clips),
      long_text = coalesce(long_text, nullif(trim(p_long_text), '')),
      sig = coalesce(sig, v_sig),
      updated_at = now()
  where library_brief_id = p_library_brief_id and creator_id = auth.uid()
  returning * into v_row;
  return v_row;
end;
$$;

revoke all on function public.save_post_variant(text, jsonb, text, boolean) from public;
grant execute on function public.save_post_variant(text, jsonb, text, boolean) to authenticated;

-- Migration 211 asks for a brief's copies on every save. A manager editing a
-- brief saves it many times in a few minutes, and each ask is a model call.
-- Only the first save of a burst asks now; the copies for the last edit are
-- written when the first creator opens the brief, who waits for them.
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
  if tg_op = 'UPDATE' then
    if new.clips is not distinct from old.clips
       and new.lt is not distinct from old.lt
       and new.type is not distinct from old.type
       and new.kind is not distinct from old.kind then
      return new;
    end if;
    if old.updated_at > now() - interval '10 minutes' then
      return new;
    end if;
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
    raise warning 'brief copies: %', sqlerrm;
  end;
  return new;
end;
$$;
