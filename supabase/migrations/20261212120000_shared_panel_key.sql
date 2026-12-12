-- Shared-key access for ShadClass AI panel.
-- The raw shared key is never stored in Postgres; only its SHA-256 digest is persisted.
create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;

create table if not exists private.panel_access_config (
  singleton boolean primary key default true check (singleton),
  access_key_hash text not null,
  updated_at timestamptz not null default now()
);

insert into private.panel_access_config(singleton, access_key_hash, updated_at)
values (true, '1eb30fbac9105199812dce95be489a6ffcb34af97dd18c28e5dd29724aae2dcc', now())
on conflict (singleton) do update
set access_key_hash = excluded.access_key_hash,
    updated_at = excluded.updated_at;

revoke all on schema private from public;
grant usage on schema private to anon, authenticated;
revoke all on table private.panel_access_config from public, anon, authenticated;

create or replace function private.panel_admin_action(
  p_access_key text,
  p_action text,
  p_data jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  stored_hash text;
  result jsonb;
  owner_one constant uuid := '4a199a37-2599-4f3f-b42d-cb9241aff04b';
  owner_two constant uuid := '4865e5d4-1056-490b-9643-1ef0e875d7fd';
  requested_group text;
  requested_status text;
begin
  select c.access_key_hash into stored_hash
  from private.panel_access_config as c
  where c.singleton = true;

  if stored_hash is null
     or p_access_key is null
     or encode(extensions.digest(convert_to(p_access_key, 'UTF8'), 'sha256'), 'hex') <> stored_hash then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  case p_action
    when 'get_preferences' then
      select to_jsonb(p) into result
      from public.attendance_preferences as p
      where p.user_id = owner_one;
      return coalesce(result, '{}'::jsonb);

    when 'save_preferences' then
      requested_group := nullif(p_data->>'group_id', '');
      requested_status := coalesce(nullif(p_data->>'shad_connection_status', ''), 'disconnected');
      if requested_group is not null and requested_group !~ '^g0[A-Za-z0-9]{30}$' then
        raise exception 'invalid group' using errcode = '22023';
      end if;
      insert into public.attendance_preferences
        (user_id, group_id, auto_vote_enabled, shad_connection_status, created_at, updated_at)
      values
        (owner_one, requested_group, false, requested_status, now(), now())
      on conflict (user_id) do update set
        group_id = excluded.group_id,
        auto_vote_enabled = false,
        shad_connection_status = excluded.shad_connection_status,
        updated_at = now();
      return jsonb_build_object('ok', true);

    when 'get_events' then
      select coalesce(jsonb_agg(to_jsonb(event_row) order by event_row.detected_at desc), '[]'::jsonb)
      into result
      from (
        select e.question, e.status, e.detected_at
        from public.attendance_events as e
        where e.user_id in (owner_one, owner_two)
        order by e.detected_at desc
        limit 15
      ) as event_row;
      return coalesce(result, '[]'::jsonb);

    when 'insert_event' then
      if coalesce(p_data->>'external_poll_id', '') = ''
         or length(p_data->>'external_poll_id') > 300
         or coalesce(p_data->>'group_id', '') !~ '^g0[A-Za-z0-9]{30}$'
         or coalesce(p_data->>'question', '') = ''
         or jsonb_typeof(coalesce(p_data->'options', '[]'::jsonb)) <> 'array' then
        raise exception 'invalid event' using errcode = '22023';
      end if;
      insert into public.attendance_events
        (external_poll_id, group_id, question, options, detected_at, status, confirmed_at, user_id)
      values
        (p_data->>'external_poll_id', p_data->>'group_id', left(p_data->>'question', 1000),
         coalesce(p_data->'options', '[]'::jsonb), now(), 'confirmed',
         coalesce(nullif(p_data->>'confirmed_at', '')::timestamptz, now()), owner_one)
      returning to_jsonb(public.attendance_events.*) into result;
      return coalesce(result, '{}'::jsonb);

    when 'get_snapshot' then
      select jsonb_build_object(
        'group_title', s.group_title,
        'group_id', s.group_id,
        'polls', s.polls,
        'updated_at', s.updated_at
      ) into result
      from public.public_panel_snapshot as s
      where s.id = 1;
      return coalesce(result, '{}'::jsonb);

    when 'update_snapshot' then
      if p_data ? 'polls' and jsonb_typeof(p_data->'polls') <> 'array' then
        raise exception 'polls must be an array' using errcode = '22023';
      end if;
      update public.public_panel_snapshot as s
      set group_id = case when p_data ? 'group_id' then nullif(p_data->>'group_id', '') else s.group_id end,
          group_title = case when p_data ? 'group_title' then nullif(p_data->>'group_title', '') else s.group_title end,
          polls = case when p_data ? 'polls' then coalesce(p_data->'polls', '[]'::jsonb) else s.polls end,
          updated_at = now()
      where s.id = 1
      returning jsonb_build_object(
        'group_title', s.group_title,
        'group_id', s.group_id,
        'polls', s.polls,
        'updated_at', s.updated_at
      ) into result;
      return coalesce(result, '{}'::jsonb);

    else
      raise exception 'unsupported action' using errcode = '22023';
  end case;
end;
$function$;

revoke all on function private.panel_admin_action(text, text, jsonb) from public;
grant execute on function private.panel_admin_action(text, text, jsonb) to anon, authenticated;

create or replace function public.panel_admin_action(
  p_access_key text,
  p_action text,
  p_data jsonb default '{}'::jsonb
)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select private.panel_admin_action(p_access_key, p_action, p_data);
$function$;

revoke all on function public.panel_admin_action(text, text, jsonb) from public;
grant execute on function public.panel_admin_action(text, text, jsonb) to anon, authenticated;
