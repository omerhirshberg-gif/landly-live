import 'server-only'
import { SUPPORT_EMAIL } from '@/lib/config'
import { EmailProviderError, emailConfigProblem, escapeHtml, getResend } from '@/lib/email/brandedEmail'
import { getAdminProjectId } from '@/lib/firebase/admin'
import { recordUsage } from '@/lib/usage/recordUsage'
import { usageEnvOf } from '@/lib/usage/usageTypes'
import type { SyncReport } from './raayonitDailySync'

// The one email the nightly Raayonit sync may send, and only when there is news: a run stopped by a safety guard (or failed), or businesses that
// were added, removed or updated since the last run. A routine "nothing changed" run never mails. It goes to the team inbox (SUPPORT_EMAIL).
// Like the monthly costs report, only the PROD project with a Resend key really sends; everywhere else the send is counted and simulated.

export const changeCount = (r: Pick<SyncReport, 'added' | 'reactivated' | 'archived' | 'updated'>): number => r.added.length + r.reactivated.length + r.archived.length + (r.updated?.length ?? 0)

export const needsAlert = (r: Pick<SyncReport, 'status' | 'dry' | 'added' | 'reactivated' | 'archived' | 'updated'>): boolean =>
  !r.dry && (r.status === 'aborted_guard' || r.status === 'error' || changeCount(r) > 0)

export interface AlertGroup { title: string; items: { name: string; detail?: string[] }[] }

/** The names grouped Added / Removed / Updated, in the order the email lists them. Pure: the tests read it. */
export function alertGroups(r: Pick<SyncReport, 'added' | 'reactivated' | 'archived' | 'updated'>): AlertGroup[] {
  const groups: AlertGroup[] = [
    { title: 'Added', items: [...r.added, ...r.reactivated].map((a) => ({ name: a.nameHe, detail: [a.kind === 'known' ? 'ready to publish on approval' : 'needs review before it can go live'] })) },
    { title: 'Removed', items: r.archived.map((a) => ({ name: a.nameHe })) },
    { title: 'Updated', items: (r.updated ?? []).map((u) => ({ name: u.nameHe, detail: [u.summary, ...u.details].filter(Boolean) })) },
  ]
  return groups.filter((g) => g.items.length > 0)
}

export function alertContent(r: SyncReport): { subject: string; text: string; html: string } {
  const stopped = r.status === 'aborted_guard' || r.status === 'error'
  const groups = alertGroups(r)
  const total = changeCount(r)
  const head = stopped ? `The Raayonit sync did not apply anything (${r.status}): ${r.abortReason ?? 'unknown reason'}.` : ''
  const subject = stopped ? `Raayonit sync stopped: ${r.abortReason ?? r.status}` : `Raayonit sync: ${total} business change${total === 1 ? '' : 's'} (${groups.map((g) => `${g.items.length} ${g.title.toLowerCase()}`).join(', ')})`
  const text = [`Raayonit daily sync ${r.date}`, head, ...groups.map((g) => [`${g.title} (${g.items.length})`, ...g.items.map((i) => `- ${i.name}${i.detail?.length ? `: ${i.detail.join('; ')}` : ''}`)].join('\n')), 'Review them in Admin > Inventory > Raayonit cards > Changed businesses.'].filter(Boolean).join('\n\n')
  // Business names are Hebrew and the rest English: each name sits in its own <bdi dir="auto"> so neither direction scrambles the other.
  const section = (g: AlertGroup) => `<h3 style="margin:18px 0 6px;font-size:15px">${escapeHtml(g.title)} (${g.items.length})</h3><ul style="margin:0;padding-inline-start:20px">${g.items.map((i) => `<li style="margin:4px 0"><bdi dir="auto" style="font-weight:600">${escapeHtml(i.name)}</bdi>${i.detail?.length ? `<br><span style="color:#475569;font-size:13px"><bdi dir="auto">${escapeHtml(i.detail.join('; '))}</bdi></span>` : ''}</li>`).join('')}</ul>`
  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;font-size:15px;line-height:1.5;color:#0f172a"><h2 style="margin:0 0 12px">Raayonit daily sync <bdi dir="ltr">${escapeHtml(r.date)}</bdi></h2>${head ? `<p>${escapeHtml(head)}</p>` : ''}${groups.map(section).join('')}<p style="margin-top:18px;color:#475569;font-size:13px">Review them in Admin &gt; Inventory &gt; Raayonit cards &gt; Changed businesses.</p></div>`
  return { subject, text, html }
}

export type AlertOutcome = 'sent' | 'simulated' | 'none'

export async function sendSyncAlert(report: SyncReport): Promise<AlertOutcome> {
  if (!needsAlert(report)) return 'none'
  const { subject, text, html } = alertContent(report)
  if (!(process.env.RESEND_API_KEY && usageEnvOf(getAdminProjectId()) === 'prod')) {
    recordUsage('resend.simulated')
    return 'simulated'
  }
  const problem = emailConfigProblem()
  if (problem) throw new Error(problem)
  const { error } = await getResend().emails.send({ from: process.env.EMAIL_FROM!, to: SUPPORT_EMAIL, subject, text, html }, { idempotencyKey: `raayonit-sync-${report.date}-${report.status}` })
  if (error) throw new EmailProviderError(error.name, error.statusCode, error.message)
  return 'sent'
}
