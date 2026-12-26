-- Votaciones del directorio público de servidores Bottz
create table if not exists public.server_votes (
  id bigint generated always as identity primary key,
  guild_id text not null references public.servers(guild_id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint server_votes_one_per_user unique (guild_id, user_id)
);

create index if not exists server_votes_guild_id_idx
  on public.server_votes(guild_id);

alter table public.server_votes enable row level security;
revoke all on public.server_votes from anon, authenticated;
grant select, insert on public.server_votes to authenticated;
grant usage, select on sequence public.server_votes_id_seq to authenticated;

drop policy if exists "Users can vote once per server" on public.server_votes;
create policy "Users can vote once per server"
on public.server_votes
for insert
to authenticated
with check (user_id = auth.uid());

create or replace function public.server_vote_stats(p_guild_id text)
returns table(vote_count bigint, has_voted boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(*) from public.server_votes v where v.guild_id = p_guild_id),
    exists (
      select 1 from public.server_votes v
      where v.guild_id = p_guild_id and v.user_id = auth.uid()
    );
$$;

revoke all on function public.server_vote_stats(text) from public;
grant execute on function public.server_vote_stats(text) to anon, authenticated;

notify pgrst, 'reload schema';
