import { createHmac, randomBytes } from 'node:crypto'
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { buyerStore } from './buyerStore'

const scope = 'scout:memory'
const oauth = { type: 'oauth2', scopes: [scope] }

export type MemoryConfig = ReturnType<typeof configuredMemory>

// Demo only. A caller can supply this metadata, so never use it to read a persistent store.
function demoMemory() {
  const key = randomBytes(32)
  return {
    store: buyerStore(':memory:'),
    demoOwner(meta?: Record<string, unknown>) {
      const subject = meta?.['openai/subject']
      if (typeof subject !== 'string' || !subject.trim() || subject.length > 512) return
      return 'demo:' + createHmac('sha256', key).update(subject).digest('base64url')
    },
  }
}

export function memoryAuth(issuer: string, resource: string, key: JWTVerifyGetKey, path: string) {
  const endpoint = new URL(resource)
  if (
    new URL(issuer).protocol !== 'https:' ||
    endpoint.protocol !== 'https:' ||
    resource !== endpoint.origin + '/mcp'
  )
    throw Error('Use an HTTPS issuer and canonical HTTPS /mcp resource URL.')
  const metadata = endpoint.origin + '/.well-known/oauth-protected-resource/mcp'
  const store = buyerStore(path)
  return {
    store,
    returningGuest: guestVisits(),
    optional: { securitySchemes: [{ type: 'noauth' }, oauth] },
    required: { securitySchemes: [oauth] },
    challenge: 'Bearer resource_metadata="' + metadata + '", scope="' + scope + '"',
    metadata: {
      resource,
      authorization_servers: [issuer],
      scopes_supported: [scope],
      bearer_methods_supported: ['header'],
    },
    async verify(header: string) {
      const token = /^Bearer (\S+)$/i.exec(header)?.[1]
      if (!token) throw Error('Missing token')
      const { payload } = await jwtVerify(token, key, {
        issuer,
        audience: resource,
        algorithms: ['RS256'],
        requiredClaims: ['exp', 'sub'],
      })
      if (
        typeof payload.sub !== 'string' ||
        !payload.sub.trim() ||
        typeof payload.scope !== 'string' ||
        !payload.scope.split(' ').includes(scope)
      )
        throw Error('Invalid account or scope')
      return JSON.stringify([issuer, payload.sub])
    },
  }
}

export function configuredMemory() {
  const {
    SCOUT_MEMORY_PATH: path,
    SCOUT_ISSUER: issuer,
    SCOUT_JWKS_URL: jwks,
    SCOUT_RESOURCE: resource,
  } = process.env
  if (process.env.SCOUT_DEMO_MEMORY === '1') {
    if (path) throw Error('Demo memory cannot use SCOUT_MEMORY_PATH.')
    return demoMemory()
  }
  if (!path) return
  if (!issuer || !resource || !jwks || new URL(jwks).protocol !== 'https:')
    throw Error('Memory requires SCOUT_ISSUER, SCOUT_RESOURCE and an HTTPS SCOUT_JWKS_URL.')
  return memoryAuth(issuer, resource, createRemoteJWKSet(new URL(jwks)), path)
}

// In linked-account mode an unverified hint can only surface the connect button.
// Store no raw identifiers, account mappings, search IDs or buyer data here.
export function guestVisits() {
  const key = randomBytes(32)
  const digest = (value: string) => createHmac('sha256', key).update(value).digest('base64url')
  const visits = new Map<string, { first: string; expires: number }>()
  const valid = (v: unknown): v is string => typeof v === 'string' && v.length <= 512 && !!v.trim()
  return (meta?: Record<string, unknown>) => {
    const subject = meta?.['openai/subject']
    const session = meta?.['openai/session']
    if (!valid(subject) || !valid(session)) return false
    const id = digest(subject)
    const chat = digest(session)
    const now = Date.now()
    for (const [k, visit] of visits) {
      if (visit.expires > now) break
      visits.delete(k)
    }
    const prior = visits.get(id)
    if (prior) return prior.first !== chat
    if (visits.size >= 1000) visits.delete(visits.keys().next().value!)
    visits.set(id, { first: chat, expires: now + 7 * 86400000 })
    return false
  }
}
