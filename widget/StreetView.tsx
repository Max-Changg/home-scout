import { useRef, useState } from 'react'
import { Button } from '@openai/apps-sdk-ui/components/Button'
import { PersonStanding } from 'lucide-react'
import type { Home } from '../contract'

type View = { url: string; date?: string; distanceMeters?: number } | { error: string; unavailable?: boolean }
export type LoadView = (id: string) => Promise<View>

export function StreetView({ home, load }: { home: Home; load: LoadView }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [view, setView] = useState<View>()
  const [loading, setLoading] = useState(false)

  async function open() {
    setLoading(true)
    try {
      const result = await load(home.id)
      if ('url' in result) {
        if (!result.url.startsWith('https://www.google.com/maps/embed/v1/streetview?')) throw Error()
        dialog.current?.showModal()
      }
      setView(result)
    } catch {
      setView({ error: 'Street View could not load. Try again later.' })
    } finally {
      setLoading(false)
    }
  }

  if (view && 'error' in view && view.unavailable)
    return (
      <span role="status" className="muted">
        {view.error}
      </span>
    )

  return (
    <>
      <Button color="secondary" variant="outline" disabled={loading} onClick={open} aria-haspopup="dialog">
        <PersonStanding size={17} /> {loading ? 'Checking coverage…' : 'Street View'}
      </Button>
      {view && 'error' in view && (
        <p role="status" className="muted">
          {view.error}
        </p>
      )}
      <dialog
        ref={dialog}
        className="street-view"
        aria-label="Street View"
        onClose={() => setView(undefined)}
      >
        {view && 'url' in view && (
          <>
            <div className="between">
              <strong>
                {home.address}, {home.city}
              </strong>
              <Button color="secondary" variant="outline" onClick={() => dialog.current?.close()}>
                Close
              </Button>
            </div>
            <iframe
              title={'Street View near ' + home.address}
              src={view.url}
              referrerPolicy="strict-origin-when-cross-origin"
            />
            <div className="muted">
              Nearby street view{view.distanceMeters != null && ' · ' + view.distanceMeters + ' m away'}
              {view.date && ' · ' + view.date}. The exact home may be out of view.
            </div>
          </>
        )}
      </dialog>
    </>
  )
}
