begin;

create table public.tool_usage_events (
  tool_id text not null check (tool_id ~ '^[a-z][a-z0-9_-]{0,79}$'),
  path_kind text not null check (path_kind in ('web-api', 'mcp', 'browser')),
  result text not null check (result in ('ok', 'error', 'limited')),
  error_code text,
  duration_ms integer not null check (duration_ms >= 0),
  created_at timestamptz not null default now(),
  check (
    (result = 'ok' and error_code is null) or
    (result = 'limited' and error_code is not null and error_code = 'rate_limited') or
    (result = 'error' and error_code is not null and error_code in
      ('invalid_request', 'upstream_failed', 'internal_error', 'not_configured', 'blocked', 'parse_failed', 'cancelled'))
  )
);

create index tool_usage_events_created_at_idx on public.tool_usage_events (created_at);
alter table public.tool_usage_events enable row level security;
revoke all on public.tool_usage_events from public, anon, authenticated, service_role;
grant select, insert, delete on public.tool_usage_events to service_role;

create view public.tool_usage_daily with (security_invoker = true) as
select (created_at at time zone 'Asia/Seoul')::date as usage_day,
       tool_id,
       count(*) as calls,
       count(*) filter (where result = 'error') as errors,
       count(*) filter (where result = 'limited') as limited,
       round(100.0 * count(*) filter (where result = 'error') / count(*), 2) as error_pct,
       percentile_disc(0.95) within group (order by duration_ms) as p95_ms
from public.tool_usage_events
group by 1, 2;

revoke all on public.tool_usage_daily from public, anon, authenticated, service_role;
grant select on public.tool_usage_daily to service_role;

-- Compute the period percentile over individual calls, including the current KST day.
create function public.tool_usage_summary(days integer)
returns table (tool_id text, calls bigint, errors bigint, limited bigint, error_pct numeric, p95_ms integer)
language sql stable security invoker set search_path = ''
as $$
  select e.tool_id, count(*), count(*) filter (where result = 'error'),
         count(*) filter (where result = 'limited'),
         round(100.0 * count(*) filter (where result = 'error') / count(*), 2),
         percentile_disc(0.95) within group (order by duration_ms)
  from public.tool_usage_events e
  where days between 1 and 180
    and e.created_at >= (((now() at time zone 'Asia/Seoul')::date - (days - 1))::timestamp at time zone 'Asia/Seoul')
    and e.created_at <= now()
  group by e.tool_id
$$;

revoke all on function public.tool_usage_summary(integer) from public, anon, authenticated, service_role;
grant execute on function public.tool_usage_summary(integer) to service_role;

-- A scalar JSON result keeps every day/tool in a single statement snapshot,
-- including periods with more groups than the PostgREST row limit.
create function public.tool_usage_daily_report(days integer)
returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(d) order by d.usage_day desc, d.tool_id), '[]'::jsonb)
  from public.tool_usage_daily d
  where days between 1 and 180
    and d.usage_day between (now() at time zone 'Asia/Seoul')::date - (days - 1)
                        and (now() at time zone 'Asia/Seoul')::date
$$;

revoke all on function public.tool_usage_daily_report(integer) from public, anon, authenticated, service_role;
grant execute on function public.tool_usage_daily_report(integer) to service_role;

commit;
