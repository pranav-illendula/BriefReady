create type public.brief_finding_status as enum (
  'confirmed',
  'unclear',
  'missing'
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  display_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.briefs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null default 'Untitled brief',
  source_text text not null check (length(source_text) between 1 and 100000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  check (length(title) between 1 and 120)
);

create table public.brief_findings (
  id uuid primary key default gen_random_uuid(),
  brief_id uuid not null,
  user_id uuid not null,
  category text not null,
  content text not null,
  status public.brief_finding_status not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, brief_id, user_id),
  foreign key (brief_id, user_id)
    references public.briefs (id, user_id) on delete cascade
);

create table public.brief_citations (
  id uuid primary key default gen_random_uuid(),
  finding_id uuid not null,
  brief_id uuid not null,
  user_id uuid not null,
  source_quote text not null,
  source_start integer not null check (source_start >= 0),
  source_end integer not null,
  created_at timestamptz not null default now(),
  check (source_end > source_start),
  foreign key (finding_id, brief_id, user_id)
    references public.brief_findings (id, brief_id, user_id) on delete cascade
);

create table public.brief_questions (
  id uuid primary key default gen_random_uuid(),
  brief_id uuid not null,
  user_id uuid not null,
  question text not null,
  priority smallint not null check (priority between 1 and 3),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  foreign key (brief_id, user_id)
    references public.briefs (id, user_id) on delete cascade
);

create index briefs_user_updated_idx
  on public.briefs (user_id, updated_at desc);
create index brief_findings_brief_idx
  on public.brief_findings (brief_id, user_id);
create index brief_citations_finding_idx
  on public.brief_citations (finding_id, user_id);
create index brief_questions_brief_idx
  on public.brief_questions (brief_id, user_id, sort_order);

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger briefs_set_updated_at
  before update on public.briefs
  for each row execute function public.set_updated_at();

create trigger brief_findings_set_updated_at
  before update on public.brief_findings
  for each row execute function public.set_updated_at();

create function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, display_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do update
    set email = excluded.email,
        display_name = excluded.display_name,
        avatar_url = excluded.avatar_url,
        updated_at = now();
  return new;
end;
$$;

revoke all on function public.set_updated_at() from public, anon, authenticated;
revoke all on function public.handle_new_auth_user() from public, anon, authenticated;

create trigger on_auth_user_created_or_updated
  after insert or update of email, raw_user_meta_data on auth.users
  for each row execute function public.handle_new_auth_user();

alter table public.profiles enable row level security;
alter table public.briefs enable row level security;
alter table public.brief_findings enable row level security;
alter table public.brief_citations enable row level security;
alter table public.brief_questions enable row level security;

revoke all on table
  public.profiles,
  public.briefs,
  public.brief_findings,
  public.brief_citations,
  public.brief_questions
from anon, authenticated;

grant select on table public.profiles to authenticated;
grant select, insert, update, delete on table public.briefs to authenticated;
grant select, insert, update, delete on table public.brief_findings to authenticated;
grant select, insert, update, delete on table public.brief_citations to authenticated;
grant select, insert, update, delete on table public.brief_questions to authenticated;

create policy "Users can read their profile"
  on public.profiles for select to authenticated
  using ((select auth.uid()) = id);

create policy "Users can read their briefs"
  on public.briefs for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Users can create their briefs"
  on public.briefs for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Users can update their briefs"
  on public.briefs for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Users can delete their briefs"
  on public.briefs for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can read their findings"
  on public.brief_findings for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Users can create their findings"
  on public.brief_findings for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Users can update their findings"
  on public.brief_findings for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Users can delete their findings"
  on public.brief_findings for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can read their citations"
  on public.brief_citations for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Users can create their citations"
  on public.brief_citations for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Users can update their citations"
  on public.brief_citations for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Users can delete their citations"
  on public.brief_citations for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can read their questions"
  on public.brief_questions for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Users can create their questions"
  on public.brief_questions for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Users can update their questions"
  on public.brief_questions for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Users can delete their questions"
  on public.brief_questions for delete to authenticated
  using ((select auth.uid()) = user_id);
