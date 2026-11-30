#!/usr/bin/env node
// Reconciles the 019 OTP counters and package quota of the DEV project (landly-dev) with the 019 portal, so /admin/system/costs shows
// SMS 4 / 1,005 (1,000 purchased + 5 free bonus credits) and WhatsApp 1 / 1,000. DEV by default: any other project is refused, so this can never
// touch landly-be752 (production) unless --allow-prod is given (counters only). It sets what DEV's lifetime counters (months from 2026-10 on) add up to by putting the difference on the
// current month's own document (apiUsageStats/{YYYY-MM}; the write shards stay as they are), and sets apiUsageStats/quota019.
//
//   node scripts/reconcile-019-usage-dev.mjs --project landly-dev --sms 4 --whatsapp 1            (preview)
//   node scripts/reconcile-019-usage-dev.mjs --project landly-dev --sms 4 --whatsapp 1 --yes       (writes)
import { FieldValue, getFirestore } from 'firebase-admin/firestore'
import { flagValue, initAdminForScript } from './lib/adminInit.mjs'

const DEV_PROJECT = 'landly-dev'
const PROD_PROJECT = 'landly-be752'
const COUNTERS_SINCE = '2026-10'
const SMS_QUOTA = 1005 // 1,000 purchased + 5 free bonus credits
const WHATSAPP_QUOTA = 1000
const args = process.argv.slice(2)
const target = { sms: Number(flagValue(args, '--sms')), whatsapp: Number(flagValue(args, '--whatsapp')) }
if (!Number.isInteger(target.sms) || !Number.isInteger(target.whatsapp) || target.sms < 0 || target.whatsapp < 0) {
  console.error('Usage: reconcile-019-usage-dev.mjs --project landly-dev --sms <lifetime SMS> --whatsapp <lifetime WhatsApp> [--yes]')
  process.exit(1)
}
const { app, projectId } = initAdminForScript(args)
// Production is refused unless --allow-prod is passed on purpose; there only the counters are set (never the quota, which PROD owns).
const isProd = projectId === PROD_PROJECT
if (projectId !== DEV_PROJECT && !(isProd && args.includes('--allow-prod'))) {
  console.error(`Refusing to run against ${projectId}: this script reconciles ${DEV_PROJECT} (production only with --allow-prod).`)
  process.exit(1)
}
const db = getFirestore(app)
const col = db.collection('apiUsageStats')
const month = new Date().toISOString().slice(0, 7)

const docs = (await col.get()).docs.filter((d) => /^\d{4}-\d{2}(_\d)?$/.test(d.id) && d.id.slice(0, 7) >= COUNTERS_SINCE)
const current = { sms: 0, whatsapp: 0 }
for (const d of docs) {
  const g = d.data().gateway019 ?? {}
  current.sms += Number(g.smsOtpSent) || 0
  current.whatsapp += Number(g.whatsappOtpSent) || 0
}
const delta = { sms: target.sms - current.sms, whatsapp: target.whatsapp - current.whatsapp }
const quota = (await col.doc('quota019').get()).data() ?? {}
console.log(`${projectId} lifetime now: SMS ${current.sms}, WhatsApp ${current.whatsapp}; target: SMS ${target.sms}, WhatsApp ${target.whatsapp}.`)
console.log(`quota019 now: smsQuota ${quota.smsQuota ?? '(default 1005)'}, whatsappQuota ${quota.whatsappQuota ?? '(default 1000)'}; target ${SMS_QUOTA} / ${WHATSAPP_QUOTA}.`)
if (!args.includes('--yes')) {
  console.log(`Preview: ${month} would change by SMS ${delta.sms >= 0 ? '+' : ''}${delta.sms}, WhatsApp ${delta.whatsapp >= 0 ? '+' : ''}${delta.whatsapp}. Add --yes to write.`)
  process.exit(0)
}
const batch = db.batch()
if (delta.sms || delta.whatsapp) {
  batch.set(col.doc(month), { month, projectId, updatedAt: FieldValue.serverTimestamp(), gateway019: { smsOtpSent: FieldValue.increment(delta.sms), whatsappOtpSent: FieldValue.increment(delta.whatsapp) } }, { merge: true })
}
if (!isProd) batch.set(col.doc('quota019'), { projectId, updatedAt: FieldValue.serverTimestamp(), smsQuota: SMS_QUOTA, whatsappQuota: WHATSAPP_QUOTA }, { merge: true })
await batch.commit()
console.log(`Reconciled ${projectId}: ${month} adjusted by SMS ${delta.sms}, WhatsApp ${delta.whatsapp}${isProd ? '' : '; quota019 set'}.`)
