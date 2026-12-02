// pulse/basic/web/venda-direta/sw.js
// VERSÃO V3 - CORREÇÃO PIX

// === LÓGICA DO idbKeyval ===
const DB_NAME = 'venda-direta-db';
const STORE_NAME = 'keyval-store';

function openDb() {
    return new Promise((resolve, reject) => {
        if (!('indexedDB' in self)) { 
            reject(new Error("IndexedDB not supported in this context (Service Worker)."));
            return;
        }
        const request = self.indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME);
            }
        };
        request.onsuccess = (event) => resolve(event.target.result);
        request.onerror = (event) => reject(event.target.error);
    });
}

const idbKeyval = {
    async get(key) {
        const db = await openDb();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const request = store.get(key);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    },
    async set(key, val) {
        const db = await openDb();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            const request = store.put(val, key);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            request.onerror = () => reject(request.error);
        });
    },
    async del(key) {
        const db = await openDb();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            const request = store.delete(key);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            request.onerror = () => reject(request.error);
        });
    }
};

// Configurações (dinâmicas a partir do escopo real do SW, compatível com domínio raiz e subpasta)
const PEDIDO_PENDENTE_KEY = 'pedido_pendente_venda_direta';
const isProduction = self.location.hostname !== 'localhost' && self.location.hostname !== '127.0.0.1';
const SW_DIR = self.location.pathname.replace(/\/sw\.js.*$/, ''); // ex: "/venda-direta" ou "/pulse/web/venda-direta"
const ROOT_PREFIX = SW_DIR.replace(/\/venda-direta$/, ''); // ex: "" em catalogos.oncode.app.br ou "/pulse/web"
const URL_API = ROOT_PREFIX ? `${ROOT_PREFIX}/index.php` : '';
const URL_BASE_WEB = ROOT_PREFIX;

const getLojaId = () => {
    const pathname = self.location.pathname;
    const segments = pathname.split('/').filter(p => p);
    const lojaPath = segments[segments.length - 2];
    // ⚠️ Ajuste conforme a loja ativa. Para "Top Construções":
    // usuario_id = 5e449fee-4486-4536-a64f-74aed38a6987
    const lojaMap = {
        'catalogo': 'a99a38a9-e368-4a47-a4bd-02ba3bacaa76',
        'alexbird': '5eb98116-77c2-4a01-bd60-50db21eaa206',
        'victor': '0b633731-25a1-4991-b1c4-c46acc6bce06',
        'venda-direta': '5e449fee-4486-4536-a64f-74aed38a6987',
        'top-construcoes': '5e449fee-4486-4536-a64f-74aed38a6987',
    };
    return lojaMap[lojaPath] || lojaMap['venda-direta'];
};

const ID_USUARIO_LOJA = getLojaId();
const API_PRODUTO_URL = `${URL_API}/api/produto?usuario_id=${ID_USUARIO_LOJA}`;
const API_PEDIDO_URL = `${URL_API}/api/pedido`;

// 🔥 ATUALIZAÇÃO: Versão v27 - Network First para HTML/JS/CSS em qualquer domínio
const CACHE_NAME = 'venda-direta-cache-v27'; 

const APP_SHELL_FILES = [
    `${SW_DIR}/`,
    `${SW_DIR}/index.html`,
    `${SW_DIR}/js/app.js`,
    `${SW_DIR}/js/pix.js`,
    `${SW_DIR}/js/gateway-pagamento.js`,
    `${SW_DIR}/js/order.js`,
    `${SW_DIR}/style.css`,
    `${SW_DIR}/manifest.json`,
    `${SW_DIR}/js/idb-keyval.js`,
];

// Install
self.addEventListener('install', event => {
    console.log('[SW] Instalando versão:', CACHE_NAME);
    event.waitUntil(
        caches.open(CACHE_NAME).then(async (cache) => {
            await cache.addAll(APP_SHELL_FILES).catch(err => 
                console.error('[SW] Falha ao cachear App Shell:', err)
            );
            try {
                await cache.add(API_PRODUTO_URL);
            } catch (err) {
                console.warn(`[SW] Falha ao cachear API inicial:`, err);
            }
        }).then(() => self.skipWaiting())
    );
});

// Fetch
self.addEventListener('fetch', event => {
    const url = new URL(event.request.url);

    if (event.request.method !== 'GET') return;

    // 1. API Produtos (Stale-While-Revalidate)
    if (event.request.url === API_PRODUTO_URL) {
        event.respondWith(
            caches.open(CACHE_NAME).then(cache => {
                return cache.match(event.request).then(cachedResponse => {
                    const fetchPromise = fetch(event.request).then(networkResponse => {
                        if (networkResponse.ok) cache.put(event.request, networkResponse.clone());
                        return networkResponse;
                    }).catch(() => {});
                    return cachedResponse || fetchPromise;
                });
            })
        );
        return;
    }

    // 2. Outras APIs (NETWORK-ONLY)
    if (url.pathname.includes('/api/')) {
        event.respondWith(
            fetch(event.request).catch(err => {
                return new Response(JSON.stringify({
                    sucesso: false,
                    erro: 'Offline - Sem conexão para esta operação'
                }), {
                    status: 503, 
                    headers: { 'Content-Type': 'application/json' }
                });
            })
        );
        return;
    }

    // 3. Imagens
    if (url.hostname === 'via.placeholder.com' || event.request.destination === 'image') {
        event.respondWith(
            caches.open(CACHE_NAME).then(cache => {
                return fetch(event.request)
                    .then(networkResponse => {
                        if (networkResponse.ok) cache.put(event.request, networkResponse.clone());
                        return networkResponse;
                    })
                    .catch(() => cache.match(event.request) || new Response('', { status: 404 }));
            })
        );
        return;
    }

    // 4. HTML, JS e CSS sempre Network First (nunca prende código antigo em cache)
    const isCodeOrHtml =
        event.request.mode === 'navigate' ||
        event.request.destination === 'document' ||
        event.request.destination === 'script' ||
        event.request.destination === 'style' ||
        url.pathname.endsWith('/') ||
        url.pathname.endsWith('.html') ||
        url.pathname.endsWith('.js') ||
        url.pathname.endsWith('.css');

    if (isCodeOrHtml) {
        event.respondWith(
            fetch(event.request, { cache: 'no-cache' })
                .then(networkResponse => {
                    if (networkResponse.ok) {
                        const responseToCache = networkResponse.clone();
                        caches.open(CACHE_NAME).then(cache => cache.put(event.request, responseToCache));
                    }
                    return networkResponse;
                })
                .catch(() => caches.match(event.request))
        );
        return;
    }

    // 5. Cache First (Padrão)
    event.respondWith(
        caches.match(event.request).then(response => {
            return response || fetch(event.request).then(networkResponse => {
                if (networkResponse.ok) {
                    caches.open(CACHE_NAME).then(cache => cache.put(event.request, networkResponse.clone()));
                }
                return networkResponse;
            });
        })
    );
});

// Sync
self.addEventListener('sync', event => {
    if (event.tag === 'sync-novo-pedido') {
        event.waitUntil(enviarPedidosPendentes());
    }
});

async function enviarPedidosPendentes() {
    let pedidos;
    try {
        pedidos = await idbKeyval.get(PEDIDO_PENDENTE_KEY);
    } catch (err) { return; }

    if (pedidos && Array.isArray(pedidos) && pedidos.length > 0) {
        console.log(`[SW] 🔄 Sincronizando ${pedidos.length} pedidos pendentes...`);
        
        const pedidosRestantes = [...pedidos];
        const processadosComSucesso = [];
        const erros = [];

        for (const pedido of pedidos) {
            try {
                const response = await fetch(API_PEDIDO_URL, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                    body: JSON.stringify(pedido)
                });

                if (response.ok) {
                    const responseData = await response.json();
                    processadosComSucesso.push(pedido.id_local);
                    
                    // Remove do array de controle
                    const index = pedidosRestantes.findIndex(p => p.id_local === pedido.id_local);
                    if (index > -1) pedidosRestantes.splice(index, 1);
                    
                    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
                    clients.forEach(client => client.postMessage({ type: 'SYNC_SUCCESS', pedido: responseData, id_local: pedido.id_local }));
                } else {
                    const errorText = await response.text();
                    erros.push({ id_local: pedido.id_local, error: errorText });
                }
            } catch (error) {
                erros.push({ id_local: pedido.id_local, error: error.message });
            }
        }

        // Atualiza a lista no IndexedDB (apenas os que falharam continuam lá)
        if (pedidosRestantes.length === 0) {
            await idbKeyval.del(PEDIDO_PENDENTE_KEY);
        } else {
            await idbKeyval.set(PEDIDO_PENDENTE_KEY, pedidosRestantes);
        }

        if (erros.length > 0) {
            const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
            clients.forEach(client => client.postMessage({ 
                type: 'SYNC_PARTIAL_ERROR', 
                total: pedidos.length, 
                sucesso: processadosComSucesso.length, 
                erros: erros.length 
            }));
        }
    } else if (pedidos && !Array.isArray(pedidos)) {
        // Fallback para versão anterior (objeto único)
        const lista = [pedidos];
        await idbKeyval.set(PEDIDO_PENDENTE_KEY, lista);
        return enviarPedidosPendentes();
    }
}

self.addEventListener('message', event => {
    if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(cacheNames => {
            return Promise.all(
                cacheNames.map(cacheName => {
                    if (cacheName !== CACHE_NAME) return caches.delete(cacheName);
                })
            );
        }).then(() => self.clients.claim())
    );
});