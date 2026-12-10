import { describe, it, expect } from 'vitest'
import { realFailures } from '../../supabase/functions/_shared/health-triage'

const call = (detail: string) => ({ id: 'cron_http_failures', status: 'fail', detail })

describe('health triage', () => {
  it('ignores a couple of 503 blips', () => {
    expect(realFailures([call('2 background calls were refused or failed -- 503: 2')])).toHaveLength(0)
  })
  it('keeps auth rejections as real failures', () => {
    expect(realFailures([call('1 background calls were refused or failed -- 401: 1')])).toHaveLength(1)
  })
  it('keeps many transient failures as real', () => {
    expect(realFailures([call('9 background calls were refused or failed -- 503: 9')])).toHaveLength(1)
  })
  it('keeps other failing checks', () => {
    expect(realFailures([{ id: 'cron_missing', status: 'fail', detail: 'x' }])).toHaveLength(1)
  })
})
