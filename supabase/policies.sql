-- Helper: o usuário atual é gerente?
create or replace function public.is_gerente()
returns boolean language sql security definer stable as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and role = 'gerente'
  );
$$;

-- PROFILES
alter table public.profiles enable row level security;
create policy "profiles_select" on public.profiles
  for select using (id = auth.uid() or public.is_gerente());
-- Sem policy de insert/update/delete: mudanças de perfil/role só via service_role (bypassa RLS).

-- EXPEDITIONS
alter table public.expeditions enable row level security;
create policy "exp_select" on public.expeditions
  for select using (user_id = auth.uid() or public.is_gerente());
create policy "exp_insert" on public.expeditions
  for insert with check (user_id = auth.uid());
create policy "exp_update" on public.expeditions
  for update using (user_id = auth.uid() or public.is_gerente());

-- COMPANIES (todo autenticado lê/escreve)
alter table public.companies enable row level security;
create policy "companies_select" on public.companies
  for select using (auth.uid() is not null);
create policy "companies_insert" on public.companies
  for insert with check (auth.uid() is not null);
create policy "companies_update" on public.companies
  for update using (auth.uid() is not null);

-- VISITS (dono da expedição ou gerente)
alter table public.visits enable row level security;
create policy "visits_select" on public.visits
  for select using (
    public.is_gerente()
    or expedition_id in (select id from public.expeditions where user_id = auth.uid())
  );
create policy "visits_insert" on public.visits
  for insert with check (
    public.is_gerente()
    or expedition_id in (select id from public.expeditions where user_id = auth.uid())
  );
create policy "visits_update" on public.visits
  for update using (
    public.is_gerente()
    or expedition_id in (select id from public.expeditions where user_id = auth.uid())
  );

-- ACTIONS (responsável, dono da expedição, ou gerente)
alter table public.actions enable row level security;
create policy "actions_select" on public.actions
  for select using (
    public.is_gerente()
    or responsible_id = auth.uid()
    or expedition_id in (select id from public.expeditions where user_id = auth.uid())
  );
create policy "actions_insert" on public.actions
  for insert with check (auth.uid() is not null);
create policy "actions_update" on public.actions
  for update using (
    public.is_gerente()
    or responsible_id = auth.uid()
    or expedition_id in (select id from public.expeditions where user_id = auth.uid())
  );

-- REALTIME
alter publication supabase_realtime add table public.expeditions;
alter publication supabase_realtime add table public.visits;
alter publication supabase_realtime add table public.companies;
alter publication supabase_realtime add table public.actions;

-- STORAGE (rodar DEPOIS de criar o bucket 'anexos' como Private no painel Storage)
create policy "anexos_read" on storage.objects
  for select using (bucket_id = 'anexos' and auth.uid() is not null);
create policy "anexos_insert" on storage.objects
  for insert with check (bucket_id = 'anexos' and auth.uid() is not null);
create policy "anexos_delete" on storage.objects
  for delete using (bucket_id = 'anexos' and auth.uid() is not null);
