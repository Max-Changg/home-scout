import { test, expect } from 'vitest'
import { generateKeyPair, createLocalJWKSet, exportJWK, SignJWT } from 'jose'
import { guestVisits, memoryAuth } from '../memoryAuth'
import { handler } from '../server'
import { decodeSnapshot } from '../ingestion/snapshot'
import { readFileSync } from 'node:fs'

test('MCP memory requires a scoped token and never trusts account hints, public routes or another subject', async () => {
  const { privateKey, publicKey } = await generateKeyPair('RS256')
  const issuer = 'https://issuer.example',
    resource = 'https://homes.example/mcp'
  const auth = memoryAuth(
    issuer,
    resource,
    createLocalJWKSet({ keys: [await exportJWK(publicKey)] }),
    ':memory:',
  )
  try {
    const run = handler(
      decodeSnapshot(JSON.parse(readFileSync('ingestion/homes.json', 'utf8'))),
      '',
      {},
      auth,
    )
    const sign = (subject: string, scope = 'scout:memory', aud = resource, exp = '5m') =>
      new SignJWT({ scope })
        .setProtectedHeader({ alg: 'RS256' })
        .setIssuer(issuer)
        .setAudience(aud)
        .setExpirationTime(exp)
        .setSubject(subject)
        .sign(privateKey)
    const alice = await sign('alice')
    const bob = await sign('bob')
    const request = (token?: string, name?: string, args: object = {}, session = 'initial') =>
      run(
        new Request(resource, {
          method: 'POST',
          headers: {
            accept: 'text/event-stream, application/json',
            'content-type': 'application/json',
            ...(token ? { authorization: 'Bearer ' + token } : {}),
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: name ? 'tools/call' : 'tools/list',
            params: name
              ? { name, arguments: args, _meta: { 'openai/subject': 'alice', 'openai/session': session } }
              : {},
          }),
        }),
      )
    async function call(token?: string, name?: string, args?: object, session?: string) {
      const response = await request(token, name, args, session)
      expect(response.status).toBe(200)
      return (await response.json()).result
    }
    const metadata = await run(new Request('https://homes.example/.well-known/oauth-protected-resource/mcp'))
    expect(await metadata.json()).toMatchObject({ resource, authorization_servers: [issuer] })
    const { tools } = await call()
    expect(tools.find((t: { name: string }) => t.name === 'home_search')._meta.securitySchemes).toEqual(
      auth.optional.securitySchemes,
    )
    expect((await call(undefined, 'home_memory'))._meta['mcp/www_authenticate']).toEqual([auth.challenge])
    for (const bad of [
      'invalid',
      await sign('alice', 'other'),
      await sign('alice', 'scout:memory', 'other'),
      await sign('alice', 'scout:memory', resource, '-10s'),
    ]) {
      const response = await request(bad, 'home_memory')
      expect(response.status).toBe(401)
      expect(response.headers.get('www-authenticate')).toBe(auth.challenge)
    }
    const city = 'Palo Alto',
      criteria = { cities: [city] }
    const first = await call(alice, 'home_dashboard', {
      criteria: { ...criteria, maxPrice: 2e6, minBeds: 2 },
    })
    const { searchId, revision, top } = first.structuredContent
    const id = top[0].id
    await call(alice, 'home_search', { type: 'save', searchId, revision, id })
    expect((await call(alice, 'home_memory')).structuredContent.saved[0].id).toBe(id)
    expect((await call(bob, 'home_memory')).structuredContent.saved).toEqual([])
    for (const token of [bob, undefined]) {
      expect((await call(token, 'home_question', { searchId })).isError).toBe(true)
      const photo = await call(token, 'record_home_photos', {
        searchId,
        id,
        source: 'https://www.redfin.com/CA/Palo-Alto/3477-South-Ct-94306/home/1315395',
      })
      expect(photo.content[0].text).toMatch(/expired/)
      expect((await call(token, 'dashboard_status', { searchId })).structuredContent.revision).toBeNull()
      expect(
        (await call(token, 'home_search', { type: 'refine', criteria })).structuredContent.question.kind,
      ).toBe('budget')
    }
    const broad = { type: 'refine', criteria: { ...criteria, maxPrice: 2500000 } }
    const sameChat = await call(undefined, 'home_search', broad)
    expect(sameChat._meta.packet.offerLink).toBeUndefined()
    const returning = await call(undefined, 'home_search', broad, 'second')
    const continueSearchId = returning.structuredContent.searchId
    const card = await call(undefined, 'home_question', { searchId: continueSearchId })
    expect(card._meta.packet.offerLink).toBe(true)
    expect(card._meta.packet.result.saved).toEqual([])
    expect(card.structuredContent.question.memory).toBeUndefined()
    expect(JSON.stringify(card)).not.toContain('alice')
    expect(
      (await call(undefined, 'home_memory', { continueSearchId }))._meta['mcp/www_authenticate'],
    ).toEqual([auth.challenge])
    const linked = await call(alice, 'home_memory', { continueSearchId })
    expect(linked.structuredContent.searchId).not.toBe(continueSearchId)
    expect(linked.structuredContent.criteria).toEqual(broad.criteria)
    expect(linked.structuredContent.question.memory.filters).toEqual({ minBeds: 2 })
    expect(linked._meta.packet.result.saved[0].home.id).toBe(id)
    expect(
      (await call(bob, 'home_memory', { continueSearchId: linked.structuredContent.searchId })).isError,
    ).toBe(true)
    expect(
      (await call(undefined, 'home_question', { searchId: continueSearchId }))._meta.packet.result.saved,
    ).toEqual([])
    const guest = await run(
      new Request('https://homes.example/action', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'sync', searchId }),
      }),
    )
    expect(guest.status).toBe(400)
    const again = await call(alice, 'home_search', { type: 'refine', criteria })
    expect(again.structuredContent.question.kind).toBe('memory')
    expect(again.structuredContent.top).toBeUndefined()
    expect(again.content[0].text).toMatch(/home_question/)
    await call(bob, 'forget_area', { city })
    expect((await call(alice, 'home_memory')).structuredContent.areas).toHaveLength(1)
    await call(alice, 'forget_area', { city })
    expect((await call(alice, 'home_memory')).structuredContent.areas).toEqual([])
  } finally {
    auth.store.close()
  }
})

test('recognition requires a different chat and both unverified hints', () => {
  const visit = guestVisits()
  const hint = { 'openai/subject': 'alex', 'openai/session': 'first' }
  expect(visit()).toBe(false)
  expect(visit({ 'openai/subject': 'alex' })).toBe(false)
  expect(visit({ ...hint, 'openai/session': true })).toBe(false)
  expect(visit(hint)).toBe(false)
  expect(visit({ ...hint, 'openai/subject': 'sam' })).toBe(false)
  expect(visit({ ...hint, 'openai/session': 'second' })).toBe(true)
  expect(visit(hint)).toBe(false)
  expect(guestVisits()(hint)).toBe(false)
})
