import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { adminPublicBaseOf, adminRequestAction, adminRouting, isValidAdminSlug, toInternalAdminPath, toPublicAdminPath } from '@/lib/admin/adminPaths'
import { assertAdminRouteSlug } from '@/lib/firebase/envGuard'

// A made-up slug for the tests only; the real ones live in Vercel and .env.local, never in the repo.
const SLUG = 'ops-test0000000000000000000000'
const BASE = `/${SLUG}`

describe('the secret admin slug', () => {
  it('accepts 24 to 64 characters of a-z, 0-9 and "-", and nothing guessable', () => {
    expect(isValidAdminSlug(SLUG)).toBe(true)
    expect(isValidAdminSlug('admin')).toBe(false)
    expect(isValidAdminSlug('admin-0000000000000000000000')).toBe(false)
    expect(isValidAdminSlug('ops-short')).toBe(false)
    expect(isValidAdminSlug('OPS-UPPERCASE000000000000000')).toBe(false)
    expect(isValidAdminSlug('ops-has/slash0000000000000000')).toBe(false)
    expect(isValidAdminSlug('-ops-leading-dash00000000000')).toBe(false)
    expect(isValidAdminSlug(undefined)).toBe(false)
  })
})

describe('admin paths', () => {
  it('maps internal /admin paths to the public prefix and back, and leaves everything else alone', () => {
    expect(toPublicAdminPath('/admin', BASE)).toBe(BASE)
    expect(toPublicAdminPath('/admin/offers/x/edit?from=business#top', BASE)).toBe(`${BASE}/offers/x/edit?from=business#top`)
    expect(toPublicAdminPath('/administration', BASE)).toBe('/administration')
    expect(toPublicAdminPath('/offers/abc', BASE)).toBe('/offers/abc')
    expect(toPublicAdminPath('https://wa.me/972', BASE)).toBe('https://wa.me/972')
    expect(toInternalAdminPath(`${BASE}/support`, BASE)).toBe('/admin/support')
    expect(toInternalAdminPath(BASE, BASE)).toBe('/admin')
    expect(toInternalAdminPath(`${BASE}x/support`, BASE)).toBe(`${BASE}x/support`)
    expect(toPublicAdminPath('/admin/users', '/admin')).toBe('/admin/users')
  })
  it('a valid slug hides /admin; no slug keeps /admin locally and closes the portal on Vercel', () => {
    expect(adminRouting({ ADMIN_ROUTE_SLUG: SLUG })).toEqual({ slug: SLUG, hideInternal: true })
    expect(adminRouting({ ADMIN_ROUTE_SLUG: ` ${SLUG}\n` }).slug).toBe(SLUG)
    expect(adminRouting({})).toEqual({ slug: null, hideInternal: false })
    expect(adminRouting({ ADMIN_ROUTE_SLUG: 'admin' })).toEqual({ slug: null, hideInternal: false })
    expect(adminRouting({ VERCEL_ENV: 'production' })).toEqual({ slug: null, hideInternal: true })
    expect(adminRouting({ VERCEL_ENV: 'preview', ADMIN_ROUTE_SLUG: 'too-short' })).toEqual({ slug: null, hideInternal: true })
    expect(adminPublicBaseOf({ slug: SLUG, hideInternal: true })).toBe(BASE)
    expect(adminPublicBaseOf({ slug: null, hideInternal: false })).toBe('/admin')
  })
  it('decides each request: 404 for /admin, a rewrite for the slug, a pass for the rest', () => {
    const on = adminRouting({ ADMIN_ROUTE_SLUG: SLUG })
    expect(adminRequestAction('/admin', on)).toEqual({ kind: 'notFound' })
    expect(adminRequestAction('/admin/login', on)).toEqual({ kind: 'notFound' })
    expect(adminRequestAction(`${BASE}/offers/new`, on)).toEqual({ kind: 'rewrite', pathname: '/admin/offers/new' })
    expect(adminRequestAction(BASE, on)).toEqual({ kind: 'rewrite', pathname: '/admin' })
    expect(adminRequestAction('/administration', on)).toEqual({ kind: 'pass' })
    expect(adminRequestAction('/offers/abc', on)).toEqual({ kind: 'pass' })
    expect(adminRequestAction('/admin/login', adminRouting({}))).toEqual({ kind: 'pass' })
    expect(adminRequestAction('/admin/login', adminRouting({ VERCEL_ENV: 'production' }))).toEqual({ kind: 'notFound' })
  })
})

describe('proxy.ts', () => {
  afterEach(() => vi.unstubAllEnvs())
  const run = async (path: string) => {
    const { proxy } = await import('@/proxy')
    return proxy(new NextRequest(`https://www.golandly.com${path}`))
  }
  it('answers /admin with a 404 rewrite, never a redirect to the real URL', async () => {
    vi.stubEnv('ADMIN_ROUTE_SLUG', SLUG)
    for (const path of ['/admin', '/admin/login', '/admin/offers']) {
      const res = await run(path)
      expect(res.headers.get('location')).toBeNull()
      expect(res.headers.get('x-middleware-rewrite')).toContain('/__landly-not-found')
      expect(res.headers.get('x-middleware-rewrite')).not.toContain(SLUG)
    }
  })
  it('rewrites the slug to app/admin, keeps the query, and sends noindex and same-origin referrers', async () => {
    vi.stubEnv('ADMIN_ROUTE_SLUG', SLUG)
    const res = await run(`${BASE}/support?c=972`)
    expect(res.headers.get('x-middleware-rewrite')).toBe('https://www.golandly.com/admin/support?c=972')
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow')
    expect(res.headers.get('referrer-policy')).toBe('same-origin')
  })
  it('passes every other page through', async () => {
    vi.stubEnv('ADMIN_ROUTE_SLUG', SLUG)
    const res = await run('/offers/abc')
    expect(res.headers.get('x-middleware-rewrite')).toBeNull()
    expect(res.headers.get('x-middleware-next')).toBe('1')
  })
  it('skips API routes and assets in its matcher', async () => {
    const { config } = await import('@/proxy')
    const re = new RegExp(`^${config.matcher[0]!}$`)
    expect(re.test('/admin')).toBe(true)
    expect(re.test(`${BASE}/login`)).toBe(true)
    expect(re.test('/api/admin/session')).toBe(false)
    expect(re.test('/_next/static/chunks/main.js')).toBe(false)
    expect(re.test('/images/hero.webp')).toBe(false)
  })
})

describe('the environment guard', () => {
  it('requires a valid slug on Vercel Preview and Production, never printing it', () => {
    expect(() => assertAdminRouteSlug(SLUG, 'production')).not.toThrow()
    expect(() => assertAdminRouteSlug(undefined, 'production')).toThrow(/missing.*Production/)
    expect(() => assertAdminRouteSlug('admin', 'preview')).toThrow(/invalid.*Preview/)
    expect(() => assertAdminRouteSlug(undefined, 'local')).not.toThrow()
    expect(() => assertAdminRouteSlug('nope', 'local')).toThrow(/invalid/)
    try { assertAdminRouteSlug('ops-not-valid!', 'production') } catch (e) { expect(String(e)).not.toContain('ops-not-valid!') }
  })
})

describe('the admin code never links to /admin directly', () => {
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) ? [p] : [] })
  const files = ['app/admin', 'components/admin', 'lib/admin'].flatMap(walk)
  const own = new Set(['lib/admin/adminNavigation.tsx', 'components/admin/AdminLink.tsx'])
  it('uses the admin Link, router and pathname, which add the secret prefix', () => {
    const offenders = files.filter((f) => !own.has(f)).filter((f) => /from 'next\/(navigation|link)'/.test(readFileSync(f, 'utf8')))
    expect(offenders).toEqual([])
  })
  it('never assigns window.location to a bare /admin path', () => {
    const offenders = files.filter((f) => /location\.(href|assign|replace)\s*[=(]\s*['"`]\/admin/.test(readFileSync(f, 'utf8')))
    expect(offenders).toEqual([])
  })
  it('keeps the slug out of NEXT_PUBLIC_ and out of the public widgets', () => {
    const all = ['proxy.ts', 'next.config.js', 'lib/admin/adminRoute.server.ts', 'components/layout/WhatsAppWidget.tsx', 'components/layout/AccessibilityWidget.tsx'].map((f) => readFileSync(f, 'utf8')).join('\n')
    expect(all).not.toMatch(/NEXT_PUBLIC_ADMIN/)
    expect(readFileSync('lib/admin/adminRoute.server.ts', 'utf8')).toContain("import 'server-only'")
  })
})
