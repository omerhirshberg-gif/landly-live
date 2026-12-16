import 'server-only'
import { loadUnifiedUsageReport } from './usageSources.server'
import { withVercelMeter, type UsageReport, type UsageScope } from './usageReport'
import { loadVercelMeter } from './vercelUsage.server'

// One month of API usage, priced at the live USD/ILS rate: shared by /api/admin/usage, the monthly costs cron and the manual send. Combined by
// default: this deployment's units plus the other environment's (usageSources.server.ts), added up before they are priced.

export { ForeignProjectError } from './usageSources.server'

export async function loadUsageReport(month: string, scope: UsageScope = 'combined'): Promise<UsageReport> {
  // Loading the page is also what refreshes a Vercel snapshot older than a day; loadVercelMeter never throws.
  const current = scope !== 'dev' && month === new Date().toISOString().slice(0, 7)
  const [report, meter] = await Promise.all([loadUnifiedUsageReport(month, scope), current ? loadVercelMeter() : null])
  return meter ? withVercelMeter(report, meter) : report
}
