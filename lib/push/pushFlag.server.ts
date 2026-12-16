import 'server-only'

/**
 * The server-only launch switch. Only the exact value "true" turns push on, so a deployment that never set it
 * (Production until the store binaries ship) registers nothing and sends nothing.
 */
export function isPushEnabled(): boolean {
  return process.env.LANDLY_PUSH_ENABLED === 'true'
}
