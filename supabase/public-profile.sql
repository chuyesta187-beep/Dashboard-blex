-- Haloia: datos públicos del perfil (música, apariencia y distintivos equipados)
-- Ejecuta este archivo en Supabase > SQL Editor > New query.
alter table public.profiles
  add column if not exists public_data jsonb not null default '{}'::jsonb;

grant select on table public.profiles to anon, authenticated;
grant update (public_data, display_name, avatar_url) on table public.profiles to authenticated;
