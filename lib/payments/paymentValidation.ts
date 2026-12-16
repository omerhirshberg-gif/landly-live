import 'server-only'
import { DEV_SANDBOX_TERMINAL, isPaymentSandboxEnabled } from './devSandbox'

export class PaymentError extends Error {
  constructor(message: string, public readonly status: number = 409) {
    super(message)
  }
}

/** A Raayonit checkout while the admin switch (raayonitDisplay) is off. The route answers it with its own code, so no screen reads the 403 as an expired session. */
export class RaayonitUnavailableError extends PaymentError {
  constructor() {
    super('Raayonit vouchers are currently unavailable.', 403)
  }
}

export function isDocumentId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 512
    && !value.includes('/') && value !== '.' && value !== '..'
}

export function paymentTerminal(): string {
  const terminal = process.env.TRANZILA_TERMINAL
  if (!terminal || !/^[A-Za-z0-9_-]{1,100}$/.test(terminal)) {
    throw new PaymentError('Payment terminal is not configured.', 503)
  }
  return terminal
}

/** The terminal a new checkout uses: the real one, or the local dev sandbox's. */
export function checkoutTerminal(): string {
  if (!process.env.TRANZILA_TERMINAL && isPaymentSandboxEnabled()) return DEV_SANDBOX_TERMINAL
  return paymentTerminal()
}

// Decimal parsing, never parseFloat or rounding: 10.005 is not a 10.01 payment.
export function amountInAgorot(value: unknown): number {
  const text = typeof value === 'number' ? String(value) : value
  if (typeof text !== 'string' || !/^\d{1,12}(?:\.\d{1,2})?$/.test(text)) {
    throw new PaymentError('Invalid payment amount.', 400)
  }
  const [whole, fraction = ''] = text.split('.')
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new PaymentError('Invalid payment amount.', 400)
  return amount
}
