import { protocol } from 'electron';
import fs from 'node:fs/promises';
import type { MediaLibrary } from './library';

// Protocole interne `epikodi://` : la page n'a pas accès au disque, elle demande les fichiers par id.
//   epikodi://thumb/<id>  → miniature d'une vidéo
export const SCHEME = 'epikodi';

// À appeler avant l'événement `ready`.
export function registerSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
  ]);
}

const notFound = () => new Response('Not found', { status: 404 });

export function handleProtocol(library: MediaLibrary): void {
  protocol.handle(SCHEME, async (request) => {
    const url = new URL(request.url);
    const id = Number(url.pathname.slice(1));
    if (!Number.isInteger(id)) return notFound();

    if (url.host === 'thumb') {
      const thumbnail = library.getMedia(id)?.thumbnail;
      if (!thumbnail) return notFound();
      const data = await fs.readFile(thumbnail).catch(() => null);
      if (!data) return notFound();
      return new Response(data, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-cache' } });
    }
    return notFound();
  });
}
