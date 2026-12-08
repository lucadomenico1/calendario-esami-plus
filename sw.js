/**
 * Service worker di Calendario Esami PLUS.
 *
 * - File dell'app (stessa origine): network-first, cosi' si vede sempre
 *   l'ultima versione e la cache serve solo offline.
 * - Librerie e font da CDN: cache-first, perche' i loro URL sono versionati.
 */
const CACHE_VERSION = 'v13';
const CACHE_NAME = 'calendario-plus-' + CACHE_VERSION;

const APP_SHELL = [
    './',
    './index.html',
    './style.css?v=13',
    './parser.js?v=13',
    './app.js?v=13',
    './manifest.json',
    './logo.png',
    './calendario/calendario.pdf'
];

const CDN_HOSTS = ['cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.addAll(APP_SHELL))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
            .then(() => self.clients.claim())
    );
});

function cacheResponse(request, response) {
    if (response && (response.ok || response.type === 'opaque')) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
    }
    return response;
}

self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET') return;

    const url = new URL(request.url);

    if (url.origin === self.location.origin) {
        event.respondWith(
            fetch(request)
                .then((response) => cacheResponse(request, response))
                .catch(() => caches.match(request, { ignoreSearch: url.pathname.endsWith('/') })
                    .then((cached) => cached || caches.match('./index.html')))
        );
        return;
    }

    if (CDN_HOSTS.includes(url.hostname)) {
        event.respondWith(
            caches.match(request).then((cached) => cached || fetch(request).then((response) => cacheResponse(request, response)))
        );
    }
});
