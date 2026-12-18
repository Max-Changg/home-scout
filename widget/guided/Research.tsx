import { Button } from '@openai/apps-sdk-ui/components/Button'
import { useState } from 'react'
import { AreaOverview } from './Decisions'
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
  const [view, setView] = useState<'areas' | 'comps' | 'checks'>()
  const { comps } = result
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
        {!!result.checklist?.length && (
          <Button
            color="primary"
            size="md"
            variant={view === 'checks' ? 'solid' : 'outline'}
            aria-expanded={view === 'checks'}
            onClick={() => setView(view === 'checks' ? undefined : 'checks')}
          >
            What to verify
          </Button>
        )}
      </div>
      {view === 'checks' && (
        <ul className="checks">
          {result.checklist?.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
      {view === 'areas' && <AreaOverview result={result} send={send} expanded />}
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
