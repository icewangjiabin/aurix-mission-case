begin;

create table if not exists public.inquiry_staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  role text not null check (role in ('staff','admin')),
  active boolean not null default true
);
create table if not exists public.inquiry_sequences (
  period text primary key,
  serial integer not null check (serial between 1 and 9999)
);
create table if not exists public.inquiry_limits (
  bucket text not null,
  window_start timestamptz not null,
  hits integer not null,
  primary key (bucket, window_start)
);
create table if not exists public.inquiries (
  id uuid primary key default gen_random_uuid(),
  inquiry_no text not null unique check (inquiry_no ~ '^AX-[0-9]{6}-[0-9]{4}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  company_name text not null check (char_length(company_name) between 1 and 160),
  contact_name text not null check (char_length(contact_name) between 1 and 100),
  job_title text check (char_length(job_title) <= 100),
  email text not null check (char_length(email) between 3 and 254),
  phone text check (char_length(phone) <= 60),
  project_type text not null check (project_type in ('uav','gcs','battery','instruments','maintenance','multi','other')),
  requested_services text[] not null check (requested_services <@ array['selection','foam','prototype','volume','sourcing','reorder']),
  quantity_range text not null check (quantity_range in ('sample','small','medium','large','bulk','undecided')),
  expected_timeline text not null check (expected_timeline in ('month','quarter','half','undecided')),
  requirements text check (char_length(requirements) <= 2000),
  lead_source text not null,
  landing_page text not null,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  status text not null default 'new' check (status in ('new','contacted','qualified','quoted','prototype','waiting','won','production','delivered','lost','paused')),
  assigned_to uuid references public.inquiry_staff(user_id),
  quotation_amount numeric(12,2) check (quotation_amount >= 0),
  expected_close_date date,
  next_follow_up_at timestamptz,
  loss_reason text check (loss_reason in ('budget','timeline','cancelled','competitor','undecided','other')),
  consent_at timestamptz not null default now(),
  privacy_policy_version text not null,
  notification_status text not null default 'pending' check (notification_status in ('pending','sent','failed')),
  admin_mail text not null default 'pending' check (admin_mail in ('pending','sent','failed')),
  customer_mail text not null default 'pending' check (customer_mail in ('pending','sent','failed')),
  mail_lease uuid,
  mail_lease_until timestamptz,
  submission_key uuid not null unique,
  submission_hash text not null
);
create table if not exists public.inquiry_activities (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid not null references public.inquiries(id) on delete cascade,
  actor_id uuid references public.inquiry_staff(user_id),
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('created','updated','contact','notification')),
  details jsonb not null default '{}'
);
create index if not exists inquiries_created_idx on public.inquiries(created_at desc, id desc);
create index if not exists inquiries_follow_up_idx on public.inquiries(next_follow_up_at);
create index if not exists inquiries_submission_hash_idx on public.inquiries(submission_hash, created_at);
create index if not exists inquiry_activities_case_idx on public.inquiry_activities(inquiry_id, created_at desc);
create index if not exists inquiry_limits_expiry_idx on public.inquiry_limits(window_start);

alter table public.inquiries enable row level security;
alter table public.inquiry_staff enable row level security;
alter table public.inquiry_activities enable row level security;
alter table public.inquiry_sequences enable row level security;
alter table public.inquiry_limits enable row level security;
revoke all on public.inquiries, public.inquiry_staff, public.inquiry_activities, public.inquiry_sequences, public.inquiry_limits from public, anon, authenticated;
grant select on public.inquiries, public.inquiry_activities to authenticated;
grant select (user_id, display_name, role, active) on public.inquiry_staff to authenticated;

create or replace function public.aurix_staff_role() returns text
language sql stable security definer set search_path = '' as $$
  select role from public.inquiry_staff where user_id = auth.uid() and active
$$;
revoke all on function public.aurix_staff_role() from public, anon, authenticated;
grant execute on function public.aurix_staff_role() to authenticated;

drop policy if exists aurix_staff_read on public.inquiries;
create policy aurix_staff_read on public.inquiries for select to authenticated using ((select public.aurix_staff_role()) is not null);
drop policy if exists aurix_staff_read on public.inquiry_activities;
create policy aurix_staff_read on public.inquiry_activities for select to authenticated using ((select public.aurix_staff_role()) is not null);
drop policy if exists aurix_staff_read on public.inquiry_staff;
create policy aurix_staff_read on public.inquiry_staff for select to authenticated using ((select public.aurix_staff_role()) is not null);

create or replace function public.aurix_limit(p_bucket text, p_limit integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_window timestamptz := date_trunc('hour', now());
  v_hits integer;
begin
  delete from public.inquiry_limits where window_start < v_window - interval '24 hours';
  insert into public.inquiry_limits as b(bucket, window_start, hits)
    values (p_bucket, v_window, 1)
    on conflict (bucket, window_start) do update set hits = b.hits + 1 where b.hits < p_limit
    returning hits into v_hits;
  return v_hits is not null;
end;
$$;

create or replace function public.aurix_submit(p_key uuid, p_hash text, p_ip text, p_email text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_case public.inquiries;
  v_period text := to_char(now() at time zone 'Asia/Taipei', 'YYYYMM');
  v_serial integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_key::text, 1));
  perform pg_advisory_xact_lock(hashtextextended(p_hash, 0));
  select * into v_case from public.inquiries where submission_key = p_key;
  if found then
    if v_case.submission_hash <> p_hash then return jsonb_build_object('result','conflict'); end if;
    return jsonb_build_object('result','replay','id',v_case.id,'inquiry_no',v_case.inquiry_no,'project_type',v_case.project_type);
  end if;
  if not public.aurix_limit('ip:' || p_ip, 15) or not public.aurix_limit('email:' || p_email, 5) then
    return jsonb_build_object('result','limited');
  end if;
  if exists (select 1 from public.inquiries where submission_hash = p_hash and created_at > now() - interval '10 minutes') then
    return jsonb_build_object('result','duplicate');
  end if;
  insert into public.inquiry_sequences as s(period, serial) values (v_period, 1)
    on conflict (period) do update set serial = s.serial + 1 returning serial into v_serial;
  insert into public.inquiries (
    inquiry_no, company_name, contact_name, job_title, email, phone, project_type, requested_services,
    quantity_range, expected_timeline, requirements, lead_source, landing_page, utm_source, utm_medium,
    utm_campaign, privacy_policy_version, submission_key, submission_hash
  ) values (
    'AX-' || v_period || '-' || lpad(v_serial::text,4,'0'), p_data->>'company_name', p_data->>'contact_name',
    p_data->>'job_title', p_data->>'email', p_data->>'phone', p_data->>'project_type',
    array(select jsonb_array_elements_text(p_data->'requested_services')),
    p_data->>'quantity_range', p_data->>'expected_timeline', p_data->>'requirements',
    p_data->>'lead_source', p_data->>'landing_page', p_data->>'utm_source', p_data->>'utm_medium',
    p_data->>'utm_campaign', p_data->>'privacy_policy_version', p_key, p_hash
  ) returning * into v_case;
  insert into public.inquiry_activities(inquiry_id, kind) values (v_case.id, 'created');
  return jsonb_build_object('result','created','id',v_case.id,'inquiry_no',v_case.inquiry_no,'project_type',v_case.project_type);
end;
$$;

create or replace function public.aurix_mail_claim(p_id uuid, p_lease uuid) returns jsonb
language sql security definer set search_path = '' as $$
  update public.inquiries i set mail_lease = p_lease, mail_lease_until = now() + interval '2 minutes'
  where id = p_id and notification_status <> 'sent' and (mail_lease_until is null or mail_lease_until < now())
  returning jsonb_build_object('inquiry_no',i.inquiry_no,'company_name',i.company_name,
    'contact_name',i.contact_name,'email',i.email,'phone',i.phone,'project_type',i.project_type,
    'quantity_range',i.quantity_range,'expected_timeline',i.expected_timeline,
    'requested_services',i.requested_services,'admin_mail',i.admin_mail,'customer_mail',i.customer_mail)
$$;

create or replace function public.aurix_mail_result(p_id uuid, p_lease uuid, p_admin text, p_customer text, p_actor uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.inquiries set admin_mail = p_admin, customer_mail = p_customer,
    notification_status = case when p_admin = 'sent' and p_customer = 'sent' then 'sent' else 'failed' end,
    mail_lease = null, mail_lease_until = null
  where id = p_id and mail_lease = p_lease;
  if found then
    insert into public.inquiry_activities(inquiry_id, actor_id, kind, details)
    values (p_id, p_actor, 'notification', jsonb_build_object('admin',p_admin,'customer',p_customer));
  end if;
end;
$$;

revoke all on function public.aurix_limit(text,integer),
  public.aurix_submit(uuid,text,text,text,jsonb), public.aurix_mail_claim(uuid,uuid),
  public.aurix_mail_result(uuid,uuid,text,text,uuid) from public, anon, authenticated;
grant execute on function public.aurix_limit(text,integer),
  public.aurix_submit(uuid,text,text,text,jsonb), public.aurix_mail_claim(uuid,uuid),
  public.aurix_mail_result(uuid,uuid,text,text,uuid) to service_role;

create or replace function public.aurix_edit(p_id uuid, p_fields jsonb, p_note text, p_version timestamptz) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_old public.inquiries;
  v_status text;
  v_assignee uuid;
  v_changes jsonb;
begin
  if public.aurix_staff_role() is null then raise insufficient_privilege; end if;
  select * into strict v_old from public.inquiries where id = p_id for update;
  if p_fields is not null then
    if p_version is distinct from v_old.updated_at then return false; end if;
    v_status := p_fields->>'status';
    v_assignee := (p_fields->>'assigned_to')::uuid;
    if not coalesce(isfinite((p_fields->>'expected_close_date')::date), true) or
       not coalesce(isfinite((p_fields->>'next_follow_up_at')::timestamptz), true) then
      raise check_violation;
    end if;
    if v_assignee is distinct from v_old.assigned_to and v_assignee is not null and
       not exists (select 1 from public.inquiry_staff where user_id = v_assignee and active)
      then raise check_violation; end if;
    update public.inquiries set status = v_status, assigned_to = v_assignee,
      loss_reason = case when v_status = 'lost' then p_fields->>'loss_reason' end,
      quotation_amount = (p_fields->>'quotation_amount')::numeric,
      expected_close_date = (p_fields->>'expected_close_date')::date,
      next_follow_up_at = (p_fields->>'next_follow_up_at')::timestamptz,
      updated_at = clock_timestamp()
    where id = p_id;
    select coalesce(jsonb_object_agg(k, jsonb_build_object('from',to_jsonb(v_old)->k,'to',to_jsonb(i)->k)), '{}')
      into v_changes
      from public.inquiries i, unnest(array['status','assigned_to','loss_reason','quotation_amount',
        'expected_close_date','next_follow_up_at']) as fields(k)
      where i.id = p_id and to_jsonb(v_old)->k is distinct from to_jsonb(i)->k;
    if v_changes <> '{}' then
      insert into public.inquiry_activities(inquiry_id,actor_id,kind,details)
      values (p_id,auth.uid(),'updated',v_changes);
    end if;
  end if;
  if nullif(btrim(p_note),'') is not null then
    if char_length(p_note) > 2000 then raise check_violation; end if;
    insert into public.inquiry_activities(inquiry_id,actor_id,kind,details)
    values (p_id,auth.uid(),'contact',jsonb_build_object('note',p_note));
  end if;
  return true;
end;
$$;
revoke all on function public.aurix_edit(uuid,jsonb,text,timestamptz) from public, anon, authenticated;
grant execute on function public.aurix_edit(uuid,jsonb,text,timestamptz) to authenticated;

create or replace function public.aurix_summary() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'this_month',count(*) filter (where created_at >= (date_trunc('month',now() at time zone 'Asia/Taipei') at time zone 'Asia/Taipei')),
    'new',count(*) filter (where status = 'new'),
    'follow_up',count(*) filter (where next_follow_up_at <= now() and status not in ('won','production','delivered','lost','paused')),
    'quoted',count(*) filter (where status in ('quoted','prototype','waiting')),
    'won',count(*) filter (where status in ('won','production','delivered')),
    'quoted_amount',coalesce(sum(quotation_amount) filter (where status in ('quoted','prototype','waiting')),0),
    'won_amount',coalesce(sum(quotation_amount) filter (where status in ('won','production','delivered')),0)
  ) from public.inquiries
$$;
revoke all on function public.aurix_summary() from public, anon, authenticated;
grant execute on function public.aurix_summary() to authenticated;

create or replace function public.aurix_list(p_search text, p_from date, p_to date, p_status text,
  p_type text, p_assignee uuid, p_follow date, p_offset integer, p_limit integer)
returns setof jsonb language sql stable security invoker set search_path = '' as $$
  select to_jsonb(i) - array['submission_key','submission_hash','mail_lease','mail_lease_until']
  from public.inquiries i
  where (p_search is null or position(lower(p_search) in lower(concat_ws(' ',i.inquiry_no,i.company_name,i.contact_name,i.email))) > 0)
    and (p_from is null or i.created_at >= (p_from::timestamp at time zone 'Asia/Taipei'))
    and (p_to is null or i.created_at < ((p_to + 1)::timestamp at time zone 'Asia/Taipei'))
    and (p_status is null or i.status = p_status)
    and (p_type is null or i.project_type = p_type)
    and (p_assignee is null or i.assigned_to = p_assignee)
    and (p_follow is null or (i.next_follow_up_at at time zone 'Asia/Taipei')::date = p_follow)
  order by i.created_at desc, i.id desc
  offset greatest(0, p_offset) limit least(501, greatest(1, p_limit))
$$;
revoke all on function public.aurix_list(text,date,date,text,text,uuid,date,integer,integer) from public, anon, authenticated;
grant execute on function public.aurix_list(text,date,date,text,text,uuid,date,integer,integer) to authenticated;
commit;
