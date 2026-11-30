import 'server-only'
import { loadUnifiedUsageReport } from './usageSources.server'
import type { UsageReport, UsageScope } from './usageReport'

// One month of API usage, priced at the live USD/ILS rate: shared by /api/admin/usage, the monthly costs cron and the manual send. Combined by
// default: this deployment's units plus the other environment's (usageSources.server.ts), added up before they are priced.

export { ForeignProjectError } from './usageSources.server'

export function loadUsageReport(month: string, scope: UsageScope = 'combined'): Promise<UsageReport> {
  return loadUnifiedUsageReport(month, scope)
}
