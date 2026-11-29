-- 183: every creator gets their own version of a guided post.
--
-- Three accounts were banned when creators posted the same slideshow and the
-- same numbered video with identical text in identical order. From here on a
-- guided post is never recorded from the shared brief as written:
--
--   * library_briefs.clip_variants holds a pool of light rewordings for each
--     clip's and slide's on-screen text, plus which clips may trade places.
--     Written by the clip-variants edge function, never by the app.
--   * post_variants gives each creator a slot number on a brief. Slots are
--     unique per brief, and the app turns a slot into one order and one choice
--     of wording, so two creators on the same brief cannot get the same post.
--     The version a creator was first shown is frozen here (clips, or the long
--     text copy), so it stays the same across sessions and the server can read
--     exactly what that creator was asked to make.

alter table public.library_briefs add column if not exists clip_variants jsonb;

create table if not exists public.post_variants (
  library_brief_id text not null references public.library_briefs (id) on delete cascade,
  creator_id uuid not null references public.profiles (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  slot integer not null,
  clips jsonb,
  long_text text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (library_brief_id, creator_id),
  unique (library_brief_id, slot)
);

alter table public.post_variants enable row level security;

drop policy if exists post_variants_read on public.post_variants;
create policy post_variants_read on public.post_variants
  for select to authenticated
  using (creator_id = (select auth.uid()) or public.is_member_of(company_id));

-- The creator's slot on a brief: the one they already hold, or the next free one.
create or replace function public.claim_post_variant(p_library_brief_id text)
returns public.post_variants
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company uuid;
  v_row public.post_variants;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  select company_id into v_company from public.library_briefs where id = p_library_brief_id;
  if v_company is null then
    raise exception 'brief not found';
  end if;
  if not public.is_member_of(v_company) then
    raise exception 'not a member of this company';
  end if;

  select * into v_row from public.post_variants
  where library_brief_id = p_library_brief_id and creator_id = auth.uid();
  if found then
    return v_row;
  end if;

  -- One claim at a time per brief, so two creators never take the same slot.
  perform pg_advisory_xact_lock(hashtext('post_variants:' || p_library_brief_id));

  insert into public.post_variants (library_brief_id, creator_id, company_id, slot)
  select p_library_brief_id, auth.uid(), v_company, coalesce(max(slot), -1) + 1
  from public.post_variants where library_brief_id = p_library_brief_id
  on conflict (library_brief_id, creator_id) do nothing;

  select * into v_row from public.post_variants
  where library_brief_id = p_library_brief_id and creator_id = auth.uid();
  return v_row;
end;
$$;

-- Freeze the version this creator was shown. The first write wins: a later call
-- returns what is already stored and changes nothing.
create or replace function public.save_post_variant(p_library_brief_id text, p_clips jsonb default null, p_long_text text default null)
returns public.post_variants
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.post_variants;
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

  update public.post_variants
  set clips = coalesce(clips, p_clips),
      long_text = coalesce(long_text, nullif(trim(p_long_text), '')),
      updated_at = now()
  where library_brief_id = p_library_brief_id and creator_id = auth.uid()
  returning * into v_row;
  if not found then
    raise exception 'no slot claimed';
  end if;
  return v_row;
end;
$$;

revoke all on function public.claim_post_variant(text) from public;
revoke all on function public.save_post_variant(text, jsonb, text) from public;
grant execute on function public.claim_post_variant(text) to authenticated;
grant execute on function public.save_post_variant(text, jsonb, text) to authenticated;
