import { describe, it, expect } from 'vitest'
import { rowToExpedition, expeditionToRow, rowToVisit, rowToCompany, rowToAction } from './db.js'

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
