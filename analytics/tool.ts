import { readFileSync } from 'node:fs'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { Buyer } from '../search/memory'
import { analysisScope, input } from '../session'
import type { Home } from '../contract'
import { outsideCoverage } from '../coverage'
import { analyze } from './engine'
import { planSchema } from './plan'

const semantics = readFileSync(new URL('./homes.yaml', import.meta.url), 'utf8')
const schema = z
  .object({
    searchId: input.shape.searchId,
    revision: input.shape.revision,
    criteria: input.shape.criteria,
    scope: z
      .enum(['results', 'saved'])
      .optional()
      .describe('Defaults to all matching sales. Use saved only for a shortlist, even in saved mode.'),
    plan: planSchema,
  })
  .strict()

export function registerAnalytics(
  server: McpServer,
  homes: Home[],
  account?: (meta?: Record<string, unknown>) => Buyer | undefined,
  security?: Record<string, unknown>,
) {
  server.registerTool(
    'analyze_homes',
    {
      title: 'Analyze a group of historical sales',
      description:
        'Use for custom calculations, rankings and grouped comparisons across all confirmed results, not only the page. ' +
        'For a follow-up supply searchId and revision together, without criteria. Call home_search first to change filters. ' +
        'For standalone analysis give the complete criteria. Ask if the metric is ambiguous. Explain sample size and exclusions.\n' +
        semantics,
      inputSchema: schema,
      _meta: security,
      annotations: { readOnlyHint: true, openWorldHint: false, destructiveHint: false, idempotentHint: true },
    },
    async ({ plan, scope = 'results', ...filters }, extra) => {
      if (scope === 'saved' && !filters.searchId)
        throw Error('Provide a current search to analyze saved sales.')
      const result = analysisScope(homes, filters, account?.(extra._meta))
      if (outsideCoverage(result.criteria).length) throw Error('Requested area outside historical coverage.')
      const matches = scope === 'saved' ? result.saved : result.matches
      const sales = matches
        .filter((m) => !m.conflicts.length && !m.unknown.length && m.home.priceType === 'sold')
        .map((m) => m.home)
      const { rows, measured } = analyze(sales, plan)
      const byId = new Map(sales.map((h) => [h.id, h]))
      const report = {
        scope,
        plan,
        confirmedSales: sales.length,
        excludedUnverifiedOrConflicting: matches.length - sales.length,
        measured,
        missingMeasurements: sales.length - measured,
        rows: rows.map((row) => {
          if (!row.id) return row
          const { address, city, date, source, price, sqft } = byId.get(row.id)!
          return { ...row, address, city, date, source, price, sqft }
        }),
      }
      return {
        structuredContent: report,
        content: [
          {
            type: 'text' as const,
            text:
              'Historical sales only. Current availability unknown. Distances are straight-line. ' +
              (rows.length
                ? 'Use the structured data and report the scope and sample size.'
                : 'No qualifying measurements. Do not assume zero.'),
          },
        ],
      }
    },
  )
}
