-- 227: the posts a day are required, not a target. Owner, 2026-12-05: the
-- agreement must say the posts are a requirement of the contract and that the
-- Company may end the agreement when they are not met.
--
-- Section 1 changes from "The target is 2 to 3 posts a day, Monday to Friday."
-- to "The Creator must post 2 to 3 posts a day, Monday to Friday. This is
-- required, not a target. If the Creator posts fewer than 2 posts on a day
-- they are due, the Company may end this agreement at once." This is the
-- standard text, so every campaign's agreement gets it the next time the
-- campaign is saved; creators who signed the old one are then asked to sign.

create function pg_temp.swap(p_fn text, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text;
begin
  select pg_get_functiondef(p.oid) into strict v_def
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = p_fn;
  if position(p_new in v_def) > 0 then
    return;
  end if;
  if position(p_old in v_def) = 0 then
    raise exception '227: % no longer holds %', p_fn, p_old;
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- Written against the text as migration 226 left it (the days are its fourth piece).
select pg_temp.swap('listing_contract',
  $o$The target is %1$s a day%4$s. The first post$o$,
  $n$The Creator must post %1$s a day%4$s. This is required, not a target. If the Creator posts fewer than %5$s on a day they are due, the Company may end this agreement at once. The first post$n$);

select pg_temp.swap('listing_contract',
  $o$    case when public.post_days_label(l.post_days) = '' then '' else ', ' || public.post_days_label(l.post_days) end
  ) || case$o$,
  $n$    case when public.post_days_label(l.post_days) = '' then '' else ', ' || public.post_days_label(l.post_days) end,
    case when l.posts_per_day_min = 1 then '1 post' else l.posts_per_day_min || ' posts' end
  ) || case$n$);
