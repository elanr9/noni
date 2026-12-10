-- 257: no message is ever written for a person (owner, 2026-12-09).
--
-- 244 had a campaign manager "welcome" each new creator in the main campaign
-- chat and 246 had every manager "say hello" in a private chat. Both were
-- written by the database under a real person's name, with words that person
-- never typed (and, from a sign in name in capitals, "I'm MATILDE"). The
-- owner: "We don't want any default messages like this."
--
-- Both triggers and their functions go. A chat only ever holds what someone
-- sent. campaign_creators (246) and the main chat itself stay as they are.

drop trigger if exists company_members_welcome_creator on public.company_members;
drop function if exists public.welcome_creator_to_main_chat();

drop trigger if exists company_members_managers_greet_creator on public.company_members;
drop function if exists public.managers_greet_new_creator();

-- The messages those triggers wrote.
delete from public.manager_messages
where body like 'Welcome%Ask anything here, or message % privately and %ll help.'
   or body like 'Hey%one of the campaign managers%Message me here anytime you need help.';
