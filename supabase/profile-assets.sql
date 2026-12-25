-- Bucket para avatares y banners de los perfiles Bottz.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-assets', 'profile-assets', true, 5242880, array['image/png','image/jpeg','image/webp','image/gif'])
on conflict (id) do update set public = true, file_size_limit = 5242880, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Bottz profile images are publicly readable" on storage.objects;
create policy "Bottz profile images are publicly readable"
on storage.objects for select using (bucket_id = 'profile-assets');

drop policy if exists "Users upload their own Bottz profile images" on storage.objects;
create policy "Users upload their own Bottz profile images"
on storage.objects for insert to authenticated
with check (bucket_id = 'profile-assets' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Users update their own Bottz profile images" on storage.objects;
create policy "Users update their own Bottz profile images"
on storage.objects for update to authenticated
using (bucket_id = 'profile-assets' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'profile-assets' and (storage.foldername(name))[1] = auth.uid()::text);
