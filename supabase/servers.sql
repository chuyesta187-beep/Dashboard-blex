create table if not exists public.servers (
  guild_id text primary key,
  guild_name text not null,
  icon_hash text,
  category text not null,
  short_description text not null,
  description text not null,
  invite_url text,
  owner_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'published' check (status in ('published')),
  created_at timestamptz not null default now()
);

alter table public.servers enable row level security;

drop policy if exists "Public can read published servers" on public.servers;
create policy "Public can read published servers"
on public.servers for select
using (status = 'published');

drop policy if exists "Users can publish their own servers" on public.servers;
create policy "Users can publish their own servers"
on public.servers for insert
to authenticated
with check (auth.uid() = owner_id);

drop policy if exists "Owners can update their own servers" on public.servers;
create policy "Owners can update their own servers"
on public.servers for update
to authenticated
using (auth.uid() = owner_id)
with check (auth.uid() = owner_id);

grant select on public.servers to anon, authenticated;
grant insert, update on public.servers to authenticated;

-- Actualiza el esquema que utiliza la API REST de Supabase.
notify pgrst, 'reload schema';
