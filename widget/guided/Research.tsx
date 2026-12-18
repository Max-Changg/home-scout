import { Button } from '@openai/apps-sdk-ui/components/Button'
import { useEffect, useRef, useState } from 'react'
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
  expanded = false,
}: {
  result: Result
  home: Home
  send: (action: Action) => void
  expanded?: boolean
}) {
  const [view, setView] = useState<'areas' | 'comps' | 'checks'>()
  const { comps } = result
  const heading = useRef<HTMLHeadingElement>(null)
  const difference = comps?.length
    ? Math.round(comps.reduce((sum, c) => sum - c.difference, 0) / comps.length)
    : null
  useEffect(() => {
    if (result.state.focusComps) heading.current?.scrollIntoView({ block: 'nearest' })
  }, [result.state.focusComps])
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
        {!expanded && (
          <Button
            color="primary"
            size="md"
            variant={view === 'comps' ? 'solid' : 'outline'}
            aria-expanded={view === 'comps'}
            onClick={() => setView(view === 'comps' ? undefined : 'comps')}
          >
            Compare sales
          </Button>
        )}
        <Button
          color="primary"
          size="md"
          variant={view === 'areas' ? 'solid' : 'outline'}
          aria-expanded={view === 'areas'}
          onClick={() => setView(view === 'areas' ? undefined : 'areas')}
        >
          Area prices
        </Button>
        {!expanded && !!result.checklist?.length && (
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
      {(expanded || view === 'comps') && (
        <>
          <h3 ref={heading}>Comparable sales</h3>
          {difference != null && comps && (
            <>
              <p>
                This home sold for{' '}
                {difference === 0
                  ? 'the same price as'
                  : currency.format(Math.abs(difference)) +
                    (difference > 0 ? ' more than' : ' less than')}{' '}
                {comps.length === 1
                  ? 'one comparable sale'
                  : 'the average of ' + comps.length + ' similar sales'}
                .
              </p>
              <p className="muted">
                Same property type within 3 miles and 25% of floor area, sold in the prior year. These sales
                don’t establish current value.
              </p>
            </>
          )}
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
