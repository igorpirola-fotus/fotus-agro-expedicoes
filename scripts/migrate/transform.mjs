export const tsToIso = (v) => {
  if (v && typeof v === 'object') {
    // Firestore Timestamp serializa como {seconds,nanoseconds} ou {_seconds,_nanoseconds}
    const s = typeof v.seconds === 'number' ? v.seconds
      : typeof v._seconds === 'number' ? v._seconds : null
    if (s !== null) return new Date(s * 1000).toISOString()
  }
  return v ?? null
}

export const remapExpedition = (d, uidMap) => ({
  id: d.id,
  title: d.title ?? null, region: d.region ?? null,
  start_date: d.startDate ?? null, end_date: d.endDate ?? null,
  user_id: uidMap[d.userId] || null, user_name: d.userName ?? null,
  status: d.status ?? 'aguardando_aprovacao',
  costs: d.costs ?? null, routes: d.routes ?? null, totals: d.totals ?? null,
  total_companies: d.totalCompanies ?? null, rejection_reason: d.rejectionReason ?? null,
  post_report: d.postReport ?? null,
  created_at: tsToIso(d.createdAt), updated_at: tsToIso(d.updatedAt),
})

export const remapVisit = (d) => ({
  id: d.id, expedition_id: d.expeditionId ?? null, company_id: d.companyId ?? null,
  company_name: d.companyName ?? null, city: d.city ?? null, status: d.status ?? 'planejada',
  notes_pre: d.notesPre ?? null, notes_pos: d.notesPos ?? null, objective_met: d.objectiveMet ?? null,
  date: d.date ?? null, attachments: d.attachments ?? null, created_at: tsToIso(d.createdAt),
})

export const remapCompany = (d) => ({
  id: d.id, name: d.name ?? null, city: d.city ?? null, state: d.state ?? null, segment: d.segment ?? null,
  created_by_user_name: d.createdByUserName ?? null, last_visit_date: d.lastVisitDate ?? null,
  last_visit_outcome: d.lastVisitOutcome ?? null, last_visit_next_steps: d.lastVisitNextSteps ?? null,
  last_visit_user_name: d.lastVisitUserName ?? null, created_at: tsToIso(d.createdAt),
})

export const remapAction = (d, uidMap) => ({
  id: d.id, title: d.title ?? null, description: d.description ?? null, priority: d.priority ?? 'media',
  due_date: d.dueDate ?? null, company_id: d.companyId ?? null, company_name: d.companyName ?? null,
  status: d.status ?? 'aberta', responsible_id: uidMap[d.responsibleId] || null,
  expedition_id: d.expeditionId ?? null, created_at: tsToIso(d.createdAt),
})
