# Migração Firebase → Supabase — Plano de Implementação (Fase 1)

> **Para workers agênticos:** SUB-SKILL OBRIGATÓRIA: use superpowers:subagent-driven-development (recomendado) ou superpowers:executing-plans para implementar tarefa a tarefa. Os passos usam checkbox (`- [ ]`) para rastreio.

**Goal:** Tirar o app Fotus Agro Expedições do Firebase/Google e colocá-lo no Supabase (Auth + Postgres + Storage + Realtime + RLS), preservando todos os dados e corrigindo os bugs críticos que caem no código reescrito.

**Architecture:** Introduzimos `src/lib/supabase.js` (client) e `src/lib/db.js` (camada de acesso a dados que devolve/aceita objetos no MESMO formato camelCase que os componentes já usam — o banco é snake_case + jsonb, o mapeamento acontece só no db.js). A autorização vira Row Level Security no Postgres. Operações de admin de usuário viram função serverless Vercel com service_role. Um script Node único migra os dados do Firestore.

**Tech Stack:** React 18 + Vite, `@supabase/supabase-js` v2, Postgres + RLS, Supabase Storage/Realtime, Vercel serverless, Vitest, `firebase-admin` (só no script de export).

**Referência de campos/enums/call-sites:** ver o inventário no spec `docs/superpowers/specs/2026-08-19-migracao-supabase-design.md`.

---

## Estrutura de arquivos

**Criar:**
- `src/lib/supabase.js` — client Supabase (browser).
- `src/lib/db.js` — camada de acesso: mappers row↔app + funções de leitura/escrita/subscriptions.
- `src/lib/db.mappers.test.js` — testes unitários dos mappers.
- `supabase/schema.sql` — tabelas.
- `supabase/policies.sql` — RLS + helper + realtime + storage.
- `api/admin-users.js` — serverless de gestão de usuários (service_role).
- `scripts/migrate/export-firestore.mjs` — export one-time do Firestore → JSON.
- `scripts/migrate/import-supabase.mjs` — cria usuários + importa dados no Supabase.
- `scripts/migrate/transform.mjs` — funções puras de transformação (com testes).
- `scripts/migrate/transform.test.js` — testes das transformações.
- `.env.local` — segredos locais (NÃO commitado).

**Modificar:**
- `src/App.jsx` — auth + 4 subscriptions via db.js.
- `src/components/LoginScreen.jsx` — signIn Supabase.
- `src/lib/notifications.js` — e-mails de gerentes/usuário via db.js (corrige bug do `uid`).
- `src/components/ExpeditionList.jsx`, `ExpeditionDetail.jsx`, `CompanyList.jsx`, `ActionPlanGlobal.jsx` — write sites via db.js.
- `src/components/modals/CreateExpeditionModal.jsx`, `PostExpeditionModal.jsx`, `ActionFormModal.jsx`, `VisitDetailModal.jsx` — write sites via db.js.
- `src/components/ui/FileUpload.jsx` — Supabase Storage.
- `src/components/Equipe.jsx` — gestão de usuários via `api/admin-users`.
- `.gitignore` — cobrir `.env`.
- `package.json` — deps.

**Aposentar (remover no cutover, Task 20):**
- `src/lib/firebase.js`.

---

## Convenção de mapeamento (referência para todas as tarefas)

Colunas Postgres em snake_case; o db.js converte para o formato que o app usa. Tabela de correspondência:

| App (camelCase, hoje) | Postgres (snake_case) | Tipo Postgres |
|---|---|---|
| `expeditions`: `userId` | `user_id` | uuid |
| `userName` | `user_name` | text |
| `startDate` / `endDate` | `start_date` / `end_date` | text (`YYYY-MM-DD`) |
| `costs` / `routes` / `totals` / `postReport` | idem | jsonb |
| `totalCompanies` | `total_companies` | integer |
| `rejectionReason` | `rejection_reason` | text |
| `createdAt` / `updatedAt` | `created_at` / `updated_at` | timestamptz |
| `visits`: `expeditionId` / `companyId` / `companyName` | `expedition_id` / `company_id` / `company_name` | text |
| `notesPre` / `notesPos` / `objectiveMet` | `notes_pre` / `notes_pos` / `objective_met` | text/text/boolean |
| `attachments` | `attachments` | jsonb |
| `actions`: `dueDate` / `companyId` / `companyName` / `responsibleId` / `expeditionId` | `due_date` / `company_id` / `company_name` / `responsible_id` / `expedition_id` | text/text/text/uuid/text |
| `companies`: `createdByUserName` / `lastVisitDate` / `lastVisitOutcome` / `lastVisitNextSteps` / `lastVisitUserName` | `created_by_user_name` / `last_visit_date` / `last_visit_outcome` / `last_visit_next_steps` / `last_visit_user_name` | text |
| `users`→`profiles`: `name`/`email`/`role` | idem | text |

Campos `date`/`YYYY-MM-DD` ficam como `text` de propósito (a UI trata como string; evita timezone). `costs/routes/totals/postReport/attachments` são jsonb (round-trip natural para objeto JS).

---

## GRUPO A — Setup Supabase e schema

### Task 1: Dependências, env e client Supabase

**Files:**
- Modify: `package.json`
- Create: `.env.local`, `src/lib/supabase.js`
- Modify: `.gitignore`

- [ ] **Step 1: Instalar dependências**

Run:
```bash
npm install @supabase/supabase-js
npm install -D firebase-admin dotenv
```
Expected: adiciona `@supabase/supabase-js` a dependencies e `firebase-admin`+`dotenv` a devDependencies.

- [ ] **Step 2: Cobrir `.env` no .gitignore**

Em `.gitignore`, na seção "Ambiente local", trocar o bloco:
```
# Ambiente local (contém segredos)
.env.local
.env.*.local
```
por:
```
# Ambiente local (contém segredos)
.env
.env.local
.env.*.local
```

- [ ] **Step 3: Criar `.env.local` (preencher com valores reais do painel Supabase)**

```
VITE_SUPABASE_URL=https://hsnwffhqqmtnxrwddbzr.supabase.co
VITE_SUPABASE_ANON_KEY=<anon key do painel: Project Settings > API>
# usado só pelos scripts de migração e testado localmente — NUNCA no client:
SUPABASE_SERVICE_ROLE_KEY=<service_role key do painel: Project Settings > API>
```
Nota: a `anon key` NÃO é secreta (vai no bundle). A `service_role` é secreta — só em `.env.local` (ignorado) e nas env vars da Vercel.

- [ ] **Step 4: Criar o client `src/lib/supabase.js`**

```js
import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!url || !anonKey) {
  console.error('[supabase] VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY ausentes')
}

export const supabase = createClient(url, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true },
})

// Bucket de anexos (uploads de visitas)
export const STORAGE_BUCKET = 'anexos'
```

- [ ] **Step 5: Verificar build**

Run: `npm run build`
Expected: build passa (o client ainda não é usado por ninguém; só valida import/sintaxe).

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json .gitignore src/lib/supabase.js
git commit -m "feat(supabase): client, deps e env base"
```

---

### Task 2: Schema Postgres

**Files:**
- Create: `supabase/schema.sql`

- [ ] **Step 1: Escrever o schema**

Criar `supabase/schema.sql`:
```sql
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
```
Nota: `user_id`/`responsible_id`/`company_id` são colunas sem FK rígida de propósito — resiliência no import (um userId órfão não derruba a carga inteira).

- [ ] **Step 2: Aplicar no Supabase**

No painel Supabase → **SQL Editor** → colar o conteúdo de `supabase/schema.sql` → **Run**.
Expected: "Success. No rows returned." As 5 tabelas aparecem em **Table Editor**.

- [ ] **Step 3: Commit**

```bash
git add supabase/schema.sql
git commit -m "feat(supabase): schema das 5 tabelas"
```

---

### Task 3: RLS, helper de papel, realtime e storage

**Files:**
- Create: `supabase/policies.sql`

- [ ] **Step 1: Escrever policies + realtime + storage**

Criar `supabase/policies.sql`:
```sql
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
```

- [ ] **Step 2: Aplicar policies no SQL Editor**

Painel → SQL Editor → colar `supabase/policies.sql` → Run.
Expected: "Success". Em cada tabela, **Table Editor → RLS enabled** aparece ativo.

- [ ] **Step 3: Criar o bucket de Storage + políticas**

Painel → **Storage** → **New bucket** → nome `anexos`, **Private**. Depois SQL Editor → Run:
```sql
create policy "anexos_read" on storage.objects
  for select using (bucket_id = 'anexos' and auth.uid() is not null);
create policy "anexos_insert" on storage.objects
  for insert with check (bucket_id = 'anexos' and auth.uid() is not null);
create policy "anexos_delete" on storage.objects
  for delete using (bucket_id = 'anexos' and auth.uid() is not null);
```
Expected: "Success".

- [ ] **Step 4: Commit**

```bash
git add supabase/policies.sql
git commit -m "feat(supabase): RLS, helper is_gerente, realtime e storage"
```

---

## GRUPO B — Camada de acesso a dados (db.js)

### Task 4: Mappers row↔app (TDD)

**Files:**
- Create: `src/lib/db.js` (parte 1: mappers)
- Create: `src/lib/db.mappers.test.js`

- [ ] **Step 1: Escrever os testes dos mappers**

Criar `src/lib/db.mappers.test.js`:
```js
import { describe, it, expect } from 'vitest'
import { rowToExpedition, expeditionToRow, rowToVisit, visitToRow, rowToCompany, rowToAction } from './db.js'

describe('rowToExpedition', () => {
  it('converte snake_case + jsonb para o formato do app', () => {
    const row = {
      id: 'e1', title: 'Sul', region: 'RS', start_date: '2026-01-01', end_date: '2026-01-03',
      user_id: 'u1', user_name: 'Ana', status: 'planejada',
      costs: { flights: 100, grandTotal: 500 }, routes: [{ from: 'A', to: 'B' }],
      totals: { km: 50, cost: 500 }, total_companies: 3, rejection_reason: null,
      post_report: null, created_at: '2026-01-01T00:00:00Z', updated_at: null,
    }
    const exp = rowToExpedition(row)
    expect(exp).toMatchObject({
      id: 'e1', title: 'Sul', region: 'RS', startDate: '2026-01-01', endDate: '2026-01-03',
      userId: 'u1', userName: 'Ana', status: 'planejada',
      costs: { flights: 100, grandTotal: 500 }, routes: [{ from: 'A', to: 'B' }],
      totals: { km: 50, cost: 500 }, totalCompanies: 3, rejectionReason: null,
    })
  })
})

describe('expeditionToRow', () => {
  it('converte o formato do app para snake_case', () => {
    const row = expeditionToRow({
      id: 'e1', userId: 'u1', userName: 'Ana', startDate: '2026-01-01',
      totalCompanies: 3, rejectionReason: null, costs: { a: 1 },
    })
    expect(row).toMatchObject({
      id: 'e1', user_id: 'u1', user_name: 'Ana', start_date: '2026-01-01',
      total_companies: 3, rejection_reason: null, costs: { a: 1 },
    })
    expect(row).not.toHaveProperty('userId')
  })
})

describe('rowToVisit', () => {
  it('mapeia campos de visita', () => {
    const v = rowToVisit({ id: 'v1', expedition_id: 'e1', company_id: 'c1', company_name: 'X', notes_pre: 'obj', notes_pos: 'ok', objective_met: true, attachments: [] })
    expect(v).toMatchObject({ id: 'v1', expeditionId: 'e1', companyId: 'c1', companyName: 'X', notesPre: 'obj', notesPos: 'ok', objectiveMet: true, attachments: [] })
  })
})

describe('rowToAction', () => {
  it('mapeia campos de ação', () => {
    const a = rowToAction({ id: 'a1', due_date: '2026-02-01', responsible_id: 'u1', expedition_id: 'e1', company_id: 'c1', company_name: 'X' })
    expect(a).toMatchObject({ id: 'a1', dueDate: '2026-02-01', responsibleId: 'u1', expeditionId: 'e1', companyId: 'c1', companyName: 'X' })
  })
})

describe('rowToCompany', () => {
  it('mapeia campos de empresa', () => {
    const c = rowToCompany({ id: 'c1', created_by_user_name: 'Ana', last_visit_date: '2026-02-01', last_visit_outcome: 'Sucesso', last_visit_next_steps: 'x', last_visit_user_name: 'Ana' })
    expect(c).toMatchObject({ id: 'c1', createdByUserName: 'Ana', lastVisitDate: '2026-02-01', lastVisitOutcome: 'Sucesso', lastVisitNextSteps: 'x', lastVisitUserName: 'Ana' })
  })
})
```

- [ ] **Step 2: Rodar os testes (devem falhar)**

Run: `npx vitest run src/lib/db.mappers.test.js`
Expected: FAIL — `db.js` não exporta os mappers ainda.

- [ ] **Step 3: Implementar os mappers em `src/lib/db.js`**

Criar `src/lib/db.js`:
```js
import { supabase, STORAGE_BUCKET } from './supabase.js'

// ---------- Mappers row (snake) → app (camel) ----------
export const rowToExpedition = (r) => ({
  id: r.id, title: r.title, region: r.region,
  startDate: r.start_date, endDate: r.end_date,
  userId: r.user_id, userName: r.user_name, status: r.status,
  costs: r.costs, routes: r.routes, totals: r.totals,
  totalCompanies: r.total_companies, rejectionReason: r.rejection_reason,
  postReport: r.post_report, createdAt: r.created_at, updatedAt: r.updated_at,
})

export const rowToVisit = (r) => ({
  id: r.id, expeditionId: r.expedition_id, companyId: r.company_id,
  companyName: r.company_name, city: r.city, status: r.status,
  notesPre: r.notes_pre, notesPos: r.notes_pos, objectiveMet: r.objective_met,
  date: r.date, attachments: r.attachments, createdAt: r.created_at,
})

export const rowToCompany = (r) => ({
  id: r.id, name: r.name, city: r.city, state: r.state, segment: r.segment,
  createdByUserName: r.created_by_user_name, lastVisitDate: r.last_visit_date,
  lastVisitOutcome: r.last_visit_outcome, lastVisitNextSteps: r.last_visit_next_steps,
  lastVisitUserName: r.last_visit_user_name, createdAt: r.created_at,
})

export const rowToAction = (r) => ({
  id: r.id, title: r.title, description: r.description, priority: r.priority,
  dueDate: r.due_date, companyId: r.company_id, companyName: r.company_name,
  status: r.status, responsibleId: r.responsible_id, expeditionId: r.expedition_id,
  createdAt: r.created_at,
})

// ---------- Mappers app (camel) → row (snake) ----------
// Só inclui chaves presentes (evita sobrescrever com undefined em updates parciais).
const pick = (obj, mapping) => {
  const out = {}
  for (const [appKey, col] of Object.entries(mapping)) {
    if (obj[appKey] !== undefined) out[col] = obj[appKey]
  }
  return out
}

export const expeditionToRow = (e) => pick(e, {
  id: 'id', title: 'title', region: 'region', startDate: 'start_date', endDate: 'end_date',
  userId: 'user_id', userName: 'user_name', status: 'status', costs: 'costs', routes: 'routes',
  totals: 'totals', totalCompanies: 'total_companies', rejectionReason: 'rejection_reason',
  postReport: 'post_report', updatedAt: 'updated_at',
})

export const visitToRow = (v) => pick(v, {
  id: 'id', expeditionId: 'expedition_id', companyId: 'company_id', companyName: 'company_name',
  city: 'city', status: 'status', notesPre: 'notes_pre', notesPos: 'notes_pos',
  objectiveMet: 'objective_met', date: 'date', attachments: 'attachments',
})

export const companyToRow = (c) => pick(c, {
  id: 'id', name: 'name', city: 'city', state: 'state', segment: 'segment',
  createdByUserName: 'created_by_user_name', lastVisitDate: 'last_visit_date',
  lastVisitOutcome: 'last_visit_outcome', lastVisitNextSteps: 'last_visit_next_steps',
  lastVisitUserName: 'last_visit_user_name',
})

export const actionToRow = (a) => pick(a, {
  id: 'id', title: 'title', description: 'description', priority: 'priority', dueDate: 'due_date',
  companyId: 'company_id', companyName: 'company_name', status: 'status',
  responsibleId: 'responsible_id', expeditionId: 'expedition_id',
})
```

- [ ] **Step 4: Rodar os testes (devem passar)**

Run: `npx vitest run src/lib/db.mappers.test.js`
Expected: PASS (todos).

- [ ] **Step 5: Commit**

```bash
git add src/lib/db.js src/lib/db.mappers.test.js
git commit -m "feat(db): mappers row<->app com testes"
```

---

### Task 5: Leituras e subscriptions realtime no db.js

**Files:**
- Modify: `src/lib/db.js` (adicionar seção de leitura)

- [ ] **Step 1: Adicionar funções de subscription e helpers ao final de `src/lib/db.js`**

```js
// ---------- ID gerado no client (substitui doc(collection()).id do Firestore) ----------
export const newId = () => (crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}_${Math.random().toString(36).slice(2)}`)

// ---------- Leitura + realtime ----------
// Carrega a lista inteira (RLS restringe ao que o usuário pode ver) e assina mudanças.
// onData recebe o array já mapeado. Retorna a função de unsubscribe.
function subscribeTable(table, mapRow, onData, { orderBy } = {}) {
  let current = []
  const emit = () => onData(current.slice())

  const load = async () => {
    let q = supabase.from(table).select('*')
    if (orderBy) q = q.order(orderBy.column, { ascending: orderBy.ascending })
    const { data, error } = await q
    if (error) { console.error(`[db] load ${table}`, error.message); throw error }
    current = data.map(mapRow)
    emit()
  }

  const channel = supabase
    .channel(`realtime:${table}`)
    .on('postgres_changes', { event: '*', schema: 'public', table }, (payload) => {
      if (payload.eventType === 'INSERT') current.push(mapRow(payload.new))
      else if (payload.eventType === 'UPDATE') {
        const m = mapRow(payload.new)
        const i = current.findIndex(x => x.id === m.id)
        if (i >= 0) current[i] = m; else current.push(m)
      } else if (payload.eventType === 'DELETE') {
        current = current.filter(x => x.id !== payload.old.id)
      }
      emit()
    })
    .subscribe()

  load().catch(() => {})
  return () => { supabase.removeChannel(channel) }
}

export const subscribeExpeditions = (onData) =>
  subscribeTable('expeditions', rowToExpedition, onData, { orderBy: { column: 'created_at', ascending: false } })
export const subscribeCompanies = (onData) => subscribeTable('companies', rowToCompany, onData)
export const subscribeActions = (onData) => subscribeTable('actions', rowToAction, onData)
export const subscribeVisits = (onData) => subscribeTable('visits', rowToVisit, onData)

// Perfil do usuário logado
export async function getProfile(userId) {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle()
  if (error) throw error
  return data ? { uid: data.id, name: data.name, email: data.email, role: data.role || 'executivo' } : null
}

// E-mails para notificações (corrige o bug do getUserEmail que consultava campo uid inexistente)
export async function getManagerEmails() {
  const { data, error } = await supabase.from('profiles').select('email').eq('role', 'gerente')
  if (error) throw error
  return (data || []).map(d => d.email).filter(Boolean)
}
export async function getUserEmail(userId) {
  const { data, error } = await supabase.from('profiles').select('email').eq('id', userId).maybeSingle()
  if (error) throw error
  return data?.email || null
}
```

- [ ] **Step 2: Verificar build**

Run: `npm run build`
Expected: build passa.

- [ ] **Step 3: Commit**

```bash
git add src/lib/db.js
git commit -m "feat(db): subscriptions realtime, getProfile e e-mails"
```

---

### Task 6: Operações de escrita no db.js

**Files:**
- Modify: `src/lib/db.js` (adicionar seção de escrita)

- [ ] **Step 1: Adicionar funções de escrita ao final de `src/lib/db.js`**

```js
// ---------- Escritas ----------
async function run(promise, ctx) {
  const { data, error } = await promise
  if (error) { console.error(`[db] ${ctx}`, error.message); throw error }
  return data
}

// Expedições
export const updateExpeditionStatus = (id, status, extra = {}) =>
  run(supabase.from('expeditions').update({ status, ...expeditionToRow(extra) }).eq('id', id), 'updateExpeditionStatus')

export const updateExpedition = (id, patch) =>
  run(supabase.from('expeditions').update(expeditionToRow(patch)).eq('id', id), 'updateExpedition')

// Criação completa de expedição (substitui o writeBatch): expedição + empresas novas + visitas.
export async function createExpeditionBundle({ expedition, companies, visits }) {
  await run(supabase.from('expeditions').insert(expeditionToRow(expedition)), 'insert expedition')
  if (companies?.length) await run(supabase.from('companies').insert(companies.map(companyToRow)), 'insert companies')
  if (visits?.length) await run(supabase.from('visits').insert(visits.map(visitToRow)), 'insert visits')
}

// Fechamento pós-expedição (substitui o writeBatch): expedição + visitas + empresas + ações.
export async function closeExpeditionBundle({ expeditionId, postReport, visitUpdates, companyUpdates, actions }) {
  await run(supabase.from('expeditions').update({ status: 'concluida', post_report: postReport, updated_at: new Date().toISOString() }).eq('id', expeditionId), 'close expedition')
  for (const v of visitUpdates) await run(supabase.from('visits').update(visitToRow(v)).eq('id', v.id), 'close visit')
  for (const c of companyUpdates) await run(supabase.from('companies').update(companyToRow(c)).eq('id', c.id), 'close company')
  if (actions?.length) await run(supabase.from('actions').insert(actions.map(actionToRow)), 'close actions')
}

export const getVisitsByExpedition = async (expeditionId) => {
  const data = await run(supabase.from('visits').select('*').eq('expedition_id', expeditionId), 'getVisitsByExpedition')
  return data.map(rowToVisit)
}

// Visitas
export const addVisit = (visit) => run(supabase.from('visits').insert(visitToRow(visit)), 'addVisit')
export const updateVisit = (id, patch) => run(supabase.from('visits').update(visitToRow(patch)).eq('id', id), 'updateVisit')

// Empresas
export const addCompany = (company) => run(supabase.from('companies').insert(companyToRow(company)), 'addCompany')

// Ações
export const addAction = (action) => run(supabase.from('actions').insert(actionToRow(action)), 'addAction')
export const updateActionStatus = (id, status) => run(supabase.from('actions').update({ status }).eq('id', id), 'updateActionStatus')
```

- [ ] **Step 2: Verificar build**

Run: `npm run build`
Expected: build passa.

- [ ] **Step 3: Commit**

```bash
git add src/lib/db.js
git commit -m "feat(db): operações de escrita (status, bundles, visitas, ações, empresas)"
```

---

## GRUPO C — Auth e wiring do app

### Task 7: LoginScreen → Supabase Auth

**Files:**
- Modify: `src/components/LoginScreen.jsx`

- [ ] **Step 1: Trocar imports e a chamada de login**

Em `src/components/LoginScreen.jsx`, trocar as linhas 2-3:
```js
import { signInWithEmailAndPassword } from 'firebase/auth'
import { auth } from '../lib/firebase.js'
```
por:
```js
import { supabase } from '../lib/supabase.js'
```

Trocar o corpo do `try/catch` (linhas 19-31) por:
```js
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) {
        const msgs = {
          'Invalid login credentials': 'E-mail ou senha incorretos.',
          'Email not confirmed': 'E-mail ainda não confirmado.',
        }
        setErrorMsg(msgs[error.message] || 'Erro no login: ' + error.message)
        setIsLoading(false)
      }
    } catch (error) {
      setErrorMsg('Erro no login: ' + error.message)
      setIsLoading(false)
    }
```
(No sucesso, o `onAuthStateChange` do App.jsx assume — não precisa setar estado aqui.)

- [ ] **Step 2: Verificar build**

Run: `npm run build`
Expected: build passa.

- [ ] **Step 3: Commit**

```bash
git add src/components/LoginScreen.jsx
git commit -m "feat(auth): login via Supabase"
```

---

### Task 8: App.jsx → Supabase Auth + subscriptions

**Files:**
- Modify: `src/App.jsx`

- [ ] **Step 1: Trocar imports (linhas 2-12)**

Remover os imports de `firebase/auth`, `firebase/firestore` e de `./lib/firebase.js`. Adicionar:
```js
import { supabase } from './lib/supabase.js'
import {
  subscribeExpeditions, subscribeCompanies, subscribeActions, subscribeVisits, getProfile,
} from './lib/db.js'
```
Manter os imports de `react` e de `lucide-react`.

- [ ] **Step 2: Trocar o efeito de auth (linhas 42-63)**

Substituir o `useEffect` de init/`onAuthStateChanged` por:
```js
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) { setUser(session.user); loadProfile(session.user) }
      else { setView('login'); setLoading(false) }
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      const u = session?.user || null
      setUser(u)
      if (u) loadProfile(u)
      else { setUserProfile(null); setView('login'); setLoading(false) }
    })
    return () => sub.subscription.unsubscribe()
  }, [])
```

- [ ] **Step 3: Trocar `loadProfile` (linhas 65-81)**

```js
  const loadProfile = async (currentUser) => {
    try {
      const profile = await getProfile(currentUser.id)
      if (profile) { setUserProfile(profile); setView('dashboard') }
      else { await supabase.auth.signOut(); showToast('Usuário não cadastrado. Contate o administrador.', 'error') }
    } catch {
      await supabase.auth.signOut(); showToast('Erro ao carregar perfil. Verifique a conexão.', 'error')
    }
    setLoading(false)
  }
```

- [ ] **Step 4: Trocar o efeito de dados realtime (linhas 86-116)**

```js
  useEffect(() => {
    if (!user) return
    const unsubs = [
      subscribeExpeditions(setExpeditions),
      subscribeCompanies(setCompanies),
      subscribeActions(setActions),
      subscribeVisits(setVisits),
    ]
    return () => unsubs.forEach(u => u())
  }, [user])
```
(O estado `dataError` pode ser mantido, mas não é mais alimentado; opcionalmente remova o bloco de UI que o exibe.)

- [ ] **Step 5: Trocar `logout` (linha 118-122)**

```js
  const logout = async () => {
    await supabase.auth.signOut()
    setUserProfile(null)
    setExpeditions([]); setCompanies([]); setActions([]); setVisits([])
  }
```

- [ ] **Step 6: Verificar build**

Run: `npm run build`
Expected: build passa. Sem referências remanescentes a `firebase` em App.jsx.

Run: `grep -n "firebase\|__initial_auth_token\|colPath" src/App.jsx`
Expected: nenhum resultado.

- [ ] **Step 7: Commit**

```bash
git add src/App.jsx
git commit -m "feat(app): auth e subscriptions realtime via Supabase"
```

---

### Task 9: notifications.js → db.js (corrige bug do e-mail de usuário)

**Files:**
- Modify: `src/lib/notifications.js`

- [ ] **Step 1: Trocar as fontes de e-mail**

Em `src/lib/notifications.js`, remover os imports de `firebase/firestore` e de `db`. Adicionar no topo:
```js
import { getManagerEmails, getUserEmail } from './db.js'
```
Remover as funções locais `getManagerEmails`/`getUserEmail` que usavam `getDocs` — passam a vir do db.js (a de usuário agora funciona: consulta por `id`, não pelo campo `uid` inexistente). Manter `sendEmail` (fetch para `/api/send-email`) e as funções `notifyExpedition*` inalteradas nas suas chamadas.

- [ ] **Step 2: Verificar build + grep**

Run: `npm run build`
Expected: passa.
Run: `grep -n "firebase" src/lib/notifications.js`
Expected: nenhum resultado.

- [ ] **Step 3: Commit**

```bash
git add src/lib/notifications.js
git commit -m "fix(notifications): e-mails via db.js (corrige getUserEmail quebrado)"
```

---

## GRUPO D — Troca dos write sites nos componentes

### Task 10: ExpeditionList e ExpeditionDetail

**Files:**
- Modify: `src/components/ExpeditionList.jsx`, `src/components/ExpeditionDetail.jsx`

- [ ] **Step 1: ExpeditionList — trocar imports (linhas 2-3)**

Remover `import { doc, updateDoc } from 'firebase/firestore'` e `import { db, colPath } from '../lib/firebase.js'`. Adicionar:
```js
import { updateExpeditionStatus } from '../lib/db.js'
```

- [ ] **Step 2: ExpeditionList — trocar os 4 updates**

- Linha ~67 (aprovar): `await updateExpeditionStatus(exp.id, 'planejada')`
- Linha ~74 (devolver): `await updateExpeditionStatus(exp.id, 'devolvida', { rejectionReason: reason })`
- Linha ~143 (iniciar): `await updateExpeditionStatus(exp.id, 'em_andamento')`
- Linha ~145 (reenviar): `await updateExpeditionStatus(exp.id, 'aguardando_aprovacao', { rejectionReason: null })`

- [ ] **Step 3: ExpeditionDetail — trocar imports (linhas 2-3)**

Remover imports firebase. Adicionar:
```js
import { updateExpeditionStatus, updateExpedition, addVisit, updateActionStatus, newId } from '../lib/db.js'
```

- [ ] **Step 4: ExpeditionDetail — trocar os write sites**

- Linha ~32 (`handleStatusChange`): `await updateExpeditionStatus(expeditionId, newStatus)`
- Linha ~43 (devolver): `await updateExpeditionStatus(expeditionId, 'devolvida', { rejectionReason: reason })`
- Linha ~92 (reenviar): `await updateExpeditionStatus(expeditionId, 'aguardando_aprovacao', { rejectionReason: null })`
- Linha ~52 (`handleAddVisit`, era `addDoc(collection(db,colPath('visits')), {...})`):
```js
await addVisit({
  id: newId(),
  expeditionId,
  companyId: comp.id,
  companyName: comp.name,
  city: comp.city,
  status: 'planejada',
  notesPre: '',
  date: new Date().toISOString().split('T')[0],
})
```
(Ajuste os campos conforme o objeto original nas linhas 52-57; mantenha os mesmos valores, só trocando `serverTimestamp()`/estrutura pelo objeto acima e incluindo `id: newId()`.)
- Linha ~198 (concluir ação inline): `await updateActionStatus(action.id, 'concluida')`

Remover qualquer uso remanescente de `serverTimestamp`.

- [ ] **Step 5: Verificar build + grep**

Run: `npm run build`
Run: `grep -rn "firebase\|colPath\|serverTimestamp" src/components/ExpeditionList.jsx src/components/ExpeditionDetail.jsx`
Expected: build passa; grep sem resultados.

- [ ] **Step 6: Commit**

```bash
git add src/components/ExpeditionList.jsx src/components/ExpeditionDetail.jsx
git commit -m "feat(expeditions): write sites via db.js"
```

---

### Task 11: CreateExpeditionModal e PostExpeditionModal (bundles)

**Files:**
- Modify: `src/components/modals/CreateExpeditionModal.jsx`, `src/components/modals/PostExpeditionModal.jsx`

- [ ] **Step 1: CreateExpeditionModal — trocar imports (linhas 3-5)**

Remover imports firebase (`collection, doc, writeBatch, serverTimestamp`, `db, colPath`). Adicionar:
```js
import { createExpeditionBundle, newId } from '../../lib/db.js'
import { notifyExpeditionSubmitted } from '../../lib/notifications.js'
```
(mantenha o import de notifications se já existir; não duplicar).

- [ ] **Step 2: CreateExpeditionModal — substituir o bloco writeBatch (linhas ~37-83)**

Substituir toda a lógica de `writeBatch`/`doc(collection())`/`batch.set`/`batch.commit` por:
```js
    const expId = newId()
    const newCompanies = []
    const visits = []

    // Para cada lead: reaproveita empresa existente ou cria nova (mesma dedup do código atual)
    for (const route of routes) {
      for (const lead of (route.leads || [])) {
        let comp = companies.find(c => c.name?.trim().toLowerCase() === lead.name.trim().toLowerCase())
        let companyId = comp?.id
        if (!comp) {
          companyId = newId()
          newCompanies.push({
            id: companyId,
            name: lead.name.trim(),
            city: route.to || route.from || 'Desconhecida',
            state: formData.region,
            segment: 'Prospect/Lead',
            createdByUserName: userProfile?.name || user.email || 'Sistema',
          })
        }
        visits.push({
          id: newId(),
          expeditionId: expId,
          companyId,
          companyName: lead.name.trim(),
          city: route.to || 'Em rota',
          status: 'planejada',
          notesPre: lead.objective || '',
        })
      }
    }

    const expeditionData = {
      id: expId,
      ...formData,
      userId: user.uid,
      userName: userProfile?.name || user.email,
      status: 'aguardando_aprovacao',
      costs: { ...costs, totalFuelCost, grandTotal },
      routes: routes.map(r => ({ from: r.from, to: r.to, distance: r.distance, leadsCount: (r.leads || []).length })),
      totalCompanies: totalLeads,
      totals: { km: totalKm, cost: grandTotal },
    }

    await createExpeditionBundle({ expedition: expeditionData, companies: newCompanies, visits })
    await notifyExpeditionSubmitted({ ...expeditionData, id: expId }, userProfile?.name)
```
⚠️ Ajuste os nomes das variáveis locais (`costs`, `totalFuelCost`, `grandTotal`, `routes`, `totalLeads`, `totalKm`) para casar EXATAMENTE com os já calculados no componente (ver linhas 16-48 originais). A regra de dedup e os campos gravados devem reproduzir o comportamento atual — só troca o mecanismo (batch → bundle) e usa `newId()` no lugar de `doc(collection()).id`.
Nota: `user.uid` no Supabase é `user.id`; use o campo correto do objeto `user` que vier via props (ver Task 8 — o objeto de sessão do Supabase usa `.id`). Se o componente recebe `user` do App, padronize para `user.id`.

- [ ] **Step 3: PostExpeditionModal — trocar imports (linhas 2-6)**

Remover imports firebase. Adicionar:
```js
import { getVisitsByExpedition, closeExpeditionBundle, newId } from '../../lib/db.js'
```

- [ ] **Step 4: PostExpeditionModal — trocar o load de visitas (linhas ~22-23)**

```js
const visitsData = await getVisitsByExpedition(expedition.id)
```
(usar `visitsData` onde antes usava o resultado do `getDocs`; cada item já vem mapeado em camelCase — `v.companyId`, `v.companyName`, `v.notesPre`).

- [ ] **Step 5: PostExpeditionModal — substituir o writeBatch (linhas ~40-70)**

```js
    const visitUpdates = visitsList.map(v => ({
      id: v.id,
      status: v.occurred ? 'realizada' : 'nao_ocorreu',
      objectiveMet: v.objectiveMet,
      notesPos: v.notesPos,
    }))
    const companyUpdates = visitsList
      .filter(v => v.companyId)
      .map(v => ({
        id: v.companyId,
        lastVisitDate: new Date().toISOString().split('T')[0],
        lastVisitOutcome: v.objectiveMet ? 'Sucesso' : 'Falhou/Parcial',
        lastVisitNextSteps: v.nextSteps || '',
        lastVisitUserName: expedition.userName,
      }))
    const actions = visitsList
      .filter(v => v.createAction && v.nextSteps)
      .map(v => ({
        id: newId(),
        title: (v.nextSteps || '').slice(0, 50),
        description: v.nextSteps || '',
        priority: 'media',
        dueDate: daysFromNow(7),
        companyId: v.companyId,
        companyName: v.companyName,
        status: 'aberta',
        responsibleId: expedition.userId,
        expeditionId: expedition.id,
      }))

    await closeExpeditionBundle({
      expeditionId: expedition.id,
      postReport: { objectivesMet, summary },
      visitUpdates,
      companyUpdates,
      actions,
    })
```
⚠️ Ajuste `visitsList`, `objectivesMet`, `summary`, `daysFromNow` e os campos de cada visita (`occurred`, `objectiveMet`, `notesPos`, `nextSteps`, `createAction`) para casar EXATAMENTE com o estado atual do componente (linhas 17,41-66 originais). Reproduzir o comportamento; só trocar o mecanismo.

- [ ] **Step 6: Verificar build + grep**

Run: `npm run build`
Run: `grep -rn "firebase\|writeBatch\|colPath\|serverTimestamp" src/components/modals/CreateExpeditionModal.jsx src/components/modals/PostExpeditionModal.jsx`
Expected: build passa; grep sem resultados.

- [ ] **Step 7: Commit**

```bash
git add src/components/modals/CreateExpeditionModal.jsx src/components/modals/PostExpeditionModal.jsx
git commit -m "feat(modals): criação e fechamento de expedição via db.js bundles"
```

---

### Task 12: ActionFormModal, ActionPlanGlobal, CompanyList, VisitDetailModal

**Files:**
- Modify: `src/components/modals/ActionFormModal.jsx`, `src/components/ActionPlanGlobal.jsx`, `src/components/CompanyList.jsx`, `src/components/modals/VisitDetailModal.jsx`

- [ ] **Step 1: ActionFormModal**

Trocar imports (linhas 2-3) por `import { addAction, newId } from '../../lib/db.js'`. Trocar o `addDoc` (linha ~26) por:
```js
await addAction({
  id: newId(),
  ...formData,
  companyName,
  responsibleId: user?.id || 'user',
  status: 'aberta',
})
```
(mantenha os mesmos campos que `...formData` já traz — `title, description, priority, dueDate, companyId, expeditionId`; `companyName` conforme linhas 22-25 originais).

- [ ] **Step 2: ActionPlanGlobal**

Trocar imports (linhas 2-3) por `import { updateActionStatus } from '../lib/db.js'`. Trocar o `updateDoc` (linha ~38) por:
```js
await updateActionStatus(action.id, 'concluida')
```

- [ ] **Step 3: CompanyList**

Trocar imports (linhas 2-3) por `import { addCompany, newId } from '../lib/db.js'`. Trocar o `addDoc` (linha ~41) por:
```js
await addCompany({
  id: newId(),
  ...formData,
  createdByUserName: userProfile?.name || 'Sistema',
})
```
(reproduz os campos atuais: `name, city, state, segment` de `formData`).

- [ ] **Step 4: VisitDetailModal**

Trocar imports (linhas 2-3). Remover `storagePrefixo`. Adicionar:
```js
import { updateVisit } from '../../lib/db.js'
```
Trocar o `updateDoc` (linha ~16) por:
```js
await updateVisit(visit.id, { status, notesPos, attachments })
```
Trocar a prop `storagePath` passada ao FileUpload (linha ~68) de `` `${storagePrefixo}/visits/${visit.id}` `` para:
```js
storagePath={`visits/${visit.id}`}
```
(no Supabase o bucket é `anexos`; o path interno passa a ser `visits/<id>`).

- [ ] **Step 5: Verificar build + grep**

Run: `npm run build`
Run: `grep -rn "firebase\|colPath\|serverTimestamp\|storagePrefixo" src/components/modals/ActionFormModal.jsx src/components/ActionPlanGlobal.jsx src/components/CompanyList.jsx src/components/modals/VisitDetailModal.jsx`
Expected: build passa; grep sem resultados.

- [ ] **Step 6: Commit**

```bash
git add src/components/modals/ActionFormModal.jsx src/components/ActionPlanGlobal.jsx src/components/CompanyList.jsx src/components/modals/VisitDetailModal.jsx
git commit -m "feat(components): ações, empresas e visitas via db.js"
```

---

## GRUPO E — Storage

### Task 13: FileUpload → Supabase Storage

**Files:**
- Modify: `src/components/ui/FileUpload.jsx`

- [ ] **Step 1: Trocar imports (linhas 2-3)**

Remover imports de `firebase/storage` e de `storage`. Adicionar:
```js
import { supabase, STORAGE_BUCKET } from '../../lib/supabase.js'
```

- [ ] **Step 2: Trocar o bloco de upload (linhas ~60-68)**

Substituir o `ref`/`uploadBytesResumable`/`task.on`/`getDownloadURL` por:
```js
    const path = `${storagePath}/${Date.now()}_${uploadFile.name}`
    setProgress(50)
    const { error: upErr } = await supabase.storage.from(STORAGE_BUCKET).upload(path, uploadFile, {
      contentType: uploadFile.type, upsert: false,
    })
    if (upErr) { setError('Falha no upload: ' + upErr.message); setProgress(0); return }
    setProgress(100)
    const { data: pub } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(path)
    onAttachmentsChange([...attachments, { name: uploadFile.name, url: pub.publicUrl, path, type: uploadFile.type, size: uploadFile.size }])
```
Mantém a validação (tipos/tamanho) e a compressão de imagem já existentes (linhas 11-56). Note o campo extra `path` no attachment (permite deletar do Storage no futuro).
Nota: se o bucket for privado, trocar `getPublicUrl` por `createSignedUrl(path, 3600)` — para a Fase 1, o bucket `anexos` privado + signed URL é o mais seguro. Use:
```js
    const { data: signed, error: sErr } = await supabase.storage.from(STORAGE_BUCKET).createSignedUrl(path, 60 * 60 * 24 * 365)
    if (sErr) { setError('Falha ao gerar URL: ' + sErr.message); return }
    onAttachmentsChange([...attachments, { name: uploadFile.name, url: signed.signedUrl, path, type: uploadFile.type, size: uploadFile.size }])
```
Escolha UMA das duas (recomendado: signed URL). Ajuste `setProgress`/`setError` aos nomes de estado reais do componente.

- [ ] **Step 3: Verificar build + grep**

Run: `npm run build`
Run: `grep -n "firebase" src/components/ui/FileUpload.jsx`
Expected: build passa; grep sem resultado.

- [ ] **Step 4: Commit**

```bash
git add src/components/ui/FileUpload.jsx
git commit -m "feat(storage): uploads via Supabase Storage"
```

---

## GRUPO F — Gestão de usuários (admin)

### Task 14: Serverless `api/admin-users.js`

**Files:**
- Create: `api/admin-users.js`

- [ ] **Step 1: Escrever a função serverless**

Criar `api/admin-users.js`:
```js
import { createClient } from '@supabase/supabase-js'

const admin = createClient(
  process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { autoRefreshToken: false, persistSession: false } },
)

// Confere que quem chama é um gerente autenticado (via Bearer token do usuário logado)
async function requireGerente(req) {
  const token = (req.headers.authorization || '').replace('Bearer ', '')
  if (!token) return { ok: false, code: 401, msg: 'Sem token' }
  const { data: { user }, error } = await admin.auth.getUser(token)
  if (error || !user) return { ok: false, code: 401, msg: 'Token inválido' }
  const { data: profile } = await admin.from('profiles').select('role').eq('id', user.id).maybeSingle()
  if (profile?.role !== 'gerente') return { ok: false, code: 403, msg: 'Apenas gerentes' }
  return { ok: true, user }
}

export default async function handler(req, res) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return res.status(500).json({ error: 'service_role não configurada' })
  const auth = await requireGerente(req)
  if (!auth.ok) return res.status(auth.code).json({ error: auth.msg })

  const { action, payload } = req.body || {}
  try {
    if (req.method === 'POST' && action === 'create') {
      const { name, email, password, role } = payload
      const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
      if (error) throw error
      const { error: pErr } = await admin.from('profiles').insert({ id: data.user.id, name, email, role: role || 'executivo', ativo: true })
      if (pErr) throw pErr
      return res.status(200).json({ id: data.user.id })
    }
    if (req.method === 'POST' && action === 'updateRole') {
      const { id, role } = payload
      const { error } = await admin.from('profiles').update({ role }).eq('id', id)
      if (error) throw error
      return res.status(200).json({ ok: true })
    }
    if (req.method === 'POST' && action === 'delete') {
      const { id } = payload
      const { error: aErr } = await admin.auth.admin.deleteUser(id)
      if (aErr) throw aErr
      await admin.from('profiles').delete().eq('id', id)
      return res.status(200).json({ ok: true })
    }
    return res.status(400).json({ error: 'Ação inválida' })
  } catch (e) {
    console.error('admin-users', e)
    return res.status(500).json({ error: e.message })
  }
}
```

- [ ] **Step 2: Configurar env vars locais para teste da função (opcional local via `vercel dev`)**

Garantir que `.env.local` tenha `SUPABASE_SERVICE_ROLE_KEY` e `VITE_SUPABASE_URL`. (Deploy: as mesmas vars entram no painel Vercel — Task 19.)

- [ ] **Step 3: Commit**

```bash
git add api/admin-users.js
git commit -m "feat(admin): serverless de gestão de usuários com service_role"
```

---

### Task 15: Equipe.jsx → admin API (corrige bugs de auth/delete)

**Files:**
- Modify: `src/components/Equipe.jsx`

- [ ] **Step 1: Trocar imports (linhas 2-8)**

Remover imports de `firebase/firestore` e `firebase/auth` e de `../lib/firebase.js`. Adicionar:
```js
import { supabase } from '../lib/supabase.js'
```

- [ ] **Step 2: Helper de chamada autenticada + loadMembers**

Adicionar dentro do componente:
```js
  const callAdmin = async (action, payload) => {
    const { data: { session } } = await supabase.auth.getSession()
    const res = await fetch('/api/admin-users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
      body: JSON.stringify({ action, payload }),
    })
    const json = await res.json()
    if (!res.ok) throw new Error(json.error || 'Erro')
    return json
  }
```
Trocar `loadMembers` (linhas ~36-47) para ler de `profiles`:
```js
  const loadMembers = async () => {
    setLoading(true)
    try {
      const { data, error } = await supabase.from('profiles').select('*')
      if (error) throw error
      const list = (data || []).map(d => ({ id: d.id, name: d.name, email: d.email, role: d.role }))
      list.sort((a, b) => (a.name || '').localeCompare(b.name || ''))
      setMembers(list)
    } catch { showToast('Erro ao carregar equipe.', 'error') }
    setLoading(false)
  }
```

- [ ] **Step 3: Trocar handleAdd (linhas ~49-79) — corrige o bug de deslogar**

```js
  const handleAdd = async () => {
    if (!form.name.trim() || !form.email.trim() || !form.password.trim()) {
      showToast('Preencha todos os campos.', 'error'); return
    }
    setSaving(true)
    try {
      await callAdmin('create', { name: form.name.trim(), email: form.email.trim(), password: form.password, role: form.role })
      showToast(`${form.name} adicionado(a) à equipe!`)
      setForm({ name: '', email: '', password: '', role: 'executivo' })
      setShowForm(false)
      loadMembers()
    } catch (err) {
      const msg = /already/i.test(err.message) ? 'E-mail já cadastrado.'
        : /password/i.test(err.message) ? 'Senha muito fraca (mínimo 6 caracteres).'
        : err.message || 'Erro ao adicionar membro.'
      showToast(msg, 'error')
    }
    setSaving(false)
  }
```

- [ ] **Step 4: Trocar handleRemove (linhas ~81-90) — agora deleta a conta de verdade**

```js
  const handleRemove = async (member) => {
    if (!window.confirm(`Remover ${member.name} da equipe?`)) return
    try {
      await callAdmin('delete', { id: member.id })
      showToast(`${member.name} removido(a).`)
      loadMembers()
    } catch { showToast('Erro ao remover membro.', 'error') }
  }
```

- [ ] **Step 5: Verificar build + grep**

Run: `npm run build`
Run: `grep -n "firebase" src/components/Equipe.jsx`
Expected: build passa; grep sem resultado.

- [ ] **Step 6: Commit**

```bash
git add src/components/Equipe.jsx
git commit -m "fix(equipe): gestão de usuários via admin API (corrige deslogar e delete órfão)"
```

---

## GRUPO G — Migração de dados (one-time)

### Task 16: Transformações puras (TDD)

**Files:**
- Create: `scripts/migrate/transform.mjs`, `scripts/migrate/transform.test.js`

- [ ] **Step 1: Escrever os testes**

Criar `scripts/migrate/transform.test.js`:
```js
import { describe, it, expect } from 'vitest'
import { tsToIso, remapExpedition, remapAction } from './transform.mjs'

describe('tsToIso', () => {
  it('converte {seconds} do Firestore para ISO', () => {
    expect(tsToIso({ seconds: 1700000000, nanoseconds: 0 })).toBe(new Date(1700000000 * 1000).toISOString())
  })
  it('mantém string/null', () => {
    expect(tsToIso(null)).toBe(null)
    expect(tsToIso('2026-01-01')).toBe('2026-01-01')
  })
})

describe('remapExpedition', () => {
  it('troca userId pelo uuid do Supabase e converte createdAt', () => {
    const map = { fb_uid_1: 'uuid-1' }
    const out = remapExpedition({ id: 'e1', userId: 'fb_uid_1', createdAt: { seconds: 1700000000, nanoseconds: 0 }, costs: { a: 1 } }, map)
    expect(out.user_id).toBe('uuid-1')
    expect(out.id).toBe('e1')
    expect(out.costs).toEqual({ a: 1 })
    expect(out.created_at).toBe(new Date(1700000000 * 1000).toISOString())
  })
  it('deixa user_id null se o uid não estiver no mapa', () => {
    expect(remapExpedition({ id: 'e1', userId: 'desconhecido' }, {}).user_id).toBe(null)
  })
})

describe('remapAction', () => {
  it('troca responsibleId pelo uuid', () => {
    expect(remapAction({ id: 'a1', responsibleId: 'fb_uid_1' }, { fb_uid_1: 'uuid-1' }).responsible_id).toBe('uuid-1')
  })
})
```

- [ ] **Step 2: Rodar (devem falhar)**

Run: `npx vitest run scripts/migrate/transform.test.js`
Expected: FAIL — módulo não existe.

- [ ] **Step 3: Implementar `scripts/migrate/transform.mjs`**

```js
export const tsToIso = (v) => {
  if (v && typeof v === 'object' && typeof v.seconds === 'number') return new Date(v.seconds * 1000).toISOString()
  return v ?? null
}

export const remapExpedition = (d, uidMap) => ({
  id: d.id,
  title: d.title ?? null, region: d.region ?? null,
  start_date: d.startDate ?? null, end_date: d.endDate ?? null,
  user_id: uidMap[d.userId] || null, user_name: d.userName ?? null,
  status: d.status ?? 'aguardando_aprovacao',
  costs: d.costs ?? null, routes: d.routes ?? null, totals: d.totals ?? null,
  total_companies: d.totalCompanies ?? null, rejection_reason: d.rejectionReason ?? null,
  post_report: d.postReport ?? null,
  created_at: tsToIso(d.createdAt), updated_at: tsToIso(d.updatedAt),
})

export const remapVisit = (d) => ({
  id: d.id, expedition_id: d.expeditionId ?? null, company_id: d.companyId ?? null,
  company_name: d.companyName ?? null, city: d.city ?? null, status: d.status ?? 'planejada',
  notes_pre: d.notesPre ?? null, notes_pos: d.notesPos ?? null, objective_met: d.objectiveMet ?? null,
  date: d.date ?? null, attachments: d.attachments ?? null, created_at: tsToIso(d.createdAt),
})

export const remapCompany = (d) => ({
  id: d.id, name: d.name ?? null, city: d.city ?? null, state: d.state ?? null, segment: d.segment ?? null,
  created_by_user_name: d.createdByUserName ?? null, last_visit_date: d.lastVisitDate ?? null,
  last_visit_outcome: d.lastVisitOutcome ?? null, last_visit_next_steps: d.lastVisitNextSteps ?? null,
  last_visit_user_name: d.lastVisitUserName ?? null, created_at: tsToIso(d.createdAt),
})

export const remapAction = (d, uidMap) => ({
  id: d.id, title: d.title ?? null, description: d.description ?? null, priority: d.priority ?? 'media',
  due_date: d.dueDate ?? null, company_id: d.companyId ?? null, company_name: d.companyName ?? null,
  status: d.status ?? 'aberta', responsible_id: uidMap[d.responsibleId] || null,
  expedition_id: d.expeditionId ?? null, created_at: tsToIso(d.createdAt),
})
```

- [ ] **Step 4: Rodar (devem passar)**

Run: `npx vitest run scripts/migrate/transform.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/migrate/transform.mjs scripts/migrate/transform.test.js
git commit -m "feat(migrate): transformações puras Firestore->Postgres com testes"
```

---

### Task 17: Export do Firestore (one-time)

**Files:**
- Create: `scripts/migrate/export-firestore.mjs`

**Pré-requisito:** baixar a service account do Firebase (Console Firebase → Project Settings → Service accounts → Generate new private key) e salvar como `scripts/migrate/firebase-service-account.json` (JÁ está coberto pelo `.gitignore`? Confirmar: adicionar `scripts/migrate/firebase-service-account.json` e `scripts/migrate/export.json` ao `.gitignore` no Step 1).

- [ ] **Step 1: Ignorar os artefatos sensíveis**

Adicionar ao `.gitignore`:
```
# Migração (segredos e dumps)
scripts/migrate/firebase-service-account.json
scripts/migrate/export.json
scripts/migrate/uid-map.json
```

- [ ] **Step 2: Escrever o script de export**

Criar `scripts/migrate/export-firestore.mjs`:
```js
import admin from 'firebase-admin'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const __dir = dirname(fileURLToPath(import.meta.url))
const svc = JSON.parse(readFileSync(join(__dir, 'firebase-service-account.json'), 'utf8'))
admin.initializeApp({ credential: admin.credential.cert(svc) })
const db = admin.firestore()

const COLLECTIONS = ['users', 'expeditions', 'companies', 'visits', 'actions']

const dump = {}
for (const col of COLLECTIONS) {
  const snap = await db.collection(col).get()
  dump[col] = snap.docs.map(d => ({ id: d.id, ...d.data() }))
  console.log(`${col}: ${dump[col].length} docs`)
}
writeFileSync(join(__dir, 'export.json'), JSON.stringify(dump, null, 2))
console.log('OK → export.json')
process.exit(0)
```

- [ ] **Step 3: Rodar o export (ENQUANTO o acesso ao Google existir)**

Run: `node scripts/migrate/export-firestore.mjs`
Expected: imprime a contagem de cada coleção e grava `scripts/migrate/export.json`. **Anote as contagens** (usadas na validação, Task 18).

- [ ] **Step 4: Commit (só o script, nunca o export/chave)**

```bash
git add scripts/migrate/export-firestore.mjs .gitignore
git commit -m "feat(migrate): export one-time do Firestore"
```

---

### Task 18: Import no Supabase + validação

**Files:**
- Create: `scripts/migrate/import-supabase.mjs`

- [ ] **Step 1: Escrever o script de import**

Criar `scripts/migrate/import-supabase.mjs`:
```js
import 'dotenv/config'
import { createClient } from '@supabase/supabase-js'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { remapExpedition, remapVisit, remapCompany, remapAction } from './transform.mjs'

const __dir = dirname(fileURLToPath(import.meta.url))
const dump = JSON.parse(readFileSync(join(__dir, 'export.json'), 'utf8'))

const supa = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
})

// Senha temporária forte por usuário
const tempPassword = () => 'Fotus@' + Math.random().toString(36).slice(2, 8) + Math.floor(Math.random() * 90 + 10)

// 1) Usuários → auth + profiles, construindo o mapa firebase_uid -> supabase_uuid
const uidMap = {}
const credentials = []
for (const u of dump.users) {
  const pwd = tempPassword()
  const { data, error } = await supa.auth.admin.createUser({ email: u.email, password: pwd, email_confirm: true })
  if (error) { console.error('createUser', u.email, error.message); continue }
  uidMap[u.id] = data.user.id
  await supa.from('profiles').insert({ id: data.user.id, name: u.name || u.email, email: u.email, role: u.role || 'executivo', ativo: true })
  credentials.push({ name: u.name || u.email, email: u.email, tempPassword: pwd })
  console.log('user', u.email, '→', data.user.id)
}
writeFileSync(join(__dir, 'uid-map.json'), JSON.stringify(uidMap, null, 2))
writeFileSync(join(__dir, 'CREDENCIAIS-SENHAS-TEMPORARIAS.json'), JSON.stringify(credentials, null, 2))

// 2) Dados (ordem: expeditions → companies → visits → actions)
const insertAll = async (table, rows) => {
  if (!rows.length) return
  const { error } = await supa.from(table).insert(rows)
  if (error) { console.error(`insert ${table}`, error.message); throw error }
  console.log(`${table}: ${rows.length} inseridos`)
}
await insertAll('expeditions', dump.expeditions.map(d => remapExpedition(d, uidMap)))
await insertAll('companies', dump.companies.map(remapCompany))
await insertAll('visits', dump.visits.map(remapVisit))
await insertAll('actions', dump.actions.map(d => remapAction(d, uidMap)))

console.log('\nOK. Senhas temporárias em scripts/migrate/CREDENCIAIS-SENHAS-TEMPORARIAS.json')
process.exit(0)
```

- [ ] **Step 2: Ignorar o arquivo de credenciais**

Adicionar ao `.gitignore`:
```
scripts/migrate/CREDENCIAIS-SENHAS-TEMPORARIAS.json
```

- [ ] **Step 3: Rodar o import**

Run: `node scripts/migrate/import-supabase.mjs`
Expected: cria cada usuário, grava `uid-map.json` e `CREDENCIAIS-SENHAS-TEMPORARIAS.json`, e insere as 4 tabelas com as contagens.

- [ ] **Step 4: Validar contagens (Firestore vs Postgres)**

No SQL Editor do Supabase:
```sql
select 'profiles' t, count(*) from public.profiles
union all select 'expeditions', count(*) from public.expeditions
union all select 'companies', count(*) from public.companies
union all select 'visits', count(*) from public.visits
union all select 'actions', count(*) from public.actions;
```
Expected: bate com as contagens anotadas no export (Task 17, Step 3). Investigar qualquer divergência (ex.: userId órfão vira `user_id null` — esperado e aceitável).

- [ ] **Step 5: Commit (só o script)**

```bash
git add scripts/migrate/import-supabase.mjs .gitignore
git commit -m "feat(migrate): import no Supabase + senhas temporárias"
```

- [ ] **Step 6: Entregar as senhas ao Igor por canal seguro**

O arquivo `CREDENCIAIS-SENHAS-TEMPORARIAS.json` (não commitado) contém nome/e-mail/senha temporária de cada usuário. Entregar ao Igor por canal seguro para distribuição individual. Recomendar troca de senha após o primeiro acesso.

---

## GRUPO H — Cutover

### Task 19: Env vars na Vercel + deploy da branch

**Files:** (nenhum arquivo de código; configuração)

- [ ] **Step 1: Configurar env vars no painel Vercel** (Project → Settings → Environment Variables)

- `VITE_SUPABASE_URL` = `https://hsnwffhqqmtnxrwddbzr.supabase.co`
- `VITE_SUPABASE_ANON_KEY` = anon key
- `SUPABASE_SERVICE_ROLE_KEY` = service_role key (marcar como **sensível**; usada só pela função `api/admin-users`)
- Manter `RESEND_API_KEY` e `EMAIL_FROM` já existentes.

- [ ] **Step 2: Deploy de preview da branch**

Run: `git push -u origin <branch-da-migração>`
Expected: a Vercel gera um deploy de preview. Abrir a URL de preview.

- [ ] **Step 3: Smoke test no preview (ver Task 20) antes de mergear para produção.**

---

### Task 20: Aposentar Firebase + smoke test final + merge

**Files:**
- Delete: `src/lib/firebase.js`
- Modify: `package.json` (remover `firebase` das dependencies)

- [ ] **Step 1: Confirmar que nada mais importa firebase**

Run: `grep -rn "from 'firebase" src/ ; grep -rn "lib/firebase" src/`
Expected: nenhum resultado. (Se houver, corrigir antes de prosseguir.)

- [ ] **Step 2: Remover o client Firebase e a dependência**

```bash
git rm src/lib/firebase.js
npm uninstall firebase
```

- [ ] **Step 3: Build final**

Run: `npm run build && npx vitest run`
Expected: build passa; todos os testes passam.

- [ ] **Step 4: Smoke test manual (no preview) — marcar cada item**

- [ ] Login com uma senha temporária funciona; logout funciona.
- [ ] Dashboard carrega expedições/ações do usuário.
- [ ] Executivo vê só as próprias expedições; gerente vê todas (validar RLS com 2 contas).
- [ ] Criar expedição (com leads) grava expedição + empresas + visitas; gerente recebe e-mail.
- [ ] Aprovar/Devolver muda status e dispara e-mail ao executivo; Reenviar limpa o motivo.
- [ ] Iniciar viagem → registrar visita → fechar expedição (pós): status vira concluída, visitas/empresas atualizam, ações são geradas.
- [ ] Plano de Ação: concluir uma ação persiste.
- [ ] Empresas: cadastrar lead persiste.
- [ ] Upload de anexo numa visita funciona e a URL abre.
- [ ] Equipe: gerente cria membro **sem ser deslogado**; remover apaga a conta; executivo não vê os botões de admin.
- [ ] Realtime: abrir 2 abas; uma alteração aparece na outra sem refresh.

- [ ] **Step 5: Commit e merge para produção**

```bash
git add package.json package-lock.json
git commit -m "chore: aposenta Firebase (migração para Supabase concluída)"
git checkout main && git merge --no-ff <branch-da-migração>
git push origin main
```
Expected: deploy de produção na Vercel usando o Supabase. Distribuir as senhas temporárias (Task 18, Step 6) aos usuários.

---

## Fora de escopo (Fase 2)

Auditoria completa de bugs (ex.: Analytics conta status `'rejeitada'`/`'atrasada'` nunca persistidos; FileUpload não deleta do Storage ao remover anexo), região São Paulo/LGPD, normalização de jsonb, self-service de redefinição de senha, forçar troca no 1º login, README/docs de deploy.

---

## Notas de execução

- **Ordem crítica:** Task 17 (export) precisa acontecer **antes** de o TI bloquear o Google. Se possível, rodar o export logo (Grupo G Task 16-17) em paralelo ao desenvolvimento dos Grupos A-F.
- **Dependências entre tarefas:** Grupo B depende de A. Grupos C-F dependem de B. Grupo G Task 18 depende do schema (A) e das transformações (Task 16). Grupo H depende de tudo.
- **Segredos:** `service_role` e a service account do Firebase nunca vão para o git (cobertos pelo `.gitignore`) nem para o chat.
