// The service worker: a copy of the app's own files, so it opens without internet.
// vite.config.ts fills in the two placeholders. Your projects are NOT in here; they are in IndexedDB.

const CACHE = 'project-memory-__VERSION__'
const FILES = [/* FILES */]

self.addEventListener('install', (event) => event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))))
self.addEventListener('activate', (event) =>
  event.waitUntil(caches.keys().then((names) => Promise.all(names.filter((n) => n.startsWith('project-memory-') && n !== CACHE).map((n) => caches.delete(n))))))

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return
  // The page itself: newest version if online, the saved one if not. Its other files have
  // a fingerprint in their name and never change, so the saved copy is always right.
  // "ignoreVary" because some servers claim their files depend on request headers; ours do not.
  event.respondWith(request.mode === 'navigate'
    ? fetch(request).catch(async () => (await (await caches.open(CACHE)).match('./', { ignoreVary: true })) ?? Response.error())
    : caches.open(CACHE).then(async (cache) => (await cache.match(request, { ignoreVary: true })) ?? fetch(request)))
})
