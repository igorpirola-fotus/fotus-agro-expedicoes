import { initializeApp, cert } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const __dir = dirname(fileURLToPath(import.meta.url))
const svc = JSON.parse(readFileSync(join(__dir, 'firebase-service-account.json'), 'utf8'))
initializeApp({ credential: cert(svc) })
const db = getFirestore()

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
