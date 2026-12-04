-- One-off: sorts the page views recorded before bot filtering existed.
-- Run in the Supabase SQL editor after supabase/analytics.sql. Safe to run more than once.
-- Nothing is deleted; rows are only marked, and the Studio's "Include bots" switch shows them.
--
-- What it can and can't do for old rows:
--   * Unconfirmed: a view with 0 seconds on screen AND 0 scroll never reported back from the
--     page at all, so it is marked unconfirmed (bot_reason 'unconfirmed') and left out.
--     Every other old view stays counted.
--   * User agent and data-centre rules: these can't be applied, because the raw user agent
--     and IP address were never stored (only a daily scrambled code, plus device, browser,
--     system and town). Old rows did already pass the user-agent filter of the time, which
--     dropped bots instead of storing them.

do $$
declare
  v_cutoff timestamptz;
  v_marked integer;
begin
  select ran_at into v_cutoff from public.analytics_migrations where name = 'bot_flags';
  if v_cutoff is null then
    raise exception 'Run supabase/analytics.sql first: it adds the bot columns.';
  end if;

  update public.page_views
  set confirmed = false, bot_reason = 'unconfirmed'
  where created_at < v_cutoff
    and not is_bot
    and confirmed
    and seconds = 0
    and scroll = 0;
  get diagnostics v_marked = row_count;

  raise notice 'Marked % older page views as unconfirmed.', v_marked;
end;
$$;

-- What is counted now, for older rows and newer ones.
select
  case
    when created_at < (select ran_at from public.analytics_migrations where name = 'bot_flags')
      then 'before bot filtering'
    else 'since bot filtering'
  end as rows_from,
  count(*) filter (where not is_bot and confirmed) as counted,
  count(*) filter (where bot_reason = 'unconfirmed') as unconfirmed,
  count(*) filter (where bot_reason = 'ua') as bot_user_agent,
  count(*) filter (where bot_reason = 'datacenter') as bot_datacenter,
  count(*) as total
from public.page_views
group by 1
order by 1;
