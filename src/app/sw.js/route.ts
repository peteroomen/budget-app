// Served from src/app so it ships in the Next build output. The repo-root
// public/ folder is not served in production (Vercel's framework root is src/).
import badge from '../_pwa/badge-96.png'
import icon from '../_pwa/icon-192.png'

export const dynamic = 'force-static'

const SOURCE = `
const CACHE = 'tide-v1'
const OFFLINE_URL = '/offline'

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(OFFLINE_URL)))
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

// Financial data must never be served stale: only immutable build assets are
// cached; navigations go to the network and fall back to a static offline page.
self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const hit = await cache.match(request)
        if (hit) return hit
        const res = await fetch(request)
        if (res.ok) cache.put(request, res.clone())
        return res
      })
    )
    return
  }

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE_URL)))
  }
})

self.addEventListener('push', (event) => {
  if (!event.data) return
  let payload
  try {
    payload = event.data.json()
  } catch (e) {
    payload = { title: 'Tide', body: event.data.text() }
  }
  const options = {
    body: payload.body || '',
    tag: payload.tag || undefined,
    data: { url: payload.url || '/' },
    icon: '${icon.src}',
    badge: '${badge.src}',
  }
  event.waitUntil(self.registration.showNotification(payload.title || 'Tide', options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || '/'
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          return client
            .focus()
            .then((c) => ('navigate' in c ? c.navigate(url) : c))
            .catch(() => self.clients.openWindow(url))
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(url)
    })
  )
})
`

export function GET() {
  return new Response(SOURCE, {
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Service-Worker-Allowed': '/',
      'Cache-Control': 'no-cache',
    },
  })
}
