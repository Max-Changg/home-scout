import { expect, it, vi } from 'vitest'
import { aim, lookup } from '../streetView'

const home = { lat: 37, lng: -122 }
it('faces the property from the camera, rejecting distant or ambiguous locations', () => {
  expect(aim(home, { lat: 37, lng: -122.0002 })?.heading).toBe(90)
  expect(aim(home, { lat: 37.0002, lng: -122 })?.heading).toBe(180)
  expect(aim(home, { lat: 37.002, lng: -122 }, 150)).toBeNull()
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
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch.mock.calls[1][0]).toContain('/streetview/metadata?')
    expect(fetch.mock.calls[1][0]).toContain('source=outdoor')
  } finally {
    vi.unstubAllGlobals()
  }
})

it('widens a coverage miss once and reports the distance to the outdoor camera', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ status: 'ZERO_RESULTS' }))
    .mockResolvedValueOnce(
      Response.json({ status: 'OK', pano_id: 'far', location: { lat: 37.001, lng: -122 } }),
    )
  vi.stubGlobal('fetch', request)
  try {
    expect(await lookup(home, 'test')).toMatchObject({ heading: 180, pano: 'far', distanceMeters: 111 })
    expect(request.mock.calls.map(([url]) => new URL(url).searchParams.get('radius'))).toEqual(['50', '150'])
    expect(request.mock.calls[1][0]).toContain('source=outdoor')
  } finally {
    vi.unstubAllGlobals()
  }
})

it('ends the search after two misses and does not retry provider failures', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ status: 'ZERO_RESULTS' }))
    .mockResolvedValueOnce(Response.json({ status: 'NOT_FOUND' }))
    .mockResolvedValueOnce(Response.json({ status: 'REQUEST_DENIED' }))
  vi.stubGlobal('fetch', request)
  try {
    expect(await lookup(home, 'test')).toBeNull()
    expect(request).toHaveBeenCalledTimes(2)
    await expect(lookup(home, 'test')).rejects.toThrow('REQUEST_DENIED')
    expect(request).toHaveBeenCalledTimes(3)
  } finally {
    vi.unstubAllGlobals()
  }
})
