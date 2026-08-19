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
