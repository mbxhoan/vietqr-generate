// Tăng VERSION mỗi khi đổi bất kỳ file nào trong SHELL.
const VERSION = 'v3';
const CACHE = `vietqr-${VERSION}`;
const SHELL = [
  './', './index.html', './css/app.css', './manifest.webmanifest',
  './js/app.js', './js/state.js', './js/store.js', './js/verify.js', './js/data/banks.js',
  './js/core/amount.js', './js/core/banks.js', './js/core/csv.js', './js/core/parser.js', './js/core/text.js', './js/core/validate.js', './js/core/vietqr.js',
  './js/ui/batch.js', './js/ui/common.js', './js/ui/dialogs.js', './js/ui/dom.js', './js/ui/editor.js', './js/ui/form.js', './js/ui/history.js', './js/ui/qr.js',
  './vendor/qrcode-generator.mjs', './vendor/xlsx.full.min.js',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable.png',
  './templates/vietqr_salary_batch_template.xlsx',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('vietqr-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // Không bao giờ cache kết quả xác minh hay tài nguyên bên ngoài.
  if (event.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/api/')) return;
  event.respondWith(caches.open(CACHE).then(async (cache) => {
    const hit = await cache.match(event.request, { ignoreSearch: true })
      || (event.request.mode === 'navigate' ? await cache.match('./index.html') : null);
    return hit || fetch(event.request);
  }));
});
