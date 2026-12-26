create table if not exists public.bottz_analytics (
 id bigint generated always as identity primary key,
 created_at timestamptz not null default now(),
 source text not null check (source in ('website','bot','profile','server')),
 path text not null default '/',
 country text,
 city text
);
create index if not exists bottz_analytics_created_at_idx on public.bottz_analytics(created_at desc);
alter table public.bottz_analytics enable row level security;
revoke all on public.bottz_analytics from anon, authenticated;
