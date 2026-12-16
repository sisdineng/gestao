if ('serviceWorker' in navigator) {
  const currentScript = document.currentScript;
  if (currentScript && currentScript.src) {
    const serviceWorkerUrl = new URL('../service-worker.js', currentScript.src);
    navigator.serviceWorker.register(serviceWorkerUrl.href, { updateViaCache: 'none' })
      .catch(error => {
        console.error('Não foi possível ativar o cache local das páginas:', error);
      });
  }
}

// ========================================================================
// CacheDB — Wrapper IndexedDB simples para cache de API (dados, não assets)
// ========================================================================
const CACHE_DB_NAME = 'gestao-api-cache';
const CACHE_DB_VERSION = 1;
const CACHE_STORE_NAME = 'responses';

let cacheDBPromise = null;

function openCacheDB() {
  if (cacheDBPromise) return cacheDBPromise;
  cacheDBPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(CACHE_DB_NAME, CACHE_DB_VERSION);
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(CACHE_STORE_NAME)) {
        db.createObjectStore(CACHE_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return cacheDBPromise;
}

window.CacheDB = {
  async get(key) {
    try {
      const db = await openCacheDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(CACHE_STORE_NAME, 'readonly');
        const store = tx.objectStore(CACHE_STORE_NAME);
        const request = store.get(key);
        request.onsuccess = () => {
          const entry = request.result;
          if (entry && entry.expires > Date.now()) {
            resolve(entry.data);
          } else {
            resolve(null);
          }
        };
        request.onerror = () => resolve(null);
      });
    } catch {
      return null; // IndexedDB não disponível
    }
  },

  async set(key, data, ttlMs = 300000) { // 5 min default
    try {
      const db = await openCacheDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(CACHE_STORE_NAME, 'readwrite');
        const store = tx.objectStore(CACHE_STORE_NAME);
        store.put({ data, expires: Date.now() + ttlMs }, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve(); // não falha a app
      });
    } catch {
      // IndexedDB não disponível ou cheio
    }
  },

  async delete(key) {
    try {
      const db = await openCacheDB();
      const tx = db.transaction(CACHE_STORE_NAME, 'readwrite');
      tx.objectStore(CACHE_STORE_NAME).delete(key);
    } catch { /* ignora */ }
  },

  async clear() {
    try {
      const db = await openCacheDB();
      const tx = db.transaction(CACHE_STORE_NAME, 'readwrite');
      tx.objectStore(CACHE_STORE_NAME).clear();
    } catch { /* ignora */ }
  }
};
