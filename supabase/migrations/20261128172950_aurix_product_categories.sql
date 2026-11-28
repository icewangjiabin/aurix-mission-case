begin;

-- Keep every V1.2 value valid, including existing Preview records.
set local lock_timeout = '5s';
alter table public.inquiries
  drop constraint if exists inquiries_project_type_check,
  add constraint inquiries_project_type_check check (project_type in (
    'pelican', 'cnc-foam', 'uav', 'gcs', 'battery', 'instruments', 'maintenance', 'multi', 'rack', 'other'
  ));

commit;
