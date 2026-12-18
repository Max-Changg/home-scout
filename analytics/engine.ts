import { DatabaseSync } from 'node:sqlite'
import type { Home } from '../contract'
import { planSchema, type Plan } from './plan'

type Row = { group: string | null; value: number; id?: string }

function observation(home: Home, metric: Plan['metric']) {
  if (!metric) return 1
  if (metric === 'pricePerSqft')
    return home.price != null && home.sqft != null && home.sqft > 0 ? home.price / home.sqft : null
  return home[metric]
}

// Only fixed SQL fragments reach SQLite. IDs, measurements, labels and cutoffs are bound as data.
export function analyze(homes: Home[], plan: Plan) {
  const { metric, operation, groupBy, direction, percentile, limit } = planSchema.parse(plan)
  const data = []
  for (const home of homes) {
    const group = groupBy === 'saleYear' ? home.date.slice(0, 4) : groupBy ? home[groupBy] : null
    const value = observation(home, metric)
    if ((groupBy && !group) || value == null || !Number.isFinite(value)) continue
    data.push([home.id, group, value])
  }
  const source = `WITH sales AS (
    SELECT value ->> 0 AS id, value ->> 1 AS bucket, value ->> 2 AS x FROM json_each(?)
  )`
  const ordered = `, ordered AS (
    SELECT *, row_number() OVER (PARTITION BY bucket ORDER BY x ${direction === 'desc' ? 'DESC' : 'ASC'}, id) AS pos,
      count(*) OVER (PARTITION BY bucket) AS n FROM sales
  )`
  const args: (string | number)[] = [JSON.stringify(data)]
  let query: string
  if (operation === 'rank') {
    query =
      ordered + ' SELECT bucket AS "group", x AS value, id FROM ordered WHERE pos <= ? ORDER BY bucket, pos'
    args.push(limit ?? 1)
  } else if (operation === 'percentile') {
    // Nearest rank, with the minimum at the zeroth percentile.
    query =
      ordered +
      ` SELECT bucket AS "group", x AS value FROM ordered
      WHERE (pos = 1 OR (pos - 1) * 100 < n * ?) AND pos * 100 >= n * ? ORDER BY bucket`
    args.push(percentile!, percentile!)
  } else if (operation === 'median') {
    query =
      ordered +
      ` SELECT bucket AS "group", avg(x) AS value FROM ordered
      WHERE pos IN ((n+1)/2, (n+2)/2) GROUP BY bucket ORDER BY bucket`
  } else {
    const fn = { count: 'count', mean: 'avg', sum: 'sum', max: 'max', min: 'min' }[operation]
    query = ` SELECT bucket AS "group", ${fn}(x) AS value FROM sales GROUP BY bucket ORDER BY bucket`
  }
  const db = new DatabaseSync(':memory:')
  try {
    db.exec('PRAGMA query_only = ON; PRAGMA temp_store = MEMORY')
    const rows = db.prepare(source + query).all(...args) as Row[]
    if (!groupBy && operation === 'count' && !rows.length) rows.push({ group: null, value: 0 })
    return { rows, measured: data.length }
  } finally {
    db.close()
  }
}
