// The app's last line of defence against a fatal JavaScript error (one thrown outside React's render: a timer, an event handler, a
// promise chain, native-module glue, or the module graph while the bundle loads).
//
// React Native's default global handler turns such an error into a native fatal. With expo-updates that fatal enters its ErrorRecovery,
// which waits for a newer update and then ends the process with SIGABRT (StartupProcedure.throwException): the app closes with no
// message and no trace of what failed. Here the first fatal error is kept instead (this module, shown by FatalErrorGate as the
// retry card) and the default handler is NOT called, so the process stays up. Pure TypeScript with no React Native imports, so the
// handler, the store and the formatting are unit-tested in Node.

export interface FatalErrorInfo {
  name: string
  message: string
  /** The first lines of the stack (never the whole of it: it is shown on a phone and may travel in a screenshot). */
  stack: string
  at: number
}

export interface GlobalErrorUtils {
  getGlobalHandler?: () => (error: unknown, isFatal?: boolean) => void
  setGlobalHandler: (handler: (error: unknown, isFatal?: boolean) => void) => void
}

const STACK_LINES = 8
const MESSAGE_MAX = 400

export function describeError(error: unknown, now: number = Date.now()): FatalErrorInfo {
  const e = error as { name?: unknown; message?: unknown; stack?: unknown } | null | undefined
  const name = typeof e?.name === 'string' && e.name ? e.name : 'Error'
  let message = typeof e?.message === 'string' ? e.message : ''
  if (!message) {
    try { message = typeof error === 'string' ? error : JSON.stringify(error) ?? String(error) } catch { message = 'Unknown error' }
  }
  const stack = typeof e?.stack === 'string' ? e.stack.split('\n').slice(0, STACK_LINES).join('\n') : ''
  return { name, message: message.slice(0, MESSAGE_MAX), stack, at: now }
}

type Listener = () => void

export function createFatalStore() {
  let current: FatalErrorInfo | null = null
  const listeners = new Set<Listener>()
  const emit = () => listeners.forEach((l) => l())
  return {
    /** Keeps the FIRST fatal error only: whatever follows is usually fallout of it. */
    report(error: unknown, now?: number): FatalErrorInfo {
      if (!current) { current = describeError(error, now); emit() }
      return current
    },
    get: (): FatalErrorInfo | null => current,
    clear(): void { if (current) { current = null; emit() } },
    subscribe(listener: Listener): () => void { listeners.add(listener); return () => { listeners.delete(listener) } },
  }
}

export const fatalStore = createFatalStore()

/**
 * Replaces the global handler. A fatal error is recorded and logged and does not reach the previous (native fatal) handler; a
 * non-fatal one still does, so React Native's yellow/red boxes and error reporting behave as before. Safe to call twice.
 * Returns a function that puts the previous handler back.
 */
export function installGlobalErrorHandler(errorUtils: GlobalErrorUtils | null | undefined, store: Pick<ReturnType<typeof createFatalStore>, 'report'> = fatalStore, log: (...args: unknown[]) => void = console.error): () => void {
  if (!errorUtils || typeof errorUtils.setGlobalHandler !== 'function') return () => undefined
  const previous = errorUtils.getGlobalHandler?.()
  let busy = false
  errorUtils.setGlobalHandler((error, isFatal) => {
    if (isFatal) {
      if (busy) return
      busy = true
      try {
        store.report(error)
        log('[fatal]', error)
      } catch { /* recording must never throw out of the handler */ } finally { busy = false }
      return
    }
    previous?.(error, isFatal)
  })
  return () => { if (previous) errorUtils.setGlobalHandler(previous) }
}
