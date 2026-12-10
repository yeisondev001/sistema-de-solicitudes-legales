// Papiniano instalado en el celular: este archivo solo permite instalarlo. No guarda páginas ni datos de nadie
// (los expedientes y las cuentas nunca quedan en el equipo): todo sigue pidiéndose al servidor.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', () => {})
