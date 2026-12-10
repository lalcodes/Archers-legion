self.addEventListener('message', (event) => {
  const action = event.data?.type;
  const reply = event.ports[0];
  if (!reply || !event.source?.id || (action !== 'CHECK_UPDATE' && action !== 'APPLY_UPDATE')) return;

  event.waitUntil((async () => {
    try {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const appWindows = windows.filter((client) => client.url.startsWith(self.registration.scope));
      // One tab cannot determine whether another tab has work in its memory cache.
      const ready = appWindows.length === 1 && appWindows[0].id === event.source.id;
      if (ready && action === 'APPLY_UPDATE') await self.skipWaiting();
      reply.postMessage(ready);
    } catch {
      reply.postMessage(false);
    }
  })());
});
