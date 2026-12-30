create extension if not exists pgcrypto;
create table if not exists public.bot_submissions (
 id uuid primary key default gen_random_uuid(),
 owner_user_id uuid not null references auth.users(id) on delete cascade,
 owner_discord_id text not null, bot_id text not null, bot_name text not null, avatar_url text,
 short_description text not null, long_description text not null,
 categories text[] not null default '{}', commands jsonb not null default '[]'::jsonb,
 permissions jsonb not null default '[]'::jsonb, tags text[] not null default '{}',
 invite_url text not null, website_url text, support_url text, github_url text, other_links text, reviewer_note text,
 status text not null default 'pending' check(status in ('pending','in_test','approved','rejected')),
 review_reason text, reviewed_by text, review_message_id text, published_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists bot_submissions_owner_created_idx on public.bot_submissions(owner_user_id,created_at desc);
create index if not exists bot_submissions_public_idx on public.bot_submissions(status,published_at desc);
create unique index if not exists bot_submissions_one_active_per_bot_idx on public.bot_submissions(bot_id) where status in ('pending','in_test','approved');
alter table public.bot_submissions enable row level security;
drop policy if exists "Owners can read their bot submissions" on public.bot_submissions;
create policy "Owners can read their bot submissions" on public.bot_submissions for select to authenticated using(owner_user_id=auth.uid());
drop policy if exists "Public can read approved bots" on public.bot_submissions;
create policy "Public can read approved bots" on public.bot_submissions for select to anon,authenticated using(status='approved');
