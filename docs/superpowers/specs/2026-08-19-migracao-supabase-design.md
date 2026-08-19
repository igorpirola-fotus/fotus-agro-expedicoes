# Design — Migração Firebase → Supabase (Fotus Agro Expedições)

**Data:** 2026-08-19
**Autor:** Igor Pirola + Claude
**Status:** Aprovado para planejamento

---

## 1. Contexto e objetivo

O app **Fotus Agro - Controlador de Expedições** (React + Vite + Firebase, deploy Vercel) roda em produção. O TI da Fotus vai **bloquear o acesso a ferramentas do Google**, o que inviabiliza o Firebase (Auth + Firestore + Storage).

**Objetivo:** migrar todo o backend para **Supabase** (já provisionado — projeto `hsnwffhqqmtnxrwddbzr`, "Agro - Expedições") **antes do bloqueio**, preservando todos os dados de produção, e corrigir de brinde os bugs críticos que vivem no código reescrito.

**Restrições:**
- **Prazo apertado** — prioridade é cortar do Google; auditoria ampla fica para depois.
- **Migrar tudo** — expedições, visitas, empresas, ações e usuários reais não podem ser perdidos.
- Manter o mesmo comportamento e UX do app atual (sem novas features nesta fase).

**Não-objetivos (Fase 2):** auditoria completa de bugs, mudança de região (LGPD → São Paulo), normalização do schema, fluxo self-service de redefinição de senha, forçar troca de senha no primeiro acesso.

---

## 2. Arquitetura alvo

Substituição peça a peça:

| Hoje (Firebase/Google) | Alvo (Supabase) |
|---|---|
| Firebase Auth (e-mail/senha) | **Supabase Auth** (e-mail/senha) |
| Firestore (coleções raiz) | **Postgres** (tabelas relacionais) |
| `onSnapshot` (realtime) | **Supabase Realtime** (4 subscriptions) |
| Firebase Storage | **Supabase Storage** (bucket) |
| Regras abertas (risco) | **Row Level Security (RLS)** no Postgres |
| `api/send-email.js` (Resend) | **inalterado** (não é Google) |

- **Hospedagem:** Supabase Cloud, free tier, região West US (Oregon). Supabase é open-source e self-hostável — se o TI depois exigir tudo interno, migra-se para on-premise sem trocar de tecnologia.
- **Cliente Supabase:** novo `src/lib/supabase.js` exporta `supabase` (createClient com URL + anon key). Substitui `src/lib/firebase.js`.

---

## 3. Modelo de dados (Postgres)

Firestore é schemaless; o schema Postgres é derivado do uso atual no código + de uma amostra do export.

**Decisão-chave (pragmática, dado o prazo):** estruturas aninhadas (ex.: `costs`, `routes/trechos`) são mapeadas para colunas **`jsonb`** em vez de tabelas normalizadas. Isso minimiza a reescrita — os componentes continuam lendo `expedition.costs.voos`, `expedition.routes[i]`, etc. — e a segurança vem da RLS, não da forma do dado. Normalização fica para a Fase 2, se necessário.

**Tabelas:**

| Tabela | Origem (Firestore) | PK | Observações |
|---|---|---|---|
| `profiles` | `users` | `id uuid` (= `auth.users.id`) | `name`, `email`, `role` (`executivo`/`gerente`), `ativo bool` |
| `expeditions` | `expeditions` | `id text` (preserva ID do Firestore) | `owner_id uuid` → profiles, `status`, `created_at`, `costs jsonb`, `routes jsonb`, demais campos escalares |
| `visits` | `visits` | `id text` | `expedition_id text` → expeditions |
| `companies` | `companies` | `id text` | leads/empresas |
| `actions` | `actions` | `id text` | `expedition_id text` → expeditions |

**Preservação de IDs e relacionamentos:**
- IDs de documentos do Firestore são mantidos como PKs `text` para preservar as referências existentes (`expeditionId`, etc.).
- **Exceção:** os UIDs de usuário mudam (o Supabase Auth gera UUIDs novos). Por isso o processo de migração constrói um mapa `firebase_uid → supabase_uuid` e reescreve as referências de dono (`owner_id`, campos de responsável) durante o import.

---

## 4. Segurança — Row Level Security (resolve o gap do C-Level)

Com RLS, o controle de acesso é **server-side no Postgres** — o papel do usuário deixa de ser burlável pelo client (hoje qualquer um poderia editar o próprio doc `users` e virar gerente se as regras estiverem abertas).

Políticas (finalizadas na implementação):
- **`profiles`:** usuário lê o próprio perfil; gerente lê todos. **Nenhum usuário pode alterar o próprio `role`** — mudança de papel só via função server-side (service_role). RLS bloqueia `UPDATE` de `role` pelo client.
- **`expeditions`:** executivo lê/escreve as próprias (`owner_id = auth.uid()`); gerente lê todas e pode aprovar/devolver (update de `status`).
- **`visits` / `actions`:** acesso derivado da posse da expedição-pai.
- **`companies`:** leitura para todo autenticado; escrita conforme papel.
- **Storage:** bucket com política de acesso apenas a usuários autenticados; validação de upload (ver §6).

---

## 5. Autenticação e gestão de usuários

- **Login:** `LoginScreen` troca `signInWithEmailAndPassword` → `supabase.auth.signInWithPassword`. Mesma UX.
- **Sessão:** `App.jsx` troca `onAuthStateChanged` → `supabase.auth.onAuthStateChange`; perfil carregado de `profiles` em vez de `users`.
- **Gestão de usuários (aba Equipe):** operações de admin (criar, deletar, mudar papel, definir senha) passam a rodar numa **função serverless Vercel `api/admin-users.js`** usando a **service_role key** (server-side), espelhando o padrão de `api/send-email.js`. Isso:
  - 🐛 Corrige o bug de o gerente ser deslogado ao criar membro (não há mais `createUser` no client).
  - 🐛 Permite **deletar/desativar a conta de verdade** (o client SDK não conseguia).
  - 🔐 Centraliza a atribuição de papel no servidor.

**Senhas na virada (decisão: temporárias manuais):**
- O Firebase guarda hashes (scrypt) **incompatíveis** com o Supabase — as senhas atuais não migram.
- A migração cria cada usuário no Supabase Auth com uma **senha temporária forte gerada por usuário**.
- A lista `nome / e-mail / senha temporária` é entregue ao Igor por canal seguro (não commitada, não em canal público) para distribuição.
- Recomendação aos usuários: trocar a senha após o primeiro acesso. (Fluxo forçado de troca no 1º login = nicety de Fase 2.)

---

## 6. Storage (uploads)

- Bucket Supabase (ex.: `expedicao-fotus-agro`) substitui o Firebase Storage.
- `src/components/ui/FileUpload.jsx` troca `uploadBytes`/`getDownloadURL` pela API `supabase.storage`.
- **Mantém** a compressão de imagem client-side já existente.
- Adiciona validação básica no upload (whitelist de tipo/extensão, limite de tamanho) — gap apontado pelo C-Level, barato de incluir aqui.

---

## 7. Realtime

O app carrega as 4 coleções via `onSnapshot` e filtra em memória (volume pequeno). Mantém-se essa abordagem, trocando a fonte:
- 4 subscriptions do Supabase Realtime (`expeditions`, `visits`, `companies`, `actions`), com realtime habilitado nessas tabelas.
- Com RLS, cada subscription já devolve **apenas o que o usuário pode ver** — mais limpo que o filtro client-side atual.

---

## 8. Processo de migração de dados (one-time, antes do bloqueio)

1. **Export do Firestore** — script Node com credencial admin do Firebase (uso único, antes do Google ser bloqueado) exporta as 5 coleções para JSON.
2. **Transformação** — normaliza timestamps, monta o mapa `firebase_uid → supabase_uuid`, reescreve referências de dono.
3. **Criação de usuários** — via `api/admin-users` / Admin API: cria contas Auth com senha temporária + insere linhas em `profiles`.
4. **Import** — insere expedições, visitas, empresas e ações no Postgres preservando IDs e FKs.
5. **Validação** — conferência de contagem por tabela (Firestore vs Postgres) e smoke test de cada view.

---

## 9. Superfície de reescrita

14 arquivos tocam o Firebase (~78 chamadas):

- **Infra:** `src/lib/firebase.js` → `src/lib/supabase.js`; `src/lib/notifications.js` (revisar).
- **Núcleo:** `src/App.jsx` (auth + 4 listeners), `src/components/LoginScreen.jsx`, `src/components/Equipe.jsx`.
- **Dados:** `ExpeditionList`, `ExpeditionDetail`, `CompanyList`, `ActionPlanGlobal` e os modais `CreateExpeditionModal`, `PostExpeditionModal`, `ActionFormModal`, `VisitDetailModal`.
- **Storage:** `src/components/ui/FileUpload.jsx`.
- **Serverless:** novo `api/admin-users.js`; `api/send-email.js` inalterado.

---

## 10. Bugs corrigidos na Fase 1 (críticos, no código reescrito)

1. **Gerente deslogado ao criar membro** — eliminado (criação agora é server-side).
2. **"Remover" não removia a conta Auth** — agora delete/desativação real via `api/admin-users`.
3. **Auto-elevação de papel** — impedida pela RLS.

Demais bugs → **Fase 2** (auditoria completa).

---

## 11. Segredos e variáveis de ambiente

- `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` → client (podem ir no build/Vercel; anon key não é secreta).
- `SUPABASE_SERVICE_ROLE_KEY` → **somente** env server-side na Vercel. Nunca no client, nunca em git, nunca colada em chat.
- `.gitignore`: incluir `.env` (hoje só cobre `.env.local`).
- Remover os fallbacks hardcoded de config do Firebase ao aposentar `firebase.js`.

---

## 12. Cutover e rollback

- Trabalho numa branch; app testado contra o Supabase antes do deploy.
- **Cutover:** deploy da branch + set das env vars na Vercel + distribuição das senhas temporárias.
- **Rollback:** manter o projeto Firebase vivo (read-only) e o commit atual tagueado até a confiança total; reverter = redeploy do commit anterior.

---

## 13. Testes

- Mantém Vitest. Testes unitários para o script de transformação da migração.
- Smoke test manual de cada view (dashboard, expedições + detalhe, plano de ação, empresas, analytics, equipe) e do fluxo aprovar/devolver.
- Conferência de contagem por tabela pós-import.

---

## 14. Faseamento

**Fase 1 — Cortar do Google (urgente):** schema + RLS → export/transform/import → usuários + senhas → reescrita da camada de dados nos 14 arquivos → correção dos 3 bugs críticos → testes → cutover.

**Fase 2 — Depois do corte:** auditoria completa de bugs, região São Paulo/LGPD, normalização de schema (se necessário), self-service de senha, README/docs.
