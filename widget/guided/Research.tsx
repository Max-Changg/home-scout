import { Button } from '@openai/apps-sdk-ui/components/Button'
import { useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import type { Action, Home, Result } from '../../contract'

const currency = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
})

export function Research({
  result,
  home,
  send,
}: {
  result: Result
  home: Home
  send: (action: Action) => void
}) {
  const [view, setView] = useState<'areas' | 'comps'>()
  const { areas, comps } = result
  return (
    <div className="research">
      <div className="choices">
        <Button
          color="primary"
          size="md"
          variant="outline"
          onClick={() =>
            send({ type: result.state.temporary ? 'explore' : 'refine', criteria: { similarTo: home.id } })
          }
        >
          Find similar
        </Button>
        <Button
          color="primary"
          size="md"
          variant={view === 'comps' ? 'solid' : 'outline'}
          aria-expanded={view === 'comps'}
          onClick={() => setView(view === 'comps' ? undefined : 'comps')}
        >
          Compare sales
        </Button>
        <Button
          color="primary"
          size="md"
          variant={view === 'areas' ? 'solid' : 'outline'}
          aria-expanded={view === 'areas'}
          onClick={() => setView(view === 'areas' ? undefined : 'areas')}
        >
          Area prices
        </Button>
      </div>
      {view === 'areas' && (
        <>
          <h3>Median sale price by city</h3>
          <p className="muted">Based on this search. Pick a city to explore it temporarily.</p>
          {areas?.length ? (
            areas.map((area) => (
              <button
                className="between evidence-row"
                key={area.city}
                onClick={() => send({ type: 'explore', criteria: { cities: [area.city] } })}
              >
                <span>
                  {area.city}
                  <small>
                    {area.count.toLocaleString()} {area.count === 1 ? 'sale' : 'sales'}
                    {area.medianSqft != null
                      ? ' · ' + area.medianSqft.toLocaleString('en-US') + ' ft² median'
                      : ''}
                  </small>
                </span>
                <strong>{area.medianPrice === null ? 'Unknown' : currency.format(area.medianPrice)}</strong>
              </button>
            ))
          ) : (
            <p>No area sales to compare yet.</p>
          )}
        </>
      )}
      {view === 'comps' && (
        <>
          <h3>Comparable sales</h3>
          <p className="muted">Differences use this home’s recorded sale price.</p>
          {comps?.length ? (
            comps.map((comp) => (
              <a
                key={comp.home.id}
                className="between evidence-row"
                href={comp.home.source}
                target="_blank"
                rel="noreferrer"
              >
                <span>
                  {comp.home.address} <ArrowUpRight size={14} />
                  <small>
                    {comp.home.date} · {comp.miles.toFixed(2)} mi away
                  </small>
                </span>
                <span>
                  {comp.home.price !== null && <strong>{currency.format(comp.home.price)}</strong>}
                  <small>
                    {comp.difference === 0
                      ? 'Same price'
                      : currency.format(Math.abs(comp.difference)) +
                        (comp.difference > 0 ? ' more' : ' less')}
                  </small>
                </span>
              </a>
            ))
          ) : (
            <p>No comparable sales in this sample.</p>
          )}
        </>
      )}
    </div>
  )
}
