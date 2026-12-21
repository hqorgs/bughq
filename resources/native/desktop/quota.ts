import type { BugUsageMeter } from '../bug-client'
import { formatCount } from '../../functions/bughq-issues'

export function quotaSummary(meter?: BugUsageMeter) {
  if (!meter || !Number.isFinite(meter.used))
    return { value: 'Unavailable', summary: 'No quota reported', pct: null }

  const { limit, used } = meter
  if (limit === null || !Number.isFinite(limit) || limit <= 0) {
    const value = formatCount(used)
    return { value, summary: meter.label + ' · ' + value, pct: null }
  }

  const value = formatCount(used) + ' / ' + formatCount(limit)
  const pct = Math.round(used / limit * 100)
  return { value, summary: pct + '% used · ' + value, pct }
}
