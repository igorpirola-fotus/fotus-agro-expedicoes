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

// Usuários já existentes (email -> id) para tornar o import idempotente
const existing = {}
for (let page = 1; ; page++) {
  const { data, error } = await supa.auth.admin.listUsers({ page, perPage: 1000 })
  if (error) throw error
  data.users.forEach(u => { existing[(u.email || '').toLowerCase()] = u.id })
  if (data.users.length < 1000) break
}

// 1) Usuários → auth + profiles, construindo o mapa firebase_uid -> supabase_uuid
const uidMap = {}
const credentials = []
for (const u of dump.users) {
  const email = (u.email || '').toLowerCase()
  if (existing[email]) {
    uidMap[u.id] = existing[email]
    console.log('user existente', u.email, '→', existing[email])
  } else {
    const pwd = tempPassword()
    const { data, error } = await supa.auth.admin.createUser({ email: u.email, password: pwd, email_confirm: true })
    if (error) { console.error('createUser', u.email, error.message); continue }
    uidMap[u.id] = data.user.id
    credentials.push({ name: u.name || u.email, email: u.email, tempPassword: pwd })
    console.log('user criado', u.email, '→', data.user.id)
  }
  await supa.from('profiles').upsert({ id: uidMap[u.id], name: u.name || u.email, email: u.email, role: u.role || 'executivo', ativo: true })
}
writeFileSync(join(__dir, 'uid-map.json'), JSON.stringify(uidMap, null, 2))
// Só grava/atualiza o arquivo de senhas se houve novos usuários (preserva as senhas já geradas)
if (credentials.length) writeFileSync(join(__dir, 'CREDENCIAIS-SENHAS-TEMPORARIAS.json'), JSON.stringify(credentials, null, 2))

// 2) Dados (ordem: expeditions → companies → visits → actions). upsert = re-executável sem duplicar.
const upsertAll = async (table, rows) => {
  if (!rows.length) return
  const { error } = await supa.from(table).upsert(rows)
  if (error) { console.error(`upsert ${table}`, error.message); throw error }
  console.log(`${table}: ${rows.length} ok`)
}
await upsertAll('expeditions', dump.expeditions.map(d => remapExpedition(d, uidMap)))
await upsertAll('companies', dump.companies.map(remapCompany))
await upsertAll('visits', dump.visits.map(remapVisit))
await upsertAll('actions', dump.actions.map(d => remapAction(d, uidMap)))

console.log('\nOK. Senhas temporárias em scripts/migrate/CREDENCIAIS-SENHAS-TEMPORARIAS.json')
process.exit(0)
