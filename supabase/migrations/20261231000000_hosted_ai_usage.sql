create table public.hosted_ai_usage (
  usage_date date not null,
  client_hash text not null,
  request_count integer not null default 0 check (request_count >= 0),
  input_tokens bigint not null default 0 check (input_tokens >= 0),
  output_tokens bigint not null default 0 check (output_tokens >= 0),
  primary key (usage_date, client_hash),
  check (client_hash = 'global' or client_hash ~ '^[a-f0-9]{64}$')
);

alter table public.hosted_ai_usage enable row level security;
revoke all on table public.hosted_ai_usage from anon, authenticated;
grant all on table public.hosted_ai_usage to service_role;

create function public.reserve_hosted_ai_request(
  p_client_hash text,
  p_client_daily_limit integer,
  p_global_daily_limit integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_day date := (now() at time zone 'utc')::date;
  global_requests integer;
  client_requests integer;
begin
  if p_client_hash is null or p_client_hash !~ '^[a-f0-9]{64}$'
    or p_client_daily_limit < 1 or p_global_daily_limit < 1 then
    raise exception 'invalid hosted AI quota arguments';
  end if;

  delete from public.hosted_ai_usage
  where usage_date < current_day - 30;

  insert into public.hosted_ai_usage (usage_date, client_hash)
  values (current_day, 'global')
  on conflict (usage_date, client_hash) do nothing;
  select request_count into global_requests
  from public.hosted_ai_usage
  where usage_date = current_day and client_hash = 'global'
  for update;
  if global_requests >= p_global_daily_limit then
    return false;
  end if;

  insert into public.hosted_ai_usage (usage_date, client_hash)
  values (current_day, p_client_hash)
  on conflict (usage_date, client_hash) do nothing;
  select request_count into client_requests
  from public.hosted_ai_usage
  where usage_date = current_day and client_hash = p_client_hash
  for update;
  if client_requests >= p_client_daily_limit then
    return false;
  end if;

  update public.hosted_ai_usage
  set request_count = request_count + 1
  where usage_date = current_day and client_hash in ('global', p_client_hash);
  return true;
end;
$$;

create function public.record_hosted_ai_usage(
  p_client_hash text,
  p_input_tokens integer,
  p_output_tokens integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_day date := (now() at time zone 'utc')::date;
begin
  if p_client_hash is null or p_client_hash !~ '^[a-f0-9]{64}$'
    or p_input_tokens < 0 or p_output_tokens < 0 then
    raise exception 'invalid hosted AI usage arguments';
  end if;

  update public.hosted_ai_usage
  set input_tokens = input_tokens + p_input_tokens,
      output_tokens = output_tokens + p_output_tokens
  where usage_date = current_day and client_hash = 'global';
  update public.hosted_ai_usage
  set input_tokens = input_tokens + p_input_tokens,
      output_tokens = output_tokens + p_output_tokens
  where usage_date = current_day and client_hash = p_client_hash;
end;
$$;

revoke all on function public.reserve_hosted_ai_request(text, integer, integer)
  from public, anon, authenticated;
revoke all on function public.record_hosted_ai_usage(text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.reserve_hosted_ai_request(text, integer, integer)
  to service_role;
grant execute on function public.record_hosted_ai_usage(text, integer, integer)
  to service_role;
