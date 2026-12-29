/* Service worker: guarda la app en el celular y muestra las notificaciones push.
   La app NO cambia sola: sigue en su versión hasta que la persona toca "Actualizar"
   (el aviso aparece cuando el administrador libera la versión nueva). */
// G227: la lista no lleva los íconos de 512 (los pide el teléfono al instalar) ni las letras que casi nadie usa: la elegida se guarda al usarla.
//   'x/' ya es la página 'x/index.html': no se baja dos veces. 'no-cache' = pregunta si cambió; lo que ya bajó la página no se baja de nuevo.
const FILES = [
  './', 'legal.html', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/reserva.svg',
  'shared/core.css', 'shared/core.js', 'shared/adelanto.js', 'shared/tarde.js', 'shared/publica.js', 'shared/ayuda-mas.js', 'shared/errores.js', 'shared/cola.js', 'shared/empresa.js', 'shared/buscar.js', 'shared/limpiar.js', 'shared/equipos.js', 'shared/filtro.js', 'shared/vendor/letras/inter.woff2', 'shared/ui.js', 'shared/vendor/bootstrap-utilities.min.css', 'shared/seguro.js', 'shared/vitrina.js', 'shared/datos.js', 'shared/carga.js', 'shared/ayuda.js', 'shared/fechas.js', 'shared/midominio.js', 'shared/encargos.js', 'shared/garantias.js', 'shared/ficha.js', 'shared/arriendos.js', 'shared/ia.js', 'shared/est-motor.js', 'shared/est-importador.js', 'shared/est-links.js', 'shared/estudio.js', 'shared/recurrente.js', 'shared/cierre.js', 'shared/premium.js', 'shared/humano.js', 'shared/verificar.js', 'shared/pagos.js', 'shared/respaldo.js', 'shared/voz.js', 'shared/fotos.js', 'shared/auto.js', 'shared/barra.js', 'shared/tema.css', 'shared/iconos.js', 'shared/instalar.js', 'shared/config.js', 'shared/rubro.js', 'shared/cuenta.js', 'shared/avisos.js', 'shared/chat.js',
  'shared/agenda.js', 'shared/perfil.js', 'shared/dictado.js', 'shared/vendor/supabase.js', 'shared/vendor/qrcode.js', 'shared/qr.js', 'shared/modulos.js', 'shared/comprobante.js', 'shared/boleta.js', 'shared/impresora.js',
  'cliente/', 'cliente/cliente.js',
  'equipo/', 'equipo/equipo.js',
  'admin/', 'admin/admin.js',
  'b/', 'b/b.js', 'r/', 'r/r.js', 'registro/', 'registro/registro.js'
];

const META = 'meta';
const pedirVersion = () => fetch('version.json', { cache: 'no-store' }).then((r) => r.json()).then((j) => String(j.version));

async function versionActual() {
  const r = await (await caches.open(META)).match('actual');
  return r ? r.text() : null;
}

// G227 🔤 Las letras ya guardadas pasan de una versión a otra (la elegida sigue sirviendo sin internet). Si algún día cambia una letra, va con otro nombre.
async function traerLetras(c, pre) {
  for (const k of await caches.keys()) {
    if (!k.startsWith(pre)) continue;
    const v = await caches.open(k);
    for (const r of await v.keys()) if (/\/vendor\/letras\//.test(r.url) && !(await c.match(r))) await c.put(r, await v.match(r));
  }
}
async function instalarVersion(v) {
  const c = await caches.open('app-' + v);
  await c.addAll(FILES.map((f) => new Request(f, { cache: 'no-cache' })));
  await traerLetras(c, 'app-');
  await (await caches.open(META)).put('actual', new Response(v));
  const keys = await caches.keys();
  await Promise.all(keys.filter((k) => k !== META && k !== 'app-' + v).map((k) => caches.delete(k)));
  return v;
}

// G227: si ya hay un sw.js trabajando, el nuevo toma el mando al cerrar la app. Relevarlo con la app abierta dejaba a veces la recarga pegada (3 a 10 % en las pruebas).
//   La versión no espera por esto: "Actualizar" la baja con cualquiera de los dos.
self.addEventListener('install', (e) => {
  e.waitUntil(versionActual().then((v) => v || pedirVersion().then(instalarVersion)).catch((err) => cfxFalla(err, 'install')).then(() => self.registration.active || self.skipWaiting()));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// 🌐 Nombre de la tienda del dominio propio (lo manda la página); sin tienda, las notificaciones dicen Reservaki.
const nombreTienda = async () => { const r = await (await caches.open(META)).match('tienda'); return (r && await r.text()) || 'Reservaki'; };
self.addEventListener('message', (e) => {
  if (e.data && e.data.tipo === 'tienda') { e.waitUntil(caches.open(META).then((c) => c.put('tienda', new Response(String(e.data.nombre || ''))))); return; }
  if (!e.data || e.data.tipo !== 'actualizar') return;
  const port = e.ports && e.ports[0];
  e.waitUntil(pedirVersion().then(instalarVersion)
    .then((v) => port && port.postMessage({ ok: true, version: v }))
    .catch((err) => port && port.postMessage({ ok: false, error: String(err) })));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (/\/(version\.json|sw\.js)$/.test(url.pathname)) return;
  e.respondWith((async () => {
    const v = await versionActual();
    const c = v ? await caches.open('app-' + v) : null;
    const hit = c && (await c.match(e.request, { ignoreSearch: true }) || (/\/index\.html$/.test(url.pathname) && await c.match(url.pathname.replace(/index\.html$/, ''))));
    if (hit) return hit;
    try {
      const res = await fetch(e.request);
      if (res.ok && c && (/\/vendor\/letras\//.test(url.pathname) || FILES.some((f) => url.pathname.endsWith('/' + f) || url.pathname.endsWith(f)))) c.put(e.request, res.clone());
      return res;
    } catch (err) { return Response.error(); }
  })());
});

// Push del servidor (llega aunque la app esté cerrada).
// G61 a 📲 Confirma al servidor que el aviso llegó (así deja de reenviarlo). Sin red: el servidor reintenta.
function cfxAck(e, d) {
  if (!d || !d.ack || !/^https:\/\//.test(d.ackUrl || '')) return;
  e.waitUntil(fetch(d.ackUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: d.ackKey || '', Authorization: 'Bearer ' + (d.ackKey || '') }, body: JSON.stringify({ p_grupo: d.ack }) }).catch(() => {}));
}
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { title: e.data && e.data.text() }; }
  cfxAck(e, d);
  e.waitUntil(nombreTienda().catch(() => 'Reservaki').then((n) => self.registration.showNotification(d.title || '🔔 ' + n + ' · Nuevo aviso', {
    body: d.body || '', icon: 'icons/icon-192.png', badge: 'icons/badge.png', tag: d.tag, renotify: !!d.tag,
    data: { url: d.url || '' }, vibrate: [120, 60, 120]
  })));
});

// Al tocar la notificación: abre la app justo donde corresponde.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const ir = (e.notification.data && e.notification.data.url) || '';
  const destino = new URL('./' + (ir ? '?ir=' + encodeURIComponent(ir) : ''), self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) {
      if ('focus' in c && c.url.startsWith(self.registration.scope)) {
        c.postMessage({ tipo: 'ir', url: ir });
        return c.focus();
      }
    }
    return self.clients.openWindow(destino);
  }));
});

// >>> CFX fallas del service worker (no editar aquí: nucleo/sw-errores.js con sincronizar.py)
// G214 parte 4 · 🛟 Fallas del service worker (avisos push, instalar la app en el teléfono, tocar una notificación). Antes nadie las veía: aquí no hay página ni CFX_ERRORES.
//   Se las pasa a una página abierta (errores.js decide: apagado no hace nada). Si no hay ninguna (llegó un push con la app cerrada), van directo a la base con la dirección que trae el push.
//   Sin internet no es falla. Envuelve waitUntil: mira la falla y la deja seguir igual. sincronizar.py lo copia al final del sw.js de cada app.
async function cfxFalla(err, donde, push) {
  try {
    const m = String((err && err.message) || err || '').slice(0, 300), lista = donde === 'install' ? (typeof ARCHIVOS !== 'undefined' ? ARCHIVOS : typeof FILES !== 'undefined' ? FILES : typeof BASE !== 'undefined' ? BASE : []) : [];
    if (!m || navigator.onLine === false || /aún se está publicando|AbortError/.test(m)) return;
    const f = { m, d: 'sw.js · ' + donde, lista: lista.map((x) => new URL(x, self.registration.scope).href) };
    const [c] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (c) { c.postMessage({ cfxFalla: f }); return; }
    if (!push || !/^https:\/\/.+\/cfx_push_recibido$/.test(push.ackUrl || '') || /Failed to fetch|NetworkError|Load failed/i.test(m)) return;
    await fetch(push.ackUrl.replace(/cfx_push_recibido$/, 'cfx_error_lote'), { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: push.ackKey || '', Authorization: 'Bearer ' + (push.ackKey || '') },
      body: JSON.stringify({ p_lote: [{ t: 'js', m, d: f.d, b: 'service worker', n: 1 }] }) });
  } catch (e) { /* anotar nunca rompe el service worker */ }
}
(() => {
  try {
    const w0 = ExtendableEvent.prototype.waitUntil;
    ExtendableEvent.prototype.waitUntil = function (p) {
      let push = null; try { push = this.type === 'push' && this.data ? this.data.json() : null; } catch (e) { /* no era JSON */ }
      w0.call(this, Promise.resolve(p).then(() => {}, (e) => cfxFalla(e, this.type, push)));
      return w0.call(this, p);
    };
    self.addEventListener('error', (e) => { cfxFalla(e.error || e.message, 'error'); });
    self.addEventListener('unhandledrejection', (e) => { cfxFalla(e.reason, 'promesa'); });
  } catch (e) { /* navegador antiguo: igual que antes */ }
})();
// <<< CFX fallas del service worker
