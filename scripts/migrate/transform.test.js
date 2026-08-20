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
