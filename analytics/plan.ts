import { z } from 'zod'

export const planSchema = z
  .object({
    operation: z.enum(['count', 'mean', 'median', 'sum', 'min', 'max', 'percentile', 'rank']),
    metric: z.enum(['price', 'sqft', 'pricePerSqft', 'beds', 'baths', 'year', 'freewayMiles']).optional(),
    groupBy: z.enum(['city', 'type', 'saleYear']).optional(),
    direction: z.enum(['asc', 'desc']).optional(),
    limit: z.number().int().min(1).max(12).optional(),
    percentile: z.number().min(0).max(100).optional(),
  })
  .strict()
  .superRefine((p, ctx) => {
    const error = (message: string) => ctx.addIssue({ code: 'custom', message })
    if (p.operation !== 'count' && !p.metric) error('Choose a metric.')
    if (p.operation === 'count' && p.metric) error('Count includes all sales. Omit metric.')
    if (p.operation !== 'rank' && (p.direction || p.limit)) error('Only rank accepts direction or limit.')
    if ((p.operation === 'percentile') !== (p.percentile !== undefined))
      error('Only percentile requires a percentile from 0 through 100.')
  })

export type Plan = z.infer<typeof planSchema>
