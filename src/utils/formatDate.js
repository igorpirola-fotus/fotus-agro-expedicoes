export function formatDate(dateString) {
  if (!dateString) return '-'
  const parts = String(dateString).split('-')
  if (parts.length !== 3 || parts.some(p => !p)) return dateString
  const [year, month, day] = parts
  return `${day}/${month}/${year}`
}

export function todayISO() {
  return new Date().toISOString().split('T')[0]
}

export function daysFromNow(days) {
  return new Date(Date.now() + 86400000 * days).toISOString().split('T')[0]
}

export function isOverdue(dateString) {
  if (!dateString) return false
  return dateString < todayISO()
}
