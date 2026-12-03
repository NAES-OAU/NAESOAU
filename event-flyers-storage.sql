-- Run once in Supabase SQL Editor to enable public event flyer images.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-flyers', 'event-flyers', true, 1048576, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 1048576,
  allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists "NAES event flyers public read" on storage.objects;
create policy "NAES event flyers public read" on storage.objects
for select to anon, authenticated using (bucket_id = 'event-flyers');

drop policy if exists "NAES event flyers admin upload" on storage.objects;
create policy "NAES event flyers admin upload" on storage.objects
for insert to authenticated with check (bucket_id = 'event-flyers' and public.naes_event_admin_allowed());

drop policy if exists "NAES event flyers admin update" on storage.objects;
create policy "NAES event flyers admin update" on storage.objects
for update to authenticated using (bucket_id = 'event-flyers' and public.naes_event_admin_allowed())
with check (bucket_id = 'event-flyers' and public.naes_event_admin_allowed());

drop policy if exists "NAES event flyers admin delete" on storage.objects;
create policy "NAES event flyers admin delete" on storage.objects
for delete to authenticated using (bucket_id = 'event-flyers' and public.naes_event_admin_allowed());
