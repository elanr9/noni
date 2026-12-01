-- Noni migration 194: more than one platform admin.
-- Migration 048 allowed a single profile with role admin. Noni now has more
-- than one person running ops, so the one-row limit goes. Who holds the role
-- is still set only by the service role (protect_platform_admin_role, 095).

drop index if exists public.profiles_single_platform_admin;
