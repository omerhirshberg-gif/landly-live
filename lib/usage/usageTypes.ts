// API usage telemetry: one document per UTC month, apiUsageStats/{YYYY-MM}, split into USAGE_SHARDS write shards
// (apiUsageStats/{YYYY-MM}_{0..9}) so a burst of OTPs or WhatsApp replies never queues on a single document; a reader adds
// the shards to the month's own (legacy, unsharded) document,
// in the deployment's own Firebase project (DEV or PROD, checked by
// lib/firebase/envGuard.ts), so the two environments' counters never mix. The
// servers add to it with FieldValue.increment (lib/usage/recordUsage.ts) and
// /admin/system/costs reads it (app/api/admin/usage/route.ts); clients
// never touch it (firestore.rules). Only units are stored, never money:
// lib/usage/pricing.ts prices them when the dashboard reads, so a price
// change recalculates past months too. Shared by the server, the page and
// the tests, so nothing here may be server-only.

import { PRODUCTION_FIREBASE_PROJECT_ID, STAGING_FIREBASE_PROJECT_ID } from '@/lib/firebase/envGuard'

export const USAGE_COLLECTION = 'apiUsageStats'

// The 019 package quota: how many messages were bought, per channel, with
// no monthly reset. One document beside the monthly counters
// (apiUsageStats/quota019: smsQuota, whatsappQuota; a missing field is the
// default). Its id is not a month key, so month listings skip it.
export const QUOTA_DOC_ID = 'quota019'
/** What each channel starts with when no quota is stored: the packages bought from 019. */
export const SMS_PURCHASED_QUOTA = 1000
/** Bonus SMS credits 019 granted with the package: the first sends of the account's lifetime, billed at 0 ₪. */
export const SMS_FREE_CREDITS = 5
/** The SMS total 019 shows: 1,000 purchased + 5 free bonus. */
export const DEFAULT_SMS_QUOTA = SMS_PURCHASED_QUOTA + SMS_FREE_CREDITS
export const DEFAULT_WHATSAPP_QUOTA = 1000
/** What one top-up adds: fixed on the server, never taken from the client. */
export const TOPUP_AMOUNT = 1000
/** Sends before this month were never counted, so lifetime totals start here. */
export const COUNTERS_SINCE = '2026-10'

/** Which environment a project's counters are: the dashboard shows the deployment's own. */
export type UsageEnv = 'prod' | 'dev' | 'other'

export function usageEnvOf(projectId: string | undefined): UsageEnv {
  if (projectId === PRODUCTION_FIREBASE_PROJECT_ID) return 'prod'
  if (projectId === STAGING_FIREBASE_PROJECT_ID) return 'dev'
  return 'other'
}

export interface UsageCounters {
  google: {
    translation: { chars: number; detectChars: number; requests: number }
    places: { autocompleteRequests: number; detailsRequests: number; sessionsCompleted: number }
    geocoding: { requests: number }
  }
  whatsapp: {
    /** Member messages the webhook received. */
    inboundMessages: number
    /** Bot, team and idle-sweep replies Meta accepted (free inside the 24h window). */
    serviceSent: number
    /** Legacy: OTP authentication templates Meta accepted, before OTPs moved to 019. Read for old months, never written. */
    authSent: number
    /** Legacy: OTP sends logged instead of sent, before the 019 counters. Read for old months, never written. */
    simulated: number
  }
  gateway019: {
    /** SMS codes (Israeli numbers) 019 accepted. */
    smsOtpSent: number
    /** WhatsApp codes (other countries) 019 accepted. */
    whatsappOtpSent: number
    /** Codes logged instead of sent (019 not live: `next dev`, Preview). */
    simulated: number
  }
  resend: {
    /** Every email Resend accepted from us: transactional, team alerts and newsletters. */
    emailsSent: number
    /** Newsletter emails logged instead of sent (DEV, or no RESEND_API_KEY). */
    simulated: number
  }
}

export const USAGE_METRICS = [
  'google.translation.chars',
  'google.translation.detectChars',
  'google.translation.requests',
  'google.places.autocompleteRequests',
  'google.places.detailsRequests',
  'google.places.sessionsCompleted',
  'google.geocoding.requests',
  'whatsapp.inboundMessages',
  'whatsapp.serviceSent',
  'whatsapp.authSent',
  'whatsapp.simulated',
  'gateway019.smsOtpSent',
  'gateway019.whatsappOtpSent',
  'gateway019.simulated',
  'resend.emailsSent',
  'resend.simulated',
] as const

export type UsageMetric = (typeof USAGE_METRICS)[number]

/** The stored month: the counters, plus the same counters per UTC day ('01'..'31') for sparklines. */
export interface UsageMonthDoc {
  month: string
  projectId: string
  counters: UsageCounters
  daily: Record<string, UsageCounters>
}

const MONTH_KEY = /^\d{4}-(?:0[1-9]|1[0-2])$/
const SHARD_KEY = /^(\d{4}-(?:0[1-9]|1[0-2]))_([0-9])$/

/** Write shards per month: counters are spread over this many documents and summed on read. */
export const USAGE_SHARDS = 10

export const usageShardId = (month: string, shard: number): string => `${month}_${shard}`

/** The month a usage document belongs to: its own id for a month document, the prefix for a shard, null for anything else (the quota document). */
export function usageMonthOfDocId(id: string): string | null {
  if (MONTH_KEY.test(id)) return id
  return SHARD_KEY.exec(id)?.[1] ?? null
}

/**
 * One month's stored data from its (legacy) month document and its shards: every number is added, anything else (projectId,
 * month, updatedAt) is taken from the first document that has it. Pure, so the report and the tests share it.
 */
export function mergeUsageData(docs: readonly unknown[]): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {}
  const add = (target: Record<string, unknown>, source: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(source)) {
      if (typeof value === 'number') target[key] = (typeof target[key] === 'number' ? (target[key] as number) : 0) + value
      else if (value && typeof value === 'object' && !Array.isArray(value) && typeof (value as { toDate?: unknown }).toDate !== 'function') {
        const child = (target[key] && typeof target[key] === 'object' ? target[key] : {}) as Record<string, unknown>
        target[key] = child
        add(child, value as Record<string, unknown>)
      } else if (target[key] === undefined) target[key] = value
    }
  }
  let any = false
  for (const doc of docs) {
    if (!doc || typeof doc !== 'object') continue
    any = true
    add(out, doc as Record<string, unknown>)
  }
  return any ? out : undefined
}

export function isMonthKey(value: unknown): value is string {
  return typeof value === 'string' && MONTH_KEY.test(value)
}

/** 'YYYY-MM' of `date` in UTC. */
export function monthKeyOf(date: Date): string {
  return date.toISOString().slice(0, 7)
}

/** 'DD' of `date` in UTC. */
export function dayKeyOf(date: Date): string {
  return date.toISOString().slice(8, 10)
}

export function emptyCounters(): UsageCounters {
  return {
    google: {
      translation: { chars: 0, detectChars: 0, requests: 0 },
      places: { autocompleteRequests: 0, detailsRequests: 0, sessionsCompleted: 0 },
      geocoding: { requests: 0 },
    },
    whatsapp: { inboundMessages: 0, serviceSent: 0, authSent: 0, simulated: 0 },
    gateway019: { smsOtpSent: 0, whatsappOtpSent: 0, simulated: 0 },
    resend: { emailsSent: 0, simulated: 0 },
  }
}

function at(raw: unknown, path: string[]): unknown {
  let value = raw
  for (const key of path) {
    if (!value || typeof value !== 'object') return undefined
    value = (value as Record<string, unknown>)[key]
  }
  return value
}

/** The counters in stored data (a month or one of its days); anything missing or malformed counts as 0. */
export function countersOf(raw: unknown): UsageCounters {
  const counters = emptyCounters()
  for (const metric of USAGE_METRICS) {
    const value = at(raw, metric.split('.'))
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) setCounter(counters, metric, value)
  }
  return counters
}

export function counterValue(counters: UsageCounters, metric: UsageMetric): number {
  const value = at(counters, metric.split('.'))
  return typeof value === 'number' ? value : 0
}

function setCounter(counters: UsageCounters, metric: UsageMetric, value: number) {
  const path = metric.split('.')
  let node = counters as unknown as Record<string, unknown>
  for (const key of path.slice(0, -1)) node = node[key] as Record<string, unknown>
  node[path.at(-1)!] = value
}
