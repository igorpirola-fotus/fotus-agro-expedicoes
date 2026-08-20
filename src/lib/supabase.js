import { createClient } from '@supabase/supabase-js'

// Normaliza valores vindos de env vars: remove espaços e aspas acidentais.
const clean = (v) => (v ?? '').toString().trim().replace(/^["']+|["']+$/g, '')

let url = clean(import.meta.env.VITE_SUPABASE_URL)
const anonKey = clean(import.meta.env.VITE_SUPABASE_ANON_KEY)

// Tolera URL sem protocolo (ex.: "abc.supabase.co") — prefixa https:// automaticamente.
if (url && !/^https?:\/\//i.test(url)) url = 'https://' + url

if (!url || !anonKey) {
  console.error('[supabase] VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY ausentes')
}

// Fallbacks só evitam o throw de import quando as env vars faltam (ex.: testes puros).
// Em uso real as chaves reais vêm do .env.local / Vercel; sem elas as queries falham (esperado).
export const supabase = createClient(
  url || 'https://placeholder.supabase.co',
  anonKey || 'placeholder-anon-key',
  { auth: { persistSession: true, autoRefreshToken: true } },
)

// Bucket de anexos (uploads de visitas)
export const STORAGE_BUCKET = 'visitas'
