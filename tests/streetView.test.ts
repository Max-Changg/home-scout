import { expect, it, vi } from 'vitest'
import { aim, lookup } from '../streetView'

const home = { lat: 37, lng: -122 }
it('faces the property from the camera, rejecting distant or ambiguous locations', () => {
  expect(aim(home, { lat: 37, lng: -122.0002 })).toBe(90)
  expect(aim(home, { lat: 37.0002, lng: -122 })).toBe(180)
  expect(aim(home, home)).toBeNull()
  expect(aim(home, { lat: 37.001, lng: -122 })).toBeNull()
})

it('replaces expired panoramas using only outdoor metadata', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ status: 'ZERO_RESULTS' }))
    .mockResolvedValueOnce(
      Response.json({ status: 'OK', pano_id: 'new', location: { lat: 37, lng: -121.9998 } }),
    )
  vi.stubGlobal('fetch', fetch)
  try {
    expect(await lookup(home, 'test', 'expired')).toMatchObject({ heading: 270, pano: 'new' })
    expect(fetch.mock.calls[1][0]).toContain('/streetview/metadata?')
    expect(fetch.mock.calls[1][0]).toContain('source=outdoor')
  } finally {
    vi.unstubAllGlobals()
  }
})
