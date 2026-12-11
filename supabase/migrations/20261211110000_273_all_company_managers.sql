-- 273: all company managers.
-- A person on public.all_company_managers is a campaign manager of every
-- company, the ones that exist and the ones made later. Every company shows
-- in their company switcher (company_status_summary, my_companies) and
-- set_active_company seats them as a campaign manager the first time they
-- switch in, since everything else reads the membership row. A seat that was
-- removed comes back the same way. Rows are written by hand (service role);
-- nobody reads or writes the table from the app.

create table if not exists public.all_company_managers (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.all_company_managers enable row level security;

create or replace function public.is_all_company_manager()
returns boolean
language sql
stable security definer
set search_path to 'public'
as $$
  select exists (
    select 1 from public.all_company_managers a where a.profile_id = auth.uid()
  )
$$;
revoke all on function public.is_all_company_manager() from public, anon;
grant execute on function public.is_all_company_manager() to authenticated, service_role;

create or replace function public.set_active_company(p_company_id uuid)
returns public.companies
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_member public.company_members;
  v_company public.companies;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  select * into v_member
  from public.company_members m
  where m.profile_id = v_uid
    and m.company_id = p_company_id
    and m.removed_at is null;

  -- An all company manager is seated on the way in.
  if v_member.company_id is null
     and public.is_all_company_manager()
     and exists (select 1 from public.companies c where c.id = p_company_id) then
    insert into public.company_members (company_id, profile_id, role, permissions)
    values (p_company_id, v_uid, 'campaign_manager', public.default_member_permissions())
    on conflict (company_id, profile_id) do update
      set
        removed_at = null,
        role = case
          when public.company_members.role = 'creator' then 'campaign_manager'
          else public.company_members.role
        end,
        can_create = public.company_members.can_create
          or public.company_members.role = 'creator'
    returning * into v_member;
  end if;

  if v_member.company_id is null and not public.is_platform_admin() then
    raise exception 'not a member of this company' using errcode = '42501';
  end if;

  update public.profiles p
    set
      active_company_id = p_company_id,
      role = case
        when p.role = 'admin' then 'admin'
        when v_member.role is null then p.role
        else v_member.role
      end,
      can_create = coalesce(v_member.can_create, p.can_create)
    where p.id = v_uid;

  update public.company_members
    set last_active_at = now()
    where profile_id = v_uid and company_id = p_company_id;

  select * into v_company from public.companies where id = p_company_id;
  return v_company;
end;
$$;

create or replace function public.my_companies()
returns table(company_id uuid, name text, slug text, logo_path text, role text, can_create boolean, permissions jsonb, is_active boolean, joined_at timestamp with time zone, last_active_at timestamp with time zone, attention jsonb)
language sql
stable security definer
set search_path to 'public'
as $$
  select
    c.id,
    c.name,
    c.slug,
    c.logo_path,
    coalesce(m.role, 'campaign_manager'),
    coalesce(m.can_create, false),
    coalesce(m.permissions, public.default_member_permissions()),
    c.id = public.current_company_id(),
    coalesce(m.created_at, c.created_at),
    m.last_active_at,
    public.company_attention(c.id)
  from public.companies c
  left join public.company_members m
    on m.company_id = c.id
    and m.profile_id = auth.uid()
    and m.removed_at is null
  where m.profile_id is not null
    or public.is_all_company_manager()
  order by (c.id = public.current_company_id()) desc, c.name asc
$$;

CREATE OR REPLACE FUNCTION public.company_status_summary()
 RETURNS TABLE(company_id uuid, name text, logo_path text, role text, is_active boolean, waiting integer, line text, fix integer, unread integer, shoot integer, review integer, brief_due boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_active uuid := public.current_company_id();
  m record;
  v_side text;
  v_today date;
  v_current_drop date;
  v_fix integer;
  v_unread integer;
  v_shoot integer;
  v_review integer;
  v_brief_due boolean;
  v_parts text[];
begin
  for m in
    select c.id, c.name, c.logo_path,
      coalesce(cm.role, 'campaign_manager') as role,
      coalesce(cm.can_create, false) as can_create
    from public.companies c
    left join public.company_members cm
      on cm.company_id = c.id
      and cm.profile_id = v_uid
      and cm.removed_at is null
    where cm.profile_id is not null
      or public.is_all_company_manager()
    order by (c.id = v_active) desc, c.name asc
  loop
    v_unread := public.unread_inbox_count_for(m.id);
    v_today := public.company_local_date(m.id);

    foreach v_side in array (
      case
        when m.role = 'creator' then array['creator']
        when m.can_create then array['manager', 'creator']
        else array['manager']
      end
    )
    loop
      v_fix := 0;
      v_shoot := 0;
      v_review := 0;
      v_brief_due := false;
      v_parts := '{}';

      if v_side = 'creator' then
        select count(*) into v_fix
        from public.assignments a
        where a.company_id = m.id
          and a.creator_id = v_uid
          and a.status = 'changes_requested';

        select count(*) into v_shoot
        from public.assignments a
        where a.company_id = m.id
          and a.creator_id = v_uid
          and a.status = 'assigned'
          and a.scheduled_date = v_today;

        if v_fix > 0 then v_parts := v_parts || (v_fix || ' to fix'); end if;
        if v_unread > 0 then v_parts := v_parts || (v_unread || ' unread'); end if;
        if cardinality(v_parts) = 0 then v_parts := array['Caught up']; end if;
        if v_shoot > 0 then v_parts := v_parts || (v_shoot || ' to make'); end if;
      else
        select
          (select count(*) from public.assignments a
            where a.company_id = m.id and a.status = 'submitted')
          + (select count(*) from public.assignments a
            where a.company_id = m.id
              and a.music_marked_by_creator_at is not null
              and a.music_approved_at is null
              and a.status in ('approved', 'posted'))
          + (select count(*) from public.creator_accounts ca
            where ca.company_id = m.id and ca.status = 'pending')
        into v_review;

        select c.drop_date into v_current_drop
        from public.campaigns c
        where c.company_id = m.id
          and c.status = 'published'
          and c.drop_date is not null
          and c.drop_date <= v_today
        order by c.drop_date desc
        limit 1;

        if v_current_drop is not null
           and (v_current_drop + 6) - v_today <= 2
           and not exists (
             select 1 from public.campaigns c
             where c.company_id = m.id
               and c.drop_date > v_current_drop
           )
           and not exists (
             select 1 from public.weekly_batches b
             where b.company_id = m.id
               and b.week_start > v_current_drop
           ) then
          v_brief_due := true;
        end if;

        if v_review > 0 then v_parts := v_parts || (v_review || ' to review'); end if;
        if v_unread > 0 then v_parts := v_parts || (v_unread || ' unread'); end if;
        if v_brief_due then v_parts := v_parts || 'next week not planned'::text; end if;
        if cardinality(v_parts) = 0 then v_parts := array['Caught up']; end if;
      end if;

      company_id := m.id;
      name := m.name;
      logo_path := m.logo_path;
      role := case when v_side = 'creator' then 'creator' else m.role end;
      is_active := m.id = v_active;
      fix := v_fix;
      unread := v_unread;
      shoot := v_shoot;
      review := v_review;
      brief_due := v_brief_due;
      waiting := v_fix + v_unread + v_review + case when v_brief_due then 1 else 0 end;
      line := array_to_string(v_parts, ', ');
      return next;
    end loop;
  end loop;
end;
$function$;

-- Jacob Kubehl (jacobkubehl3@gmail.com).
insert into public.all_company_managers (profile_id)
select u.id from auth.users u
where lower(u.email) = 'jacobkubehl3@gmail.com'
on conflict do nothing;
