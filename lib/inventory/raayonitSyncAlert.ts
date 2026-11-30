import 'server-only'
import { SUPPORT_EMAIL } from '@/lib/config'
import { EmailProviderError, emailConfigProblem, getResend } from '@/lib/email/brandedEmail'
import { getAdminProjectId } from '@/lib/firebase/admin'
import { recordUsage } from '@/lib/usage/recordUsage'
import { usageEnvOf } from '@/lib/usage/usageTypes'
import type { SyncReport } from './raayonitDailySync'
import { emailModel, htmlFor, subjectFor, textFor } from './raayonitSyncEmail'

// The one email the nightly Raayonit sync may send, and only when there is news: a run stopped by a safety guard (or failed), or businesses that
// were added, removed or updated since the last run. A routine "nothing changed" run never mails. It goes to the team inbox (SUPPORT_EMAIL).
// Like the monthly costs report, only the PROD project with a Resend key really sends; everywhere else the send is counted and simulated.

export const changeCount = (r: Pick<SyncReport, 'added' | 'reactivated' | 'archived' | 'updated'>): number => r.added.length + r.reactivated.length + r.archived.length + (r.updated?.length ?? 0)

export const needsAlert = (r: Pick<SyncReport, 'status' | 'dry' | 'added' | 'reactivated' | 'archived' | 'updated'>): boolean =>
  !r.dry && (r.status === 'aborted_guard' || r.status === 'error' || changeCount(r) > 0)

export interface AlertGroup { title: string; items: { name: string; detail?: string[] }[] }

/** The names grouped Added / Removed / Updated (Hebrew titles), in the order the email lists them. Pure: the tests read it. */
export function alertGroups(r: Pick<SyncReport, 'added' | 'reactivated' | 'archived' | 'updated'>): AlertGroup[] {
  const groups: AlertGroup[] = [
    { title: 'עסקים שנוספו', items: [...r.added, ...r.reactivated].map((a) => ({ name: a.nameHe, detail: [a.kind === 'known' ? 'ממתין לאישור פרסום' : 'דורש בדיקה'] })) },
    { title: 'עסקים שירדו מהקטלוג', items: r.archived.map((a) => ({ name: a.nameHe })) },
    { title: 'עסקים שעודכנו', items: (r.updated ?? []).map((u) => ({ name: u.nameHe, detail: [u.summary, ...u.details].filter(Boolean) })) },
  ]
  return groups.filter((g) => g.items.length > 0)
}

/** The Hebrew RTL report: subject, plain text and the before/after tables (raayonitSyncEmail.ts). */
export function alertContent(r: SyncReport): { subject: string; text: string; html: string } {
  const m = emailModel(r)
  return { subject: subjectFor(r, m), text: textFor(m), html: htmlFor(m) }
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
