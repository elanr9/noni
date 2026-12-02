-- No two creators hold the same version of a guided post. Each creator's
-- version (migration 183) is picked on their phone from the brief's pool of
-- orders and rewordings. Nothing on the server stopped two phones from
-- freezing the same words in the same order: a brief whose pool was not
-- written yet, a pool rewritten after some creators had opened the brief, or
-- more creators than a small brief has versions. The words of every frozen
-- version now have a signature, and a version another creator already holds
-- is refused, so the app picks another one.

alter table public.post_variants add column if not exists sig text;
create index if not exists post_variants_brief_sig on public.post_variants (library_brief_id, sig);

-- What a version says on screen, in order, case and punctuation aside. Null
-- when it says nothing: there is nothing to tell two such versions apart by.
create or replace function public.post_variant_sig(p_clips jsonb, p_long_text text)
returns text
language sql
immutable
set search_path = public
as $$
  with words as (
    select case
      when nullif(btrim(coalesce(p_long_text, '')), '') is not null then
        btrim(regexp_replace(lower(p_long_text), '[^[:alnum:]]+', ' ', 'g'))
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

revoke all on function public.post_variant_sig(jsonb, text) from public;

update public.post_variants
set sig = public.post_variant_sig(clips, long_text)
where sig is null and (clips is not null or long_text is not null);

-- Freeze the version this creator was shown. The first write wins: a later
-- call returns what is already stored and changes nothing. A version another
-- creator on the brief already holds is refused with 'version taken'.
-- p_force saves it anyway: the app's last resort once the brief has no other
-- version left to give.
drop function if exists public.save_post_variant(text, jsonb, text);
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

  v_sig := public.post_variant_sig(p_clips, nullif(trim(p_long_text), ''));
  -- One freeze at a time per brief, so two creators cannot both pass the check with the same words.
  perform pg_advisory_xact_lock(hashtext('post_variants:' || p_library_brief_id));
  if v_sig is not null and not p_force and exists (
    select 1 from public.post_variants
    where library_brief_id = p_library_brief_id and creator_id <> auth.uid() and sig = v_sig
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
