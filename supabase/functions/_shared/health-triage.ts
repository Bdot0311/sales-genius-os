// Decides which daily health-check failures are real incidents.
// A handful of gateway blips (502/503/504 or no reply) in six hours is
// normal platform noise that the next scheduled run retries on its own; it
// must not open a customer-facing incident.
export interface HealthCheck {
  id?: string
  label?: string
  detail?: string
  status?: string
}

export const TRANSIENT_CODES = new Set(['502', '503', '504', 'no reply'])
export const TRANSIENT_TOLERANCE = 5

export function isTransientCallBlip(check: HealthCheck): boolean {
  if (check.id !== 'cron_http_failures' || check.status !== 'fail') return false
  const tail = String(check.detail ?? '').split('--')[1]
  if (!tail) return false
  let total = 0
  for (const part of tail.split(',')) {
    const m = part.trim().match(/^(.+):\s*(\d+)$/)
    if (!m) return false
    if (!TRANSIENT_CODES.has(m[1].trim())) return false
    total += Number(m[2])
  }
  return total > 0 && total <= TRANSIENT_TOLERANCE
}

export function realFailures(checks: HealthCheck[]): HealthCheck[] {
  return checks.filter((c) => c.status === 'fail' && !isTransientCallBlip(c))
}
