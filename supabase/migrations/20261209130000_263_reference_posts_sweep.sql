-- 263: reference videos are made into guided posts by the server alone (owner, 2026-12-09).
--
-- Until now a reference video only became a post while a manager had the app
-- open: the phone started the run, tried it again and saved the result. Every
-- five minutes the scheduler now asks reference-post to sweep: each company's
-- reference links with no post in the library get a quiet run, a failed run is
-- tried again, and the function saves the finished post itself.

select cron.unschedule('noni-reference-posts-sweep') where exists (select 1 from cron.job where jobname = 'noni-reference-posts-sweep');

select cron.schedule(
  'noni-reference-posts-sweep',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := 'https://zdcmmzofnrdqbwexuqnm.supabase.co/functions/v1/reference-post',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{"step":"sweep"}'::jsonb,
    timeout_milliseconds := 20000
  );
  $$
);
