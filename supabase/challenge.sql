-- ALBOHOLIC CHALLENGE: the Albanian history quiz at /challenge.
-- Run in the Supabase SQL editor, after supabase/schema.sql and supabase/analytics.sql (it
-- borrows analytics' daily secret, see challenge_ip_hash). Safe to run more than once.
--
-- How it fits together:
--   * challenge_questions is the permanent question bank. Questions are written once (by the
--     Studio's generator or by hand), approved by an admin, and from then on only read. Playing
--     a quiz never adds or changes a question.
--   * Each question points at the Story, Person or Battle it was written from (story_id,
--     person_id or battle_id), so the quiz can link back to it and nothing from those pages is
--     copied here. A question whose page is deleted or unpublished is not served.
--   * historical_period, category and topic are internal: they keep each quiz varied and help
--     the Studio organise the bank. Visitors never choose them.
--   * challenge_sessions is one quiz played by one visitor; challenge_session_questions holds its
--     ten questions, the order the answers were shown in and what the visitor picked. Scores are
--     worked out in the database, never taken from the browser.
--   * challenge_daily / challenge_daily_questions fix each day's ten questions the first time
--     anyone opens the Daily Challenge, so everyone that day gets the same set in the same order.
--     Days follow Albanian time: a new challenge begins at midnight in Tirana.
--   * A finished quiz goes on the leaderboards only when its visitor gives it a name. The boards
--     are read from challenge_sessions; nothing a browser says about its score is believed.
--   * Visitors have no accounts. visitor_id is a random code their browser keeps: it is not a
--     person, it doesn't follow them to another device, and it is gone if they clear their
--     browser data.
--
-- None of these tables can be read or written with the public key; only admins can read them.
-- Visitors reach the quiz through database functions that check every answer and never send a
-- correct answer before it has been given.

-- ---------------------------------------------------------------------------
-- Question bank
-- ---------------------------------------------------------------------------

create table if not exists public.challenge_questions (
  id uuid primary key default gen_random_uuid(),
  question text not null,
  option_a text not null,
  option_b text not null,
  option_c text not null,
  option_d text not null,
  -- Which of option_a..option_d is right. The answers are shuffled for every quiz.
  correct_answer char(1) not null,
  -- Shown after the visitor answers: the right answer and something worth knowing about it.
  explanation text not null,
  difficulty text not null,
  -- Internal only (see the top of this file).
  historical_period text not null,
  -- What the question tests: a date, a person, a place, a battle and so on.
  category text not null,
  -- The subject the question belongs to, shared across a Story, Person and Battle about the
  -- same thing (e.g. 'skanderbeg'), so one quiz doesn't ask about the same subject five times.
  topic text not null,
  -- The one fact the question tests (e.g. 'skanderbeg:torvioll-year'). Two live questions may
  -- not test the same fact, however differently they are worded.
  fact_key text not null,
  -- The page the question was written from. At most one is set; none for a question added by
  -- hand without a source. If the page is deleted the link is cleared, and a generated question
  -- left without its page stops being served.
  story_id uuid references public.stories (id) on delete set null,
  person_id uuid references public.people (id) on delete set null,
  battle_id uuid references public.battles (id) on delete set null,
  source_type text generated always as (
    case
      when story_id is not null then 'story'
      when person_id is not null then 'person'
      when battle_id is not null then 'battle'
    end
  ) stored,
  source_id uuid generated always as (coalesce(story_id, person_id, battle_id)) stored,
  -- 'review' until an admin approves or rejects it. Only approved, active questions are served.
  status text not null default 'review',
  -- Lets an admin take an approved question out of the quiz without deleting it.
  is_active boolean not null default true,
  -- 'generated' by the Studio's generator, or 'manual' when an admin wrote it.
  origin text not null default 'generated',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The rules are added separately so that running this file again updates them.
alter table public.challenge_questions
  drop constraint if exists challenge_questions_text_check,
  drop constraint if exists challenge_questions_answer_check,
  drop constraint if exists challenge_questions_options_distinct,
  drop constraint if exists challenge_questions_difficulty_check,
  drop constraint if exists challenge_questions_period_check,
  drop constraint if exists challenge_questions_category_check,
  drop constraint if exists challenge_questions_keys_check,
  drop constraint if exists challenge_questions_one_source,
  drop constraint if exists challenge_questions_status_check,
  drop constraint if exists challenge_questions_origin_check;

alter table public.challenge_questions
  add constraint challenge_questions_text_check check (
    char_length(btrim(question)) between 10 and 300
    and char_length(btrim(option_a)) between 1 and 150
    and char_length(btrim(option_b)) between 1 and 150
    and char_length(btrim(option_c)) between 1 and 150
    and char_length(btrim(option_d)) between 1 and 150
    and char_length(btrim(explanation)) between 20 and 800
  ),
  add constraint challenge_questions_answer_check check (correct_answer in ('a', 'b', 'c', 'd')),
  -- No two answers may read the same. (Answers that mean the same in different words are
  -- caught when questions are checked, before they are approved.)
  add constraint challenge_questions_options_distinct check (
    lower(btrim(option_a)) not in (lower(btrim(option_b)), lower(btrim(option_c)), lower(btrim(option_d)))
    and lower(btrim(option_b)) not in (lower(btrim(option_c)), lower(btrim(option_d)))
    and lower(btrim(option_c)) <> lower(btrim(option_d))
  ),
  add constraint challenge_questions_difficulty_check check (
    difficulty in ('easy', 'medium', 'hard', 'master')
  ),
  -- Keep in step with CHALLENGE_PERIODS in src/lib/challenge/types.ts.
  add constraint challenge_questions_period_check check (
    historical_period in (
      'ancient', 'medieval', 'ottoman', 'renaissance', 'independence', 'wwi',
      'interwar', 'wwii', 'communist', 'kosovo', 'modern', 'culture'
    )
  ),
  -- Keep in step with CHALLENGE_CATEGORIES in src/lib/challenge/types.ts.
  add constraint challenge_questions_category_check check (
    category in ('date', 'person', 'place', 'event', 'military', 'politics', 'culture', 'consequence')
  ),
  add constraint challenge_questions_keys_check check (
    topic ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    and char_length(topic) <= 60
    and fact_key ~ '^[a-z0-9]+([:._-][a-z0-9]+)*$'
    and char_length(fact_key) <= 120
  ),
  add constraint challenge_questions_one_source check (num_nonnulls(story_id, person_id, battle_id) <= 1),
  add constraint challenge_questions_status_check check (status in ('review', 'approved', 'rejected')),
  add constraint challenge_questions_origin_check check (origin in ('generated', 'manual'));

-- The same question can never be stored twice, even with different spacing, capitals or
-- punctuation, and even if the first copy was rejected (so a rejected question isn't
-- suggested again).
create unique index if not exists challenge_questions_question_key on public.challenge_questions (
  btrim(regexp_replace(lower(question), '[[:space:][:punct:]]+', ' ', 'g'))
);

-- One question per fact. A rejected question frees its fact for a better-worded one.
create unique index if not exists challenge_questions_fact_key on public.challenge_questions (fact_key)
  where status <> 'rejected';

-- Picking a quiz: approved, active questions by difficulty and period.
create index if not exists challenge_questions_live_idx on public.challenge_questions (difficulty, historical_period)
  where status = 'approved' and is_active;

create index if not exists challenge_questions_status_idx on public.challenge_questions (status, created_at desc);
create index if not exists challenge_questions_topic_idx on public.challenge_questions (topic);
create index if not exists challenge_questions_story_idx on public.challenge_questions (story_id) where story_id is not null;
create index if not exists challenge_questions_person_idx on public.challenge_questions (person_id) where person_id is not null;
create index if not exists challenge_questions_battle_idx on public.challenge_questions (battle_id) where battle_id is not null;

create or replace function public.challenge_touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.challenge_touch_updated_at() from public;

drop trigger if exists challenge_questions_touch on public.challenge_questions;
create trigger challenge_questions_touch
  before update on public.challenge_questions
  for each row execute function public.challenge_touch_updated_at();

-- ---------------------------------------------------------------------------
-- Daily Challenge
-- ---------------------------------------------------------------------------

-- One row per day (Albanian time), made the first time anyone opens that day's challenge.
create table if not exists public.challenge_daily (
  day date primary key,
  created_at timestamptz not null default now()
);

-- That day's ten questions, in the order everyone sees them. A question that has been used
-- can't be deleted, only made inactive, so past days and results stay intact.
create table if not exists public.challenge_daily_questions (
  day date not null references public.challenge_daily (day) on delete cascade,
  position smallint not null check (position between 1 and 10),
  question_id uuid not null references public.challenge_questions (id),
  primary key (day, position),
  unique (day, question_id)
);

create index if not exists challenge_daily_questions_question_idx
  on public.challenge_daily_questions (question_id);

-- ---------------------------------------------------------------------------
-- Quizzes played
-- ---------------------------------------------------------------------------

create table if not exists public.challenge_sessions (
  -- Random, so it can't be guessed. Only the visitor's own browser knows it.
  id uuid primary key default gen_random_uuid(),
  mode text not null,
  -- The Daily Challenge this quiz belongs to; null for an ordinary quiz.
  day date references public.challenge_daily (day),
  -- The browser's random code (see the top of this file).
  visitor_id uuid not null,
  -- The visitor's address, scrambled with the day's secret (as in supabase/analytics.sql), only
  -- to stop one machine starting hundreds of quizzes. It can't be turned back into an address.
  ip_hash text,
  status text not null default 'active',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  score integer not null default 0,
  correct_count smallint not null default 0,
  answered_count smallint not null default 0,
  -- From the first question being shown to the last answer.
  duration_ms integer,
  -- Set only if the visitor puts the result on the leaderboard.
  display_name text,
  submitted_at timestamptz
);

-- How many questions the quiz has: 10, fewer only if the bank runs short.
alter table public.challenge_sessions
  add column if not exists question_count smallint not null default 10;

-- The leaderboard name folded for comparison (see challenge_name_key), so a name used by one
-- browser can't be taken by another.
alter table public.challenge_sessions
  add column if not exists name_key text;

-- Set when an admin takes a result off the leaderboards (an offensive name, say). The name is
-- cleared, and the result can't be put back on.
alter table public.challenge_sessions
  add column if not exists removed_at timestamptz;

alter table public.challenge_sessions
  drop constraint if exists challenge_sessions_mode_check,
  drop constraint if exists challenge_sessions_status_check,
  drop constraint if exists challenge_sessions_counts_check,
  drop constraint if exists challenge_sessions_finished_check,
  drop constraint if exists challenge_sessions_submitted_check,
  drop constraint if exists challenge_sessions_name_check;

alter table public.challenge_sessions
  add constraint challenge_sessions_mode_check check (
    (mode = 'standard' and day is null) or (mode = 'daily' and day is not null)
  ),
  add constraint challenge_sessions_status_check check (status in ('active', 'finished')),
  add constraint challenge_sessions_counts_check check (
    score >= 0
    and question_count between 1 and 10
    and answered_count between 0 and question_count
    and correct_count between 0 and answered_count
    and (duration_ms is null or duration_ms >= 0)
  ),
  add constraint challenge_sessions_finished_check check ((status = 'finished') = (finished_at is not null)),
  add constraint challenge_sessions_submitted_check check (
    submitted_at is null
    or (status = 'finished' and display_name is not null and name_key is not null and removed_at is null)
  ),
  -- The full rules for names (allowed characters, reserved names) are checked when a result is
  -- submitted; this is the last line of defence.
  add constraint challenge_sessions_name_check check (
    display_name is null
    or (
      char_length(display_name) between 2 and 20
      and display_name = btrim(display_name)
      and display_name !~ '[[:cntrl:]]'
    )
  );

-- One Daily Challenge per visitor per day.
create unique index if not exists challenge_sessions_daily_visitor
  on public.challenge_sessions (day, visitor_id) where mode = 'daily';

-- The visitor's recent quizzes, so a new quiz avoids questions they have just seen.
create index if not exists challenge_sessions_visitor_idx
  on public.challenge_sessions (visitor_id, started_at desc);

create index if not exists challenge_sessions_started_idx on public.challenge_sessions (started_at);

create index if not exists challenge_sessions_ip_idx
  on public.challenge_sessions (ip_hash, started_at) where ip_hash is not null;

-- Leaderboards: results put on the board, newest first, and each day's Daily Challenge.
create index if not exists challenge_sessions_board_idx
  on public.challenge_sessions (finished_at desc) where submitted_at is not null;

create index if not exists challenge_sessions_daily_board_idx
  on public.challenge_sessions (day, score desc) where mode = 'daily' and submitted_at is not null;

-- Who already uses a name.
create index if not exists challenge_sessions_name_idx
  on public.challenge_sessions (name_key) where submitted_at is not null;

create table if not exists public.challenge_session_questions (
  session_id uuid not null references public.challenge_sessions (id) on delete cascade,
  position smallint not null check (position between 1 and 10),
  question_id uuid not null references public.challenge_questions (id),
  -- The order the answers were shown in, e.g. 'cadb': the first button was option_c. The
  -- browser only ever sends back which button was pressed.
  option_order text not null,
  -- When the question was sent, for the timer and the time bonus.
  served_at timestamptz,
  answered_at timestamptz,
  -- The option picked (a–d), or null if time ran out.
  chosen_answer char(1),
  is_correct boolean,
  points smallint not null default 0,
  -- When the visitor followed "Explore the full story" from this question.
  explored_at timestamptz,
  primary key (session_id, position),
  unique (session_id, question_id)
);

alter table public.challenge_session_questions
  drop constraint if exists challenge_session_questions_order_check,
  drop constraint if exists challenge_session_questions_answer_check;

alter table public.challenge_session_questions
  add constraint challenge_session_questions_order_check check (
    option_order ~ '^[abcd]{4}$'
    and strpos(option_order, 'a') > 0
    and strpos(option_order, 'b') > 0
    and strpos(option_order, 'c') > 0
    and strpos(option_order, 'd') > 0
  ),
  add constraint challenge_session_questions_answer_check check (
    (chosen_answer is null or chosen_answer in ('a', 'b', 'c', 'd'))
    and points >= 0
    and (answered_at is null) = (is_correct is null)
    and (answered_at is null or served_at is not null)
    and (chosen_answer is null or answered_at is not null)
  );

-- Per-question numbers for the Studio (how often asked, how often answered correctly).
create index if not exists challenge_session_questions_question_idx
  on public.challenge_session_questions (question_id);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.challenge_questions enable row level security;
alter table public.challenge_daily enable row level security;
alter table public.challenge_daily_questions enable row level security;
alter table public.challenge_sessions enable row level security;
alter table public.challenge_session_questions enable row level security;

-- Admins manage the question bank from the Studio.
drop policy if exists "Admin manage challenge questions" on public.challenge_questions;
create policy "Admin manage challenge questions" on public.challenge_questions
  for all using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists "Admin read challenge daily" on public.challenge_daily;
create policy "Admin read challenge daily" on public.challenge_daily
  for select using ((select public.is_admin()));

drop policy if exists "Admin read challenge daily questions" on public.challenge_daily_questions;
create policy "Admin read challenge daily questions" on public.challenge_daily_questions
  for select using ((select public.is_admin()));

-- Admins can read quizzes for the numbers, and remove a result or an offensive name.
drop policy if exists "Admin read challenge sessions" on public.challenge_sessions;
create policy "Admin read challenge sessions" on public.challenge_sessions
  for select using ((select public.is_admin()));

drop policy if exists "Admin moderate challenge sessions" on public.challenge_sessions;
create policy "Admin moderate challenge sessions" on public.challenge_sessions
  for update using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists "Admin delete challenge sessions" on public.challenge_sessions;
create policy "Admin delete challenge sessions" on public.challenge_sessions
  for delete using ((select public.is_admin()));

drop policy if exists "Admin read challenge session questions" on public.challenge_session_questions;
create policy "Admin read challenge session questions" on public.challenge_session_questions
  for select using ((select public.is_admin()));

-- ---------------------------------------------------------------------------
-- Playing a quiz
-- ---------------------------------------------------------------------------
-- The site's /api/challenge route calls the public functions at the end of this section and the
-- next with the public key: challenge_start, challenge_question, challenge_answer,
-- challenge_results and challenge_explore here; challenge_daily_start, challenge_submit,
-- challenge_leaderboard and challenge_overview below. Everything that matters is decided in the
-- database, never in the browser: which
-- questions, the order of the answers, whether an answer is right, whether it came in time and
-- how many points it earns. A visitor needs both the quiz's random id and their own random code
-- to see or answer a quiz.
--
-- The rules (keep in step with src/lib/challenge/quiz.ts):
--   * ten questions: 3 easy, 3 medium, 2 hard and 2 master, easiest first;
--   * 25 seconds a question, timed here from the moment the question is sent, with 5 seconds'
--     grace for a slow connection; an answer that comes later counts as no answer;
--   * a right answer scores 100 (easy), 150 (medium), 200 (hard) or 300 (master), plus up to a
--     fifth more the quicker it is; a wrong answer or no answer scores nothing.
--
-- Failures a visitor can cause come back as {"error": "..."} rather than as database errors:
-- bad_request, not_found, not_served, not_finished, rate_limited and no_questions, and when
-- putting a result on the leaderboard name_invalid, name_reserved, name_taken, expired and
-- removed (an admin took it off the boards).

-- The helpers below are internal: only the public functions use them.

create or replace function public.challenge_time_limit_ms()
returns integer
language sql
immutable
set search_path = ''
as $$
  select 25000;
$$;

create or replace function public.challenge_base_points(p_difficulty text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_difficulty
    when 'easy' then 100
    when 'medium' then 150
    when 'hard' then 200
    when 'master' then 300
    else 0
  end;
$$;

-- Points for a right answer given p_elapsed_ms after the question was sent: the base points, plus
-- up to a fifth more, shrinking to nothing as the 25 seconds run out.
create or replace function public.challenge_points(p_difficulty text, p_elapsed_ms integer)
returns integer
language sql
immutable
set search_path = ''
as $$
  select public.challenge_base_points(p_difficulty)
    + round(
      public.challenge_base_points(p_difficulty) * 0.2
      * greatest(public.challenge_time_limit_ms() - greatest(p_elapsed_ms, 0), 0)
      / public.challenge_time_limit_ms()
    )::integer;
$$;

-- The visitor's address scrambled with today's analytics secret (supabase/analytics.sql), used
-- only to stop one machine starting hundreds of quizzes. A new day brings a new secret, so the
-- same address can't be followed from one day to the next.
create or replace function public.challenge_ip_hash(p_ip text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'utc')::date;
  v_new_day date;
  v_salt text;
begin
  if nullif(btrim(coalesce(p_ip, '')), '') is null then
    return null;
  end if;

  insert into public.analytics_salts (day, salt)
  values (v_day, encode(extensions.gen_random_bytes(32), 'hex'))
  on conflict (day) do nothing
  returning day into v_new_day;

  -- As in analytics: a new day's secret replaces yesterday's at once.
  if v_new_day is not null then
    delete from public.analytics_salts where day < v_day;
  end if;

  select salt into v_salt from public.analytics_salts where day = v_day;

  return left(encode(extensions.digest(v_salt || '|challenge|' || btrim(p_ip), 'sha256'), 'hex'), 20);
end;
$$;

-- Today in Albania: the Daily Challenge's day. A new day begins at midnight in Tirana.
create or replace function public.challenge_today()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'Europe/Tirane')::date;
$$;

-- When the next Daily Challenge begins: the coming midnight in Tirana.
create or replace function public.challenge_next_day()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select (public.challenge_today() + 1)::timestamp at time zone 'Europe/Tirane';
$$;

-- When this week began (the weekly leaderboard's start): Monday at midnight in Tirana.
create or replace function public.challenge_week_start()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select date_trunc('week', now() at time zone 'Europe/Tirane') at time zone 'Europe/Tirane';
$$;

-- Whether a browser (30 quizzes an hour) or an address (60; a school or office shares one) has
-- started too many quizzes. More is a script.
create or replace function public.challenge_rate_limited(p_visitor uuid, p_ip_hash text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select (
    select count(*) from public.challenge_sessions
    where visitor_id = p_visitor and started_at > now() - interval '1 hour'
  ) >= 30 or (
    p_ip_hash is not null
    and (
      select count(*) from public.challenge_sessions
      where ip_hash = p_ip_hash and started_at > now() - interval '1 hour'
    ) >= 60
  );
$$;

-- A random order for the four answers, e.g. 'cadb'.
create or replace function public.challenge_shuffle()
returns text
language sql
volatile
set search_path = ''
as $$
  select string_agg(letter, '' order by random()) from unnest(array['a', 'b', 'c', 'd']) as letter;
$$;

-- A question's answers in the order the visitor was shown them.
create or replace function public.challenge_options(p_question uuid, p_order text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_agg(
    case o.letter
      when 'a' then q.option_a
      when 'b' then q.option_b
      when 'c' then q.option_c
      else q.option_d
    end
    order by o.n
  )
  from public.challenge_questions q
  cross join unnest(regexp_split_to_array(p_order, '')) with ordinality as o (letter, n)
  where q.id = p_question;
$$;

-- The published page a question was written from, for "Explore the full story", with its picture.
-- Null if it has none, or if the page has since been unpublished.
create or replace function public.challenge_source(p_question uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case q.source_type
    when 'story' then (
      select jsonb_build_object(
        'type', 'story', 'slug', s.slug, 'title', s.title,
        'image', s.image, 'tone', s.image_tone, 'ai_image', s.ai_image
      )
      from public.stories s where s.id = q.story_id and s.status = 'published'
    )
    when 'person' then (
      select jsonb_build_object(
        'type', 'person', 'slug', p.slug, 'title', p.name,
        'image', p.image, 'tone', p.image_tone, 'ai_image', false
      )
      from public.people p where p.id = q.person_id and p.status = 'published'
    )
    when 'battle' then (
      select jsonb_build_object(
        'type', 'battle', 'slug', b.slug, 'title', b.name,
        'image', b.image, 'tone', b.image_tone, 'ai_image', b.ai_image
      )
      from public.battles b where b.id = q.battle_id and b.status = 'published'
    )
  end
  from public.challenge_questions q
  where q.id = p_question;
$$;

-- Chooses a quiz's questions, easiest first. Only approved, active questions whose page is still
-- published (or that an admin wrote without a page) are used. Each of the ten places is filled
-- in a random order with the best question for it, judged in this order:
--   1. the right difficulty; if that difficulty has run out, the nearest one, and the question
--      keeps (and shows) its real difficulty;
--   2. a subject not already in the quiz, so there is one question about Skanderbeg, not five;
--   3. no more than two questions from one period, three at the very most;
--   4. a question not in p_seen, or else the one seen longest ago (p_seen lists questions to
--      avoid, longest ago first: what the browser has just been given, or recent Daily
--      Challenges);
--   5. a page not already used;
--   6. chance.
-- Fewer than ten questions come back only if the whole bank has fewer than ten to give.
create or replace function public.challenge_choose(p_seen uuid[])
returns uuid[]
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_levels constant text[] := array['easy', 'medium', 'hard', 'master'];
  v_slots text[];
  v_slot text;
  v_seen constant uuid[] := coalesce(p_seen, '{}');
  v_chosen uuid[] := '{}';
  v_topics text[] := '{}';
  v_periods text[] := '{}';
  v_sources uuid[] := '{}';
  v_pick record;
  v_result uuid[];
begin
  select array_agg(slot order by random()) into v_slots
  from unnest(array['easy', 'easy', 'easy', 'medium', 'medium', 'medium', 'hard', 'hard', 'master', 'master']) as slot;

  foreach v_slot in array v_slots loop
    select q.id, q.topic, q.historical_period, q.source_id into v_pick
    from public.challenge_questions q
    left join public.stories st on st.id = q.story_id
    left join public.people pe on pe.id = q.person_id
    left join public.battles ba on ba.id = q.battle_id
    where q.status = 'approved'
      and q.is_active
      and q.id <> all (v_chosen)
      and case q.source_type
        when 'story' then st.status = 'published'
        when 'person' then pe.status = 'published'
        when 'battle' then ba.status = 'published'
        else q.origin = 'manual'
      end
    order by
      abs(array_position(v_levels, q.difficulty) - array_position(v_levels, v_slot)),
      q.topic = any (v_topics),
      cardinality(array_positions(v_periods, q.historical_period)) >= 3,
      array_position(v_seen, q.id) nulls first,
      cardinality(array_positions(v_periods, q.historical_period)) >= 2,
      coalesce(q.source_id = any (v_sources), false),
      random()
    limit 1;

    exit when not found;

    v_chosen := v_chosen || v_pick.id;
    v_topics := v_topics || v_pick.topic;
    v_periods := v_periods || v_pick.historical_period;
    if v_pick.source_id is not null then
      v_sources := v_sources || v_pick.source_id;
    end if;
  end loop;

  select coalesce(array_agg(q.id order by array_position(v_levels, q.difficulty), random()), '{}')
  into v_result
  from public.challenge_questions q
  where q.id = any (v_chosen);

  return v_result;
end;
$$;

-- An ordinary quiz for one browser. It avoids what the browser was given in its last 30 quizzes
-- and, after those, today's Daily Challenge, so ordinary quizzes don't give away the day's
-- answers while the bank has other questions to ask.
create or replace function public.challenge_pick(p_visitor uuid)
returns uuid[]
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_seen uuid[] := '{}';
begin
  if p_visitor is not null then
    select coalesce(array_agg(seen.question_id order by seen.last_seen), '{}') into v_seen
    from (
      select sq.question_id, max(recent.started_at) as last_seen
      from (
        select s.id, s.started_at
        from public.challenge_sessions s
        where s.visitor_id = p_visitor
          and s.started_at > now() - interval '60 days'
        order by s.started_at desc
        limit 30
      ) recent
      join public.challenge_session_questions sq on sq.session_id = recent.id
      group by sq.question_id
    ) seen;
  end if;

  -- Last in the list: treated as the most recently seen of all.
  v_seen := v_seen || coalesce((
    select array_agg(dq.question_id order by dq.position)
    from public.challenge_daily_questions dq
    where dq.day = public.challenge_today()
  ), '{}');

  return public.challenge_choose(v_seen);
end;
$$;

-- A day's Daily Challenge: the same rules, avoiding the questions of the last 90 days'
-- challenges, those used longest ago first.
create or replace function public.challenge_daily_pick(p_day date)
returns uuid[]
language sql
volatile
set search_path = ''
as $$
  select public.challenge_choose(coalesce((
    select array_agg(used.question_id order by used.last_day)
    from (
      select dq.question_id, max(dq.day) as last_day
      from public.challenge_daily_questions dq
      where dq.day < p_day and dq.day >= p_day - 90
      group by dq.question_id
    ) used
  ), '{}'));
$$;

-- Makes sure the day's Daily Challenge exists, choosing its questions the first time anyone
-- opens it, and returns how many questions it has. Whoever comes first chooses; anyone arriving
-- at the same moment waits for that choice and then uses it. A day left empty because the bank
-- was empty is filled the next time someone opens it.
create or replace function public.challenge_daily_ensure(p_day date)
returns integer
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_questions uuid[];
begin
  if not exists (select 1 from public.challenge_daily_questions where day = p_day) then
    insert into public.challenge_daily (day) values (p_day) on conflict (day) do nothing;
    perform 1 from public.challenge_daily where day = p_day for update;

    if not exists (select 1 from public.challenge_daily_questions where day = p_day) then
      v_questions := public.challenge_daily_pick(p_day);
      insert into public.challenge_daily_questions (day, position, question_id)
      select p_day, chosen.position, chosen.question_id
      from unnest(v_questions) with ordinality as chosen (question_id, position);
    end if;
  end if;

  return (select count(*)::integer from public.challenge_daily_questions where day = p_day);
end;
$$;

-- Where a quiz stands, and its current question: the first one not yet answered. The question's
-- clock starts the first time it is sent; sending it again (after a reload) doesn't restart it.
-- The right answer is not included.
create or replace function public.challenge_serve(p_session uuid)
returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_s public.challenge_sessions;
  v_sq public.challenge_session_questions;
  v_q public.challenge_questions;
  v_elapsed integer;
  v_summary jsonb;
begin
  select * into v_s from public.challenge_sessions where id = p_session;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  v_summary := jsonb_build_object(
    'session', v_s.id,
    'mode', v_s.mode,
    'day', v_s.day,
    'total', v_s.question_count,
    'answered', v_s.answered_count,
    'score', v_s.score,
    'correct_count', v_s.correct_count
  );

  select * into v_sq
  from public.challenge_session_questions
  where session_id = p_session and answered_at is null
  order by position
  limit 1;

  if not found then
    return v_summary || jsonb_build_object('state', 'finished');
  end if;

  if v_sq.served_at is null then
    update public.challenge_session_questions
    set served_at = coalesce(served_at, now())
    where session_id = p_session and position = v_sq.position
    returning * into v_sq;
  end if;

  select * into v_q from public.challenge_questions where id = v_sq.question_id;
  v_elapsed := greatest((extract(epoch from now() - v_sq.served_at) * 1000)::integer, 0);

  return v_summary || jsonb_build_object(
    'state', 'question',
    'position', v_sq.position,
    'question', jsonb_build_object(
      'text', v_q.question,
      'difficulty', v_q.difficulty,
      'options', public.challenge_options(v_q.id, v_sq.option_order),
      'points', public.challenge_base_points(v_q.difficulty),
      'time_limit_ms', public.challenge_time_limit_ms(),
      'remaining_ms', greatest(public.challenge_time_limit_ms() - v_elapsed, 0)
    )
  );
end;
$$;

-- The outcome of an answered question: whether it was right, which button was right, the points,
-- the explanation and the page to explore, with the quiz's running totals.
create or replace function public.challenge_reveal(p_session uuid, p_position integer)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'session', s.id,
    'mode', s.mode,
    'day', s.day,
    'total', s.question_count,
    'answered', s.answered_count,
    'score', s.score,
    'correct_count', s.correct_count,
    'finished', s.status = 'finished',
    'position', sq.position,
    'is_correct', sq.is_correct,
    'timed_out', sq.chosen_answer is null,
    'chosen_index', case when sq.chosen_answer is not null then strpos(sq.option_order, sq.chosen_answer::text) - 1 end,
    'correct_index', strpos(sq.option_order, q.correct_answer::text) - 1,
    'points', sq.points,
    'explanation', q.explanation,
    'source', public.challenge_source(q.id)
  )
  from public.challenge_sessions s
  join public.challenge_session_questions sq on sq.session_id = s.id
  join public.challenge_questions q on q.id = sq.question_id
  where s.id = p_session
    and sq.position = p_position
    and sq.answered_at is not null;
$$;

-- Starts a quiz for the visitor and sends its first question. One browser can start 30 quizzes
-- an hour and one address 60 (a school or office shares one address); more is a script.
create or replace function public.challenge_start(p_visitor uuid, p_ip text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ip_hash text;
  v_session uuid;
  v_questions uuid[];
  v_question uuid;
  v_position integer := 0;
begin
  if p_visitor is null then
    return jsonb_build_object('error', 'bad_request');
  end if;

  v_ip_hash := public.challenge_ip_hash(p_ip);
  if public.challenge_rate_limited(p_visitor, v_ip_hash) then
    return jsonb_build_object('error', 'rate_limited');
  end if;

  -- Chosen before the quiz is saved, so this quiz doesn't count as already seen.
  v_questions := public.challenge_pick(p_visitor);
  if cardinality(v_questions) = 0 then
    return jsonb_build_object('error', 'no_questions');
  end if;

  insert into public.challenge_sessions (mode, visitor_id, ip_hash, question_count)
  values ('standard', p_visitor, v_ip_hash, cardinality(v_questions))
  returning id into v_session;

  foreach v_question in array v_questions loop
    v_position := v_position + 1;
    insert into public.challenge_session_questions (session_id, position, question_id, option_order)
    values (v_session, v_position, v_question, public.challenge_shuffle());
  end loop;

  return public.challenge_serve(v_session);
end;
$$;

-- The quiz's current question (after a reload, or after reading an explanation), or
-- {"state": "finished"} once every question is answered.
create or replace function public.challenge_question(p_session uuid, p_visitor uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.challenge_sessions where id = p_session and visitor_id = p_visitor
  ) then
    return jsonb_build_object('error', 'not_found');
  end if;

  return public.challenge_serve(p_session);
end;
$$;

-- Records the button the visitor pressed (p_choice 0–3, as shown) or null when time ran out, and
-- reveals the outcome. Only the question currently on screen can be answered, once: answering
-- it again (a double tap, a retried request) returns the same outcome without changing anything.
-- The last answer finishes the quiz.
create or replace function public.challenge_answer(
  p_session uuid,
  p_visitor uuid,
  p_position integer,
  p_choice integer
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_s public.challenge_sessions;
  v_sq public.challenge_session_questions;
  v_q public.challenge_questions;
  v_elapsed integer;
  v_chosen text;
  v_correct boolean := false;
  v_points integer := 0;
begin
  if p_choice is not null and p_choice not between 0 and 3 then
    return jsonb_build_object('error', 'bad_request');
  end if;

  -- Locked, so two answers sent at once are recorded one after the other.
  select * into v_s
  from public.challenge_sessions
  where id = p_session and visitor_id = p_visitor
  for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  select * into v_sq
  from public.challenge_session_questions
  where session_id = p_session and position = p_position;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  if v_sq.answered_at is not null then
    return public.challenge_reveal(p_session, p_position);
  end if;

  -- Questions are sent one at a time, so a question that has been sent and not answered is the
  -- one on screen.
  if v_sq.served_at is null then
    return jsonb_build_object('error', 'not_served');
  end if;

  select * into v_q from public.challenge_questions where id = v_sq.question_id;
  v_elapsed := greatest((extract(epoch from now() - v_sq.served_at) * 1000)::integer, 0);

  if p_choice is not null and v_elapsed <= public.challenge_time_limit_ms() + 5000 then
    v_chosen := substr(v_sq.option_order, p_choice + 1, 1);
    v_correct := v_chosen = v_q.correct_answer::text;
    if v_correct then
      v_points := public.challenge_points(v_q.difficulty, v_elapsed);
    end if;
  end if;

  update public.challenge_session_questions
  set answered_at = now(), chosen_answer = v_chosen, is_correct = v_correct, points = v_points
  where session_id = p_session and position = p_position;

  update public.challenge_sessions
  set
    answered_count = answered_count + 1,
    correct_count = correct_count + v_correct::integer,
    score = score + v_points
  where id = p_session
  returning * into v_s;

  if v_s.answered_count >= v_s.question_count then
    update public.challenge_sessions
    set
      status = 'finished',
      finished_at = now(),
      -- From the first question appearing to the last answer.
      duration_ms = (
        select greatest((extract(epoch from max(sq.answered_at) - min(sq.served_at)) * 1000)::integer, 0)
        from public.challenge_session_questions sq
        where sq.session_id = p_session
      )
    where id = p_session;
  end if;

  return public.challenge_reveal(p_session, p_position);
end;
$$;

-- A finished quiz in full, for the results page: the totals, how each difficulty went, and every
-- question with the answer given, the right answer, the explanation and the page to explore.
create or replace function public.challenge_results(p_session uuid, p_visitor uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_s public.challenge_sessions;
begin
  select * into v_s
  from public.challenge_sessions
  where id = p_session and visitor_id = p_visitor;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if v_s.status <> 'finished' then
    return jsonb_build_object('error', 'not_finished');
  end if;

  return jsonb_build_object(
    'session', v_s.id,
    'mode', v_s.mode,
    'day', v_s.day,
    'total', v_s.question_count,
    'answered', v_s.answered_count,
    'score', v_s.score,
    'correct_count', v_s.correct_count,
    'accuracy', round(100.0 * v_s.correct_count / v_s.question_count)::integer,
    'duration_ms', v_s.duration_ms,
    'started_at', v_s.started_at,
    'finished_at', v_s.finished_at,
    'submitted', v_s.submitted_at is not null,
    'display_name', v_s.display_name,
    -- A result can be put on the leaderboard for a day after the quiz ends.
    'can_submit', v_s.submitted_at is null and v_s.removed_at is null
      and v_s.finished_at > now() - interval '1 day',
    'placement', public.challenge_placement(v_s.id),
    'next_day', public.challenge_next_day(),
    -- The most this quiz could have scored: every answer right, at once.
    'max_score', (
      select sum(public.challenge_points(q.difficulty, 0))::integer
      from public.challenge_session_questions sq
      join public.challenge_questions q on q.id = sq.question_id
      where sq.session_id = v_s.id
    ),
    'by_difficulty', (
      select jsonb_agg(
        jsonb_build_object('difficulty', d.difficulty, 'total', d.total, 'correct', d.correct, 'points', d.points)
        order by array_position(array['easy', 'medium', 'hard', 'master'], d.difficulty)
      )
      from (
        select
          q.difficulty,
          count(*)::integer as total,
          count(*) filter (where sq.is_correct)::integer as correct,
          sum(sq.points)::integer as points
        from public.challenge_session_questions sq
        join public.challenge_questions q on q.id = sq.question_id
        where sq.session_id = v_s.id
        group by q.difficulty
      ) d
    ),
    'questions', (
      select jsonb_agg(
        jsonb_build_object(
          'position', sq.position,
          'difficulty', q.difficulty,
          'question', q.question,
          'options', public.challenge_options(q.id, sq.option_order),
          'chosen_index', case when sq.chosen_answer is not null then strpos(sq.option_order, sq.chosen_answer::text) - 1 end,
          'correct_index', strpos(sq.option_order, q.correct_answer::text) - 1,
          'is_correct', sq.is_correct,
          'timed_out', sq.chosen_answer is null,
          'points', sq.points,
          'explanation', q.explanation,
          'source', public.challenge_source(q.id)
        )
        order by sq.position
      )
      from public.challenge_session_questions sq
      join public.challenge_questions q on q.id = sq.question_id
      where sq.session_id = v_s.id
    )
  );
end;
$$;

-- Notes that the visitor followed "Explore the full story" from an answered question.
create or replace function public.challenge_explore(p_session uuid, p_visitor uuid, p_position integer)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.challenge_session_questions sq
  set explored_at = now()
  from public.challenge_sessions s
  where s.id = p_session
    and s.visitor_id = p_visitor
    and sq.session_id = s.id
    and sq.position = p_position
    and sq.answered_at is not null
    and sq.explored_at is null;
$$;

-- ---------------------------------------------------------------------------
-- Daily Challenge and leaderboards
-- ---------------------------------------------------------------------------
-- The Daily Challenge is an ordinary quiz on the day's fixed questions: everyone gets the same
-- ten in the same order (each visitor's answer buttons are still shuffled), and each browser
-- plays it once.
--
-- Leaderboards (keep in step with src/lib/challenge/quiz.ts):
--   * daily: today's Daily Challenge, the one quiz everybody can compare;
--   * weekly: every result finished since Monday, Albanian time;
--   * alltime: every result.
-- A result is on a board only once its visitor has given it a name. Each browser appears once
-- per board, with its best result there. Ranked by score, then by time taken.

-- Starts today's Daily Challenge for the visitor, or picks up the one they began: their
-- challenge in progress, or {"state": "finished"} if they have played it.
create or replace function public.challenge_daily_start(p_visitor uuid, p_ip text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_day constant date := public.challenge_today();
  v_session uuid;
  v_ip_hash text;
  v_count integer;
begin
  if p_visitor is null then
    return jsonb_build_object('error', 'bad_request');
  end if;

  select id into v_session
  from public.challenge_sessions
  where mode = 'daily' and day = v_day and visitor_id = p_visitor;
  if found then
    return public.challenge_serve(v_session);
  end if;

  v_ip_hash := public.challenge_ip_hash(p_ip);
  if public.challenge_rate_limited(p_visitor, v_ip_hash) then
    return jsonb_build_object('error', 'rate_limited');
  end if;

  v_count := public.challenge_daily_ensure(v_day);
  if v_count = 0 then
    return jsonb_build_object('error', 'no_questions');
  end if;

  begin
    insert into public.challenge_sessions (mode, day, visitor_id, ip_hash, question_count)
    values ('daily', v_day, p_visitor, v_ip_hash, v_count)
    returning id into v_session;
  exception when unique_violation then
    -- The same browser pressed twice: both get the one challenge.
    select id into v_session
    from public.challenge_sessions
    where mode = 'daily' and day = v_day and visitor_id = p_visitor;
    return public.challenge_serve(v_session);
  end;

  insert into public.challenge_session_questions (session_id, position, question_id, option_order)
  select v_session, dq.position, dq.question_id, public.challenge_shuffle()
  from public.challenge_daily_questions dq
  where dq.day = v_day;

  return public.challenge_serve(v_session);
end;
$$;

-- A leaderboard name tidied (spaces collapsed and trimmed), or null if it isn't allowed: it must
-- be 2 to 20 characters of Latin letters (accents such as ë and ç included), digits, spaces and
-- . _ ' -, with at least one letter. Other alphabets are left out so that no name can copy
-- another with look-alike letters.
create or replace function public.challenge_clean_name(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when n ~ '^[A-Za-z0-9À-ÖØ-öø-ɏ ._''-]{2,20}$' and n ~ '[A-Za-zÀ-ÖØ-öø-ɏ]' then n
  end
  from (select btrim(regexp_replace(normalize(coalesce(p_name, ''), nfc), '\s+', ' ', 'g')) as n) cleaned;
$$;

-- A name folded for comparison: accents dropped, lower case, letters and digits only, so
-- "Arbën K." and "arben k" are the same name.
create or replace function public.challenge_name_key(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(
    lower(translate(
      p_name,
      'ÀÁÂÃÄÅĀĂĄÇĆČĎÈÉÊËĒĘĚÌÍÎÏĪÑŃŇÒÓÔÕÖØŌŐŘŚŠŞŤÙÚÛÜŪŮŰÝŸŹŻŽàáâãäåāăąçćčďèéêëēęěìíîïīñńňòóôõöøōőřśšşťùúûüūůűýÿźżž',
      'aaaaaaaaacccdeeeeeeeiiiiinnnoooooooorssstuuuuuuuyyzzzaaaaaaaaacccdeeeeeeeiiiiinnnoooooooorssstuuuuuuuyyzzz'
    )),
    '[^a-z0-9]', '', 'g'
  );
$$;

-- Whether a name would pass for Alboholic or the people who run it ("Alboholic", "Alb0holic
-- Official", "Admin"). Digits and look-alike letters are read as the letters they imitate.
create or replace function public.challenge_name_reserved(p_name text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select skeleton ~ '(albohollc|moderator|admlnlstrator|offlclal)'
    or skeleton in ('admln', 'staff', 'support', 'system', 'team', 'owner', 'root', 'anonymous')
  from (select translate(public.challenge_name_key(p_name), '0134578i', 'oleastbl') as skeleton) folded;
$$;

-- A leaderboard, best first: each browser's best result on it (internal; the public function
-- below leaves out who is who).
create or replace function public.challenge_board_rows(p_board text)
returns table (
  rank integer,
  visitor_id uuid,
  display_name text,
  score integer,
  correct_count integer,
  question_count integer,
  duration_ms integer,
  finished_at timestamptz
)
language sql
stable
set search_path = ''
as $$
  select
    (rank() over (order by best.score desc, best.duration_ms))::integer,
    best.visitor_id,
    best.display_name,
    best.score,
    best.correct_count::integer,
    best.question_count::integer,
    best.duration_ms,
    best.finished_at
  from (
    select distinct on (s.visitor_id) s.*
    from public.challenge_sessions s
    where s.submitted_at is not null
      and case p_board
        when 'daily' then s.mode = 'daily' and s.day = public.challenge_today()
        when 'weekly' then s.finished_at >= public.challenge_week_start()
        when 'alltime' then true
        else false
      end
    order by s.visitor_id, s.score desc, s.duration_ms, s.finished_at
  ) best;
$$;

-- Where the browser behind a result stands on each board the result counts for, by its best
-- result there. Null until the result is on the leaderboard.
create or replace function public.challenge_placement(p_session uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'daily', case when s.mode = 'daily' and s.day = public.challenge_today() then (
      select r.rank from public.challenge_board_rows('daily') r where r.visitor_id = s.visitor_id
    ) end,
    'weekly', case when s.finished_at >= public.challenge_week_start() then (
      select r.rank from public.challenge_board_rows('weekly') r where r.visitor_id = s.visitor_id
    ) end,
    'alltime', (
      select r.rank from public.challenge_board_rows('alltime') r where r.visitor_id = s.visitor_id
    )
  )
  from public.challenge_sessions s
  where s.id = p_session and s.submitted_at is not null;
$$;

-- Puts a finished quiz on the leaderboard under p_name, once: sending it again changes nothing.
-- The score is the database's own. A name another browser already uses on the board can't be
-- taken, and one network can put at most 10 Daily Challenge results on the board a day.
create or replace function public.challenge_submit(p_session uuid, p_visitor uuid, p_name text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_s public.challenge_sessions;
  v_name text;
  v_key text;
begin
  select * into v_s
  from public.challenge_sessions
  where id = p_session and visitor_id = p_visitor
  for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if v_s.status <> 'finished' then
    return jsonb_build_object('error', 'not_finished');
  end if;

  if v_s.submitted_at is null then
    if v_s.removed_at is not null then
      return jsonb_build_object('error', 'removed');
    end if;
    if v_s.finished_at <= now() - interval '1 day' then
      return jsonb_build_object('error', 'expired');
    end if;

    v_name := public.challenge_clean_name(p_name);
    if v_name is null then
      return jsonb_build_object('error', 'name_invalid');
    end if;
    if public.challenge_name_reserved(v_name) then
      return jsonb_build_object('error', 'name_reserved');
    end if;
    v_key := public.challenge_name_key(v_name);

    -- One name at a time, so two browsers can't claim the same new name at once.
    perform pg_advisory_xact_lock(hashtext('challenge-name:' || v_key));
    if exists (
      select 1 from public.challenge_sessions
      where name_key = v_key and submitted_at is not null and visitor_id <> p_visitor
    ) then
      return jsonb_build_object('error', 'name_taken');
    end if;

    if v_s.mode = 'daily' and v_s.ip_hash is not null and (
      select count(*) from public.challenge_sessions
      where mode = 'daily' and day = v_s.day and ip_hash = v_s.ip_hash and submitted_at is not null
    ) >= 10 then
      return jsonb_build_object('error', 'rate_limited');
    end if;

    update public.challenge_sessions
    set display_name = v_name, name_key = v_key, submitted_at = now()
    where id = p_session
    returning * into v_s;
  end if;

  return jsonb_build_object(
    'session', v_s.id,
    'submitted', true,
    'display_name', v_s.display_name,
    'placement', public.challenge_placement(v_s.id)
  );
end;
$$;

-- A leaderboard ('daily', 'weekly' or 'alltime'): its top p_limit (at most 100), how many are on
-- it, and where the visitor stands if they are. No browser codes or quiz ids are included.
create or replace function public.challenge_leaderboard(
  p_board text,
  p_visitor uuid default null,
  p_limit integer default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit constant integer := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  if p_board is null or p_board not in ('daily', 'weekly', 'alltime') then
    return jsonb_build_object('error', 'bad_request');
  end if;

  return (
    with board as materialized (
      select * from public.challenge_board_rows(p_board)
    )
    select jsonb_build_object(
      'board', p_board,
      'day', case when p_board = 'daily' then public.challenge_today() end,
      'since', case when p_board = 'weekly' then public.challenge_week_start() end,
      'players', (select count(*) from board),
      'entries', coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'rank', top.rank,
            'name', top.display_name,
            'score', top.score,
            'correct', top.correct_count,
            'total', top.question_count,
            'duration_ms', top.duration_ms,
            'finished_at', top.finished_at,
            'is_me', top.visitor_id is not distinct from p_visitor
          )
          order by top.rank, top.finished_at
        )
        from (select * from board order by rank, finished_at limit v_limit) top
      ), '[]'::jsonb),
      'me', (
        select jsonb_build_object(
          'rank', mine.rank,
          'name', mine.display_name,
          'score', mine.score,
          'correct', mine.correct_count,
          'total', mine.question_count,
          'duration_ms', mine.duration_ms,
          'finished_at', mine.finished_at,
          'is_me', true
        )
        from board mine
        where mine.visitor_id = p_visitor
      )
    )
  );
end;
$$;

-- What the Challenge's front page needs: today's Daily Challenge (when the next one begins, how
-- many have finished it, and the visitor's own attempt) and how many quizzes have been played.
create or replace function public.challenge_overview(p_visitor uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_day constant date := public.challenge_today();
begin
  return jsonb_build_object(
    'daily', jsonb_build_object(
      'day', v_day,
      'next_day', public.challenge_next_day(),
      'total', (
        select nullif(count(*), 0) from public.challenge_daily_questions where day = v_day
      ),
      'players', (
        select count(*) from public.challenge_sessions
        where mode = 'daily' and day = v_day and status = 'finished'
      ),
      'mine', (
        select jsonb_build_object(
          'session', s.id,
          'status', case when s.status = 'finished' then 'finished' else 'playing' end,
          'answered', s.answered_count,
          'total', s.question_count,
          'score', s.score,
          'correct_count', s.correct_count,
          'submitted', s.submitted_at is not null
        )
        from public.challenge_sessions s
        where s.mode = 'daily' and s.day = v_day and s.visitor_id = p_visitor
      )
    ),
    'quizzes_played', (select count(*) from public.challenge_sessions where status = 'finished')
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Studio
-- ---------------------------------------------------------------------------
-- The Studio manages questions and moderates the leaderboards through the tables themselves,
-- as an admin (see the policies above). These two only add up what it shows. They run as the
-- caller, so anyone who isn't an admin gets nothing back.

-- The bank at a glance: questions by status, and live questions by period and difficulty.
create or replace function public.challenge_bank_summary()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'total', count(*),
    'approved', count(*) filter (where status = 'approved'),
    'live', count(*) filter (where status = 'approved' and is_active),
    'inactive', count(*) filter (where status = 'approved' and not is_active),
    'review', count(*) filter (where status = 'review'),
    'rejected', count(*) filter (where status = 'rejected'),
    'grid', coalesce((
      select jsonb_agg(jsonb_build_object('period', g.historical_period, 'difficulty', g.difficulty, 'count', g.n))
      from (
        select historical_period, difficulty, count(*) as n
        from public.challenge_questions
        where status = 'approved' and is_active
        group by 1, 2
      ) g
    ), '[]'::jsonb),
    'sources', coalesce((
      select jsonb_object_agg(coalesce(s.source_type, 'none'), s.n)
      from (
        select source_type, count(*) as n
        from public.challenge_questions
        where status = 'approved' and is_active
        group by 1
      ) s
    ), '{}'::jsonb)
  )
  from public.challenge_questions;
$$;

-- How often each question has been played and answered right.
create or replace function public.challenge_question_stats(p_ids uuid[])
returns table (question_id uuid, played bigint, correct bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select sq.question_id,
         count(*) filter (where sq.answered_at is not null),
         count(*) filter (where sq.is_correct)
  from public.challenge_session_questions sq
  where sq.question_id = any (p_ids)
  group by sq.question_id;
$$;

revoke all on function public.challenge_bank_summary() from public, anon;
grant execute on function public.challenge_bank_summary() to authenticated;
revoke all on function public.challenge_question_stats(uuid[]) from public, anon;
grant execute on function public.challenge_question_stats(uuid[]) to authenticated;

-- Supabase lets the public key run every new function by default; these are internal.
revoke all on function public.challenge_time_limit_ms() from public, anon, authenticated;
revoke all on function public.challenge_base_points(text) from public, anon, authenticated;
revoke all on function public.challenge_points(text, integer) from public, anon, authenticated;
revoke all on function public.challenge_ip_hash(text) from public, anon, authenticated;
revoke all on function public.challenge_shuffle() from public, anon, authenticated;
revoke all on function public.challenge_options(uuid, text) from public, anon, authenticated;
revoke all on function public.challenge_source(uuid) from public, anon, authenticated;
revoke all on function public.challenge_choose(uuid[]) from public, anon, authenticated;
revoke all on function public.challenge_pick(uuid) from public, anon, authenticated;
revoke all on function public.challenge_serve(uuid) from public, anon, authenticated;
revoke all on function public.challenge_reveal(uuid, integer) from public, anon, authenticated;
revoke all on function public.challenge_today() from public, anon, authenticated;
revoke all on function public.challenge_next_day() from public, anon, authenticated;
revoke all on function public.challenge_week_start() from public, anon, authenticated;
revoke all on function public.challenge_rate_limited(uuid, text) from public, anon, authenticated;
revoke all on function public.challenge_daily_pick(date) from public, anon, authenticated;
revoke all on function public.challenge_daily_ensure(date) from public, anon, authenticated;
revoke all on function public.challenge_clean_name(text) from public, anon, authenticated;
revoke all on function public.challenge_name_key(text) from public, anon, authenticated;
revoke all on function public.challenge_name_reserved(text) from public, anon, authenticated;
revoke all on function public.challenge_board_rows(text) from public, anon, authenticated;
revoke all on function public.challenge_placement(uuid) from public, anon, authenticated;

-- What the site calls.
revoke all on function public.challenge_start(uuid, text) from public;
grant execute on function public.challenge_start(uuid, text) to anon, authenticated;

revoke all on function public.challenge_question(uuid, uuid) from public;
grant execute on function public.challenge_question(uuid, uuid) to anon, authenticated;

revoke all on function public.challenge_answer(uuid, uuid, integer, integer) from public;
grant execute on function public.challenge_answer(uuid, uuid, integer, integer) to anon, authenticated;

revoke all on function public.challenge_results(uuid, uuid) from public;
grant execute on function public.challenge_results(uuid, uuid) to anon, authenticated;

revoke all on function public.challenge_explore(uuid, uuid, integer) from public;
grant execute on function public.challenge_explore(uuid, uuid, integer) to anon, authenticated;

revoke all on function public.challenge_daily_start(uuid, text) from public;
grant execute on function public.challenge_daily_start(uuid, text) to anon, authenticated;

revoke all on function public.challenge_submit(uuid, uuid, text) from public;
grant execute on function public.challenge_submit(uuid, uuid, text) to anon, authenticated;

revoke all on function public.challenge_leaderboard(text, uuid, integer) from public;
grant execute on function public.challenge_leaderboard(text, uuid, integer) to anon, authenticated;

revoke all on function public.challenge_overview(uuid) from public;
grant execute on function public.challenge_overview(uuid) to anon, authenticated;
