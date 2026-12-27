// Geen toegang (meer): de sleutel van de groep en bewaarde pagina's van dit toestel halen.
localStorage.removeItem('firn-groep');
navigator.serviceWorker?.getRegistrations().then(l => l.forEach(r => r.unregister())).catch(() => {});
globalThis.caches?.keys().then(l => l.forEach(k => caches.delete(k))).catch(() => {});
