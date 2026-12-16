// GoLandly web push worker (registered by lib/push/webPush.ts, in its own scope). It only draws the data-only messages
// the server sends and opens the member's vouchers on a tap: no Firebase SDK and no project config, so the same file
// serves landly-dev and landly-be752.
const PATH = /^\/member(?:\/vouchers\/[A-Za-z0-9_%~.-]{1,512})?$/

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = (event.data && event.data.json().data) || {}
  } catch {}
  // A push must always show something: Safari revokes the subscription of a worker that stays silent.
  event.waitUntil(
    self.registration.showNotification(data.title || 'GoLandly', {
      body: data.body || '',
      icon: '/icons/icon-192.png',
      lang: data.lang || undefined,
      dir: data.dir === 'rtl' || data.dir === 'ltr' ? data.dir : 'auto',
      data: { path: PATH.test(data.path) ? data.path : '/member' },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const stored = event.notification.data && event.notification.data.path
  const path = PATH.test(stored) ? stored : '/member'
  event.waitUntil(self.clients.openWindow(new URL(path, self.location.origin).href))
})
