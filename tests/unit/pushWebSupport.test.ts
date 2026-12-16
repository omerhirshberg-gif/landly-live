import { describe, expect, it, vi } from 'vitest'
vi.mock('@/lib/account/webSession', () => ({ webSessionId: () => 'a'.repeat(32) }))
import { detectPushSupport } from '@/lib/push/webPush'
import { googleServicesProblems } from '../../landly-mobile/config/buildGuard'

const env = (userAgent: string, over: Partial<Parameters<typeof detectPushSupport>[0]> = {}) => ({ userAgent, maxTouchPoints: 0, standalone: false, hasApis: true, hasVapidKey: true, ...over })
const UA = {
  chrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36',
  safari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  firefox: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0',
  edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36 Edg/141.0',
  android: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  oldIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.2 Mobile/15E148 Safari/604.1',
  iosWebView: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  instagram: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0',
  androidWebView: 'Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/141.0 Mobile Safari/537.36',
}

describe('detectPushSupport', () => {
  it.each(['chrome', 'safari', 'firefox', 'edge', 'android'] as const)('%s is supported', (name) => {
    expect(detectPushSupport(env(UA[name]))).toBe('supported')
  })
  it('iPhone Safari is offered the Home Screen steps, and is supported once installed', () => {
    expect(detectPushSupport(env(UA.iphone, { hasApis: false }))).toBe('ios-install')
    expect(detectPushSupport(env(UA.iphone, { standalone: true }))).toBe('supported')
  })
  it('an iPad with a Mac user agent is recognised by its touch points', () => {
    expect(detectPushSupport(env(UA.safari, { maxTouchPoints: 5, hasApis: false }))).toBe('ios-install')
  })
  it.each(['oldIphone', 'iosWebView', 'instagram', 'androidWebView'] as const)('%s is unsupported', (name) => {
    expect(detectPushSupport(env(UA[name]))).toBe('unsupported')
  })
  it('nothing is offered without a VAPID key or without the APIs', () => {
    expect(detectPushSupport(env(UA.chrome, { hasVapidKey: false }))).toBe('unsupported')
    expect(detectPushSupport(env(UA.chrome, { hasApis: false }))).toBe('unsupported')
  })
})

describe('googleServicesProblems', () => {
  const file = (project: string, pkg = 'com.amitbd.landlyapp') => () => JSON.stringify({ project_info: { project_id: project }, client: [{ client_info: { android_client_info: { package_name: pkg } } }] })
  const check = (profile: string | undefined, readFile: () => string, over: object = {}) => googleServicesProblems({ profile, platform: 'android', onBuilder: true, path: '/x/google-services.json', packageName: 'com.amitbd.landlyapp', readFile, ...over })
  it('accepts each profile with its own project', () => {
    expect(check('production', file('landly-be752'))).toEqual([])
    for (const profile of ['development', 'preview', 'testflight']) expect(check(profile, file('landly-dev'))).toEqual([])
  })
  it('refuses the other environment\'s file, both ways', () => {
    expect(check('production', file('landly-dev'))).toHaveLength(1)
    expect(check('testflight', file('landly-be752'))).toHaveLength(1)
  })
  it('refuses a missing, unreadable or wrong-package file', () => {
    expect(check('production', file('landly-be752'), { path: undefined })).toHaveLength(1)
    expect(check('production', () => 'not json')).toHaveLength(1)
    expect(check('production', file('landly-be752', 'com.other.app'))).toHaveLength(1)
  })
  it('asks nothing of iOS builds, local config evaluation or profile-less runs', () => {
    const bad = file('nope')
    expect(check('production', bad, { platform: 'ios' })).toEqual([])
    expect(check('production', bad, { onBuilder: false })).toEqual([])
    expect(check(undefined, bad)).toEqual([])
  })
})
