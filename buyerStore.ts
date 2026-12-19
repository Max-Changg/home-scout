import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { input } from './session'
import { areaSearch, type Buyer } from './search/memory'

const record = z.object({
  saved: z.array(z.string()),
  areas: z.array(z.object({ city: z.string(), filters: input.shape.criteria.unwrap() })),
})

// One small document per OAuth subject. Read immediately before each synchronous search
// so edits from other conversations are included even when an old card is reopened.
export function buyerStore(path: string) {
  const db = new DatabaseSync(path)
  db.exec('CREATE TABLE IF NOT EXISTS scout_memory (owner TEXT PRIMARY KEY, data TEXT NOT NULL)')
  const read = db.prepare('SELECT data FROM scout_memory WHERE owner=?')
  const write = db.prepare(
    'INSERT INTO scout_memory VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET data=excluded.data',
  )
  return {
    close: () => db.close(),
    forBuyer(owner: string): Buyer {
      const row = read.get(owner)
      const data = row ? record.parse(JSON.parse(String(row.data))) : { saved: [], areas: [] }
      const buyer: Buyer = {
        owner,
        saved: data.saved,
        areas: data.areas.flatMap((a) => areaSearch({ ...a.filters, cities: [a.city] }) ?? []),
        commit(changes) {
          const next = { saved: changes.saved ?? buyer.saved, areas: changes.areas ?? buyer.areas }
          write.run(owner, JSON.stringify(next))
          Object.assign(buyer, next)
        },
      }
      return buyer
    },
  }
}
