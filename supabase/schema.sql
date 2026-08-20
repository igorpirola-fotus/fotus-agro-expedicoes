-- profiles: 1:1 com auth.users
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  email text not null,
  role text not null default 'executivo' check (role in ('executivo','gerente')),
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.expeditions (
  id text primary key,
  title text,
  region text,
  start_date text,
  end_date text,
  user_id uuid,
  user_name text,
  status text not null default 'aguardando_aprovacao',
  costs jsonb,
  routes jsonb,
  totals jsonb,
  total_companies integer,
  rejection_reason text,
  post_report jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz
);

create table if not exists public.companies (
  id text primary key,
  name text,
  city text,
  state text,
  segment text,
  created_by_user_name text,
  last_visit_date text,
  last_visit_outcome text,
  last_visit_next_steps text,
  last_visit_user_name text,
  created_at timestamptz default now()
);

create table if not exists public.visits (
  id text primary key,
  expedition_id text references public.expeditions(id) on delete cascade,
  company_id text,
  company_name text,
  city text,
  status text not null default 'planejada',
  notes_pre text,
  notes_pos text,
  objective_met boolean,
  date text,
  attachments jsonb,
  created_at timestamptz default now()
);

create table if not exists public.actions (
  id text primary key,
  title text,
  description text,
  priority text default 'media',
  due_date text,
  company_id text,
  company_name text,
  status text not null default 'aberta',
  responsible_id uuid,
  expedition_id text references public.expeditions(id) on delete cascade,
  created_at timestamptz default now()
);

create index if not exists idx_expeditions_user on public.expeditions(user_id);
create index if not exists idx_visits_expedition on public.visits(expedition_id);
create index if not exists idx_actions_expedition on public.actions(expedition_id);
create index if not exists idx_actions_responsible on public.actions(responsible_id);
