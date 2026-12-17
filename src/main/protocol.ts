import { protocol } from 'electron';
import { fileResponse } from './fileResponse';
import type { MediaLibrary } from './library';

// Protocole interne `epikodi://` : la page n'a pas accès au disque, elle demande les fichiers par id.
//   epikodi://media/<id>  → le fichier vidéo / audio (streaming avec plages d'octets)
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
    const item = Number.isInteger(id) ? library.getMedia(id) : undefined;
    if (!item) return notFound();

    if (url.host === 'media') return fileResponse(item.path, request.headers.get('Range'));
    if (url.host === 'thumb' && item.thumbnail) {
      const response = await fileResponse(item.thumbnail, null);
      response.headers.set('Cache-Control', 'no-cache');
      return response;
    }
    return notFound();
  });
}
