-- A photo of what a goal is for. It lies in the person's own folder of the private "receipts" bucket,
-- so the rules that guard their receipts guard it too, and it goes when their account does.
alter table public.goals
  add column picture_path text,
  add constraint own_picture check (picture_path is null or picture_path like user_id::text || '/%');
