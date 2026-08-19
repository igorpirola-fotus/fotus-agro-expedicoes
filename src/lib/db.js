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
