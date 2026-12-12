/* Sukoon Bayaan reader app — offline service worker.
   App shell: cache-first with background refresh.
   Story images: runtime cache-first (opaque responses OK), capped.
   Blogger feed: network only (the app stores story data itself). */
var CACHE = 'sukoon-bayaan-app-v2';
var IMG_CACHE = 'sukoon-bayaan-images-v1';
var IMG_CACHE_MAX = 300;
var SHELL = ['./', 'index.html', 'calculator.html', 'manifest.webmanifest', 'icon.svg'];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) { return cache.addAll(SHELL); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return (key === CACHE || key === IMG_CACHE) ? null : caches.delete(key);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

function trimImageCache() {
  return caches.open(IMG_CACHE).then(function (cache) {
    return cache.keys().then(function (keys) {
      if (keys.length <= IMG_CACHE_MAX) return null;
      var excess = keys.slice(0, keys.length - IMG_CACHE_MAX);
      return Promise.all(excess.map(function (req) { return cache.delete(req); }));
    });
  }).catch(function () { return null; });
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }

  /* Blogger feed (JSONP): always network, never cache. */
  if (url.hostname === 'sukoonbayaan.blogspot.com' && url.pathname.indexOf('/feeds/') === 0) {
    return; /* default network handling */
  }

  var sameOrigin = url.origin === self.location.origin;
  var isImage = req.destination === 'image' ||
    url.hostname.indexOf('googleusercontent.com') !== -1 ||
    url.hostname === 'upload.wikimedia.org';

  if (isImage && !sameOrigin) {
    /* Story images: cache-first so read stories stay readable offline. */
    event.respondWith(
      caches.open(IMG_CACHE).then(function (cache) {
        return cache.match(req, { ignoreSearch: false }).then(function (cached) {
          if (cached) return cached;
          return fetch(req).then(function (response) {
            if (response && (response.ok || response.type === 'opaque')) {
              cache.put(req, response.clone()).then(trimImageCache);
            }
            return response;
          });
        });
      })
    );
    return;
  }

  if (sameOrigin) {
    /* App shell: cache-first, refresh in background (updates arrive when online). */
    event.respondWith(
      caches.match(req, { ignoreSearch: true }).then(function (cached) {
        var network = fetch(req).then(function (response) {
          if (response && response.ok) {
            var copy = response.clone();
            caches.open(CACHE).then(function (cache) { cache.put(req, copy); });
          }
          return response;
        }).catch(function () { return cached; });
        if (cached) return cached;
        return network.then(function (response) {
          if (response) return response;
          if (req.mode === 'navigate') return caches.match('index.html');
          return response;
        });
      })
    );
    return;
  }
  /* Anything else: plain network. */
});
