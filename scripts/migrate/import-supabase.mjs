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
