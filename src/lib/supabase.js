import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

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
