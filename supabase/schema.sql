-- Haloia: perfiles y almacenamiento de avatares
-- Ejecuta todo este archivo en Supabase > SQL Editor > New query.
create table if not exists public.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 username text unique,
 display_name text,
 avatar_url text,
 public_data jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint profiles_username_length check (username is null or char_length(username) between 3 and 24)
);
alter table public.profiles enable row level security;
create policy "Profiles are publicly readable" on public.profiles for select to anon, authenticated using (true);
create policy "Users can insert their own profile" on public.profiles for insert to authenticated with check (auth.uid() = id);
create policy "Users can update their own profile" on public.profiles for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 insert into public.profiles (id, username, display_name) values (new.id, null, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1))) on conflict (id) do nothing;
 return new;
end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_user();
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('haloia-avatars', 'haloia-avatars', true, 5242880, array['image/png','image/jpeg','image/webp']) on conflict (id) do nothing;
create policy "Avatar images are public" on storage.objects for select to anon, authenticated using (bucket_id = 'haloia-avatars');
create policy "Users upload their own avatar" on storage.objects for insert to authenticated with check (bucket_id = 'haloia-avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "Users update their own avatar" on storage.objects for update to authenticated using (bucket_id = 'haloia-avatars' and (storage.foldername(name))[1] = auth.uid()::text) with check (bucket_id = 'haloia-avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "Users delete their own avatar" on storage.objects for delete to authenticated using (bucket_id = 'haloia-avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- Permisos SQL: las políticas RLS no sustituyen los GRANT.
grant usage on schema public to anon, authenticated;
grant select on table public.profiles to anon, authenticated;
grant insert, update on table public.profiles to authenticated;
