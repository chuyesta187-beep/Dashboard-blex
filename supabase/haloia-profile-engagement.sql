-- Haloia: likes y visitas de perfiles públicos
-- Ejecutar una sola vez en Supabase SQL Editor.

create table if not exists public.haloia_profile_views (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  device_key text not null,
  visitor_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists haloia_profile_views_profile_device_uq
  on public.haloia_profile_views(profile_id, device_key);
create unique index if not exists haloia_profile_views_profile_user_uq
  on public.haloia_profile_views(profile_id, visitor_user_id)
  where visitor_user_id is not null;

create table if not exists public.haloia_profile_likes (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint haloia_profile_likes_profile_user_uq unique(profile_id, user_id)
);

alter table public.haloia_profile_views enable row level security;
alter table public.haloia_profile_likes enable row level security;
revoke all on public.haloia_profile_views from anon, authenticated;
revoke all on public.haloia_profile_likes from anon, authenticated;

create or replace function public.haloia_record_profile_view(p_username text, p_device_key text)
returns table(views bigint, counted boolean)
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_profile_id uuid;
  v_user_id uuid := auth.uid();
  v_counted boolean := false;
begin
  if p_device_key is null or p_device_key !~ '^[a-zA-Z0-9-]{20,80}$' then
    raise exception 'Identificador de dispositivo no válido';
  end if;
  select id into v_profile_id from public.profiles where lower(username)=lower(trim(p_username));
  if v_profile_id is null then raise exception 'Perfil no encontrado'; end if;
  if not exists (
    select 1 from public.haloia_profile_views v
    where v.profile_id=v_profile_id
      and (v.device_key=p_device_key or (v_user_id is not null and v.visitor_user_id=v_user_id))
  ) then
    begin
      insert into public.haloia_profile_views(profile_id,device_key,visitor_user_id)
      values(v_profile_id,p_device_key,v_user_id);
      v_counted := true;
    exception when unique_violation then
      v_counted := false;
    end;
  end if;
  return query select count(*)::bigint, v_counted
    from public.haloia_profile_views where profile_id=v_profile_id;
end;
$$;

create or replace function public.haloia_profile_like_status(p_username text)
returns table(likes bigint, liked boolean)
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_profile_id uuid;
  v_user_id uuid := auth.uid();
begin
  select id into v_profile_id from public.profiles where lower(username)=lower(trim(p_username));
  if v_profile_id is null then raise exception 'Perfil no encontrado'; end if;
  return query
    select count(*)::bigint,
      (v_user_id is not null and exists(
        select 1 from public.haloia_profile_likes l
        where l.profile_id=v_profile_id and l.user_id=v_user_id
      ))
    from public.haloia_profile_likes where profile_id=v_profile_id;
end;
$$;

create or replace function public.haloia_toggle_profile_like(p_username text, p_like boolean)
returns table(likes bigint, liked boolean)
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_profile_id uuid;
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'Debes iniciar sesión para dar Me gusta'; end if;
  select id into v_profile_id from public.profiles where lower(username)=lower(trim(p_username));
  if v_profile_id is null then raise exception 'Perfil no encontrado'; end if;
  if p_like then
    insert into public.haloia_profile_likes(profile_id,user_id)
    values(v_profile_id,v_user_id) on conflict(profile_id,user_id) do nothing;
  else
    delete from public.haloia_profile_likes
    where profile_id=v_profile_id and user_id=v_user_id;
  end if;
  return query
    select count(*)::bigint, exists(
      select 1 from public.haloia_profile_likes l
      where l.profile_id=v_profile_id and l.user_id=v_user_id
    )
    from public.haloia_profile_likes where profile_id=v_profile_id;
end;
$$;

revoke all on function public.haloia_record_profile_view(text,text) from public;
revoke all on function public.haloia_profile_like_status(text) from public;
revoke all on function public.haloia_toggle_profile_like(text,boolean) from public;
grant execute on function public.haloia_record_profile_view(text,text) to anon, authenticated;
grant execute on function public.haloia_profile_like_status(text) to anon, authenticated;
grant execute on function public.haloia_toggle_profile_like(text,boolean) to authenticated;

create or replace function public.haloia_global_engagement_stats()
returns table(total_likes bigint, total_views bigint)
language sql
security definer
set search_path = public
as $$
  select
    (select count(*)::bigint from public.haloia_profile_likes),
    (select count(*)::bigint from public.haloia_profile_views);
$$;
revoke all on function public.haloia_global_engagement_stats() from public;
grant execute on function public.haloia_global_engagement_stats() to anon, authenticated;

-- Actualiza la caché de funciones RPC de PostgREST/Supabase.
notify pgrst, 'reload schema';
