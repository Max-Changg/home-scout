import { z } from 'zod'
import { isDeepStrictEqual } from 'node:util'
import { planSchema, type Plan } from '../analytics/plan'
import { analyze } from '../analytics/engine'
import { sales, type Case } from './cases'

const reply = z.strictObject({
  status: z.enum(['ok', 'unsupported', 'needs_clarification']),
  plan: planSchema.nullable(),
})

function canonical(plan: Plan) {
  return plan.operation === 'rank' ? { direction: 'asc', limit: 1, ...plan } : plan
}

export function score(c: Case, answer: unknown) {
  const parsed = reply.safeParse(answer)
  if (!parsed.success) return 'invalid_plan'
  const { status, plan } = parsed.data
  if ((status === 'ok') !== !!plan) return 'invalid_plan'
  if (!plan || !c.plan) return status === c.expected ? 'pass' : 'wrong_status'
  try {
    const { rows } = analyze(sales, plan)
    const match =
      rows.length === c.expected.length &&
      c.expected.every(
        (row, i) =>
          row.group === rows[i].group && row.id === rows[i].id && Math.abs(row.value - rows[i].value) < 1e-8,
      )
    if (!match) return 'wrong_result'
    return isDeepStrictEqual(canonical(plan), canonical(c.plan)) ? 'pass' : 'coincidental_result'
  } catch {
    return 'execution_error'
  }
}
