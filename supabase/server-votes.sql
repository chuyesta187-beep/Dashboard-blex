-- Votaciones del directorio público de servidores Bottz
-- Permite un voto por cuenta y servidor cada 12 horas.

create table if not exists public.server_votes (
  id bigint generated always as identity primary key,
  guild_id text not null references public.servers(guild_id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Migración desde la versión anterior (un voto permanente por servidor).
alter table public.server_votes
  drop constraint if exists server_votes_one_per_user;

create index if not exists server_votes_guild_id_idx
  on public.server_votes(guild_id);
create index if not exists server_votes_user_cooldown_idx
  on public.server_votes(guild_id,user_id,created_at desc);

alter table public.server_votes enable row level security;
revoke all on public.server_votes from anon, authenticated, public;
grant select on public.server_votes to authenticated;

drop policy if exists "Users can vote once per server" on public.server_votes;
drop policy if exists "Users can read their votes" on public.server_votes;
create policy "Users can read their votes"
on public.server_votes for select to authenticated
using (user_id = auth.uid());

-- Solo el backend con service_role puede registrar votos tras validar
-- la sesión de Discord/Supabase y el token de Cloudflare.
create or replace function public.server_cast_vote(p_guild_id text,p_user_id uuid)
returns table(result_status text,vote_count bigint,seconds_remaining integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  last_vote timestamptz;
  remaining integer;
begin
  if not exists (
    select 1 from public.servers s
    where s.guild_id=p_guild_id and s.status='published'
  ) then
    raise exception 'Servidor no disponible para votar' using errcode='P0002';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_guild_id||':'||p_user_id::text,0));

  select max(v.created_at) into last_vote
  from public.server_votes v
  where v.guild_id=p_guild_id and v.user_id=p_user_id;

  if last_vote is not null and last_vote > now()-interval '12 hours' then
    remaining:=greatest(1,ceil(extract(epoch from (last_vote+interval '12 hours'-now())))::integer);
    return query
      select 'cooldown'::text,
        (select count(*) from public.server_votes v where v.guild_id=p_guild_id),
        remaining;
    return;
  end if;

  insert into public.server_votes(guild_id,user_id) values(p_guild_id,p_user_id);

  return query
    select 'success'::text,
      (select count(*) from public.server_votes v where v.guild_id=p_guild_id),
      0;
end;
$$;

create or replace function public.server_vote_stats(p_guild_id text)
returns table(vote_count bigint,has_voted boolean,seconds_remaining integer)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(*) from public.server_votes v where v.guild_id=p_guild_id),
    coalesce((
      select v.created_at > now()-interval '12 hours'
      from public.server_votes v
      where v.guild_id=p_guild_id and v.user_id=auth.uid()
      order by v.created_at desc limit 1
    ),false),
    coalesce((
      select greatest(0,ceil(extract(epoch from (v.created_at+interval '12 hours'-now())))::integer)
      from public.server_votes v
      where v.guild_id=p_guild_id and v.user_id=auth.uid()
      order by v.created_at desc limit 1
    ),0);
$$;

revoke all on function public.server_vote_stats(text) from public;
grant execute on function public.server_vote_stats(text) to anon,authenticated;
revoke all on function public.server_cast_vote(text,uuid) from public,anon,authenticated;
grant execute on function public.server_cast_vote(text,uuid) to service_role;


-- Ranking público semanal: solo expone datos agregados, nunca los usuarios que votaron.
create or replace function public.weekly_server_ranking()
returns table(
  guild_id text,
  guild_name text,
  icon_hash text,
  category text,
  short_description text,
  description text,
  invite_url text,
  created_at timestamptz,
  vote_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$

  select
    s.guild_id,
    s.guild_name,
    s.icon_hash,
    s.category,
    s.short_description,
    s.description,
    s.invite_url,
    s.created_at,
    count(v.id)::bigint as vote_count
  from public.servers s
  join public.server_votes v on v.guild_id=s.guild_id
  where s.status='published'
    and v.created_at >= now()-interval '7 days'
  group by s.guild_id,s.guild_name,s.icon_hash,s.category,
    s.short_description,s.description,s.invite_url,s.created_at
  order by count(v.id) desc,max(v.created_at) desc
  limit 6;
$$;

revoke all on function public.weekly_server_ranking() from public;
grant execute on function public.weekly_server_ranking() to anon, authenticated;

notify pgrst, 'reload schema';
