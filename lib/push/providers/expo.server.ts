import 'server-only'
import type { OutgoingPush, SendResult } from './types'

// iOS delivery through Expo's push service. EXPO_ACCESS_TOKEN authorizes the sends when "enhanced push security" is on
// for the EAS project (docs/push-notifications.md).
const SEND_URL = 'https://exp.host/--/api/v2/push/send'
const RECEIPTS_URL = 'https://exp.host/--/api/v2/push/getReceipts'
const TIMEOUT_MS = 10_000

function headers(): Record<string, string> {
  const token = process.env.EXPO_ACCESS_TOKEN?.trim()
  return { 'Content-Type': 'application/json', Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }
}

type Ticket = { status?: string; id?: string; details?: { error?: string } }

export async function sendExpoPushes(messages: OutgoingPush[]): Promise<SendResult[]> {
  const results: SendResult[] = []
  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100)
    try {
      const response = await fetch(SEND_URL, {
        method: 'POST',
        headers: headers(),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        body: JSON.stringify(chunk.map((m) => ({ to: m.token, title: m.title, body: m.body, sound: 'default', priority: 'high', data: { path: m.path } }))),
      })
      if (!response.ok) throw new Error(`Expo push responded ${response.status}`)
      const tickets = ((await response.json()) as { data?: Ticket[] }).data ?? []
      chunk.forEach((message, n) => {
        const ticket = tickets[n]
        if (ticket?.status === 'ok') results.push({ hash: message.hash, outcome: 'sent', ticket: ticket.id })
        else results.push({ hash: message.hash, outcome: ticket?.details?.error === 'DeviceNotRegistered' ? 'dead' : 'failed' })
      })
    } catch (error) {
      console.error('Expo push send failed', error instanceof Error ? error.message : 'unknown error')
      for (const message of chunk) results.push({ hash: message.hash, outcome: 'failed' })
    }
  }
  return results
}

/** Receipt id -> outcome. An id Expo has no receipt for yet is absent. Throws when Expo can't be reached. */
export async function fetchExpoReceipts(ids: string[]): Promise<Map<string, 'ok' | 'dead' | 'failed'>> {
  const out = new Map<string, 'ok' | 'dead' | 'failed'>()
  for (let i = 0; i < ids.length; i += 1000) {
    const response = await fetch(RECEIPTS_URL, {
      method: 'POST',
      headers: headers(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      body: JSON.stringify({ ids: ids.slice(i, i + 1000) }),
    })
    if (!response.ok) throw new Error(`Expo receipts responded ${response.status}`)
    const data = ((await response.json()) as { data?: Record<string, Ticket> }).data ?? {}
    for (const [id, receipt] of Object.entries(data)) {
      out.set(id, receipt.status === 'ok' ? 'ok' : receipt.details?.error === 'DeviceNotRegistered' ? 'dead' : 'failed')
    }
  }
  return out
}
