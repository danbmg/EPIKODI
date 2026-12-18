import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

export type Route =
  | { body: string; type?: string; status?: number }
  | { file: string; type?: string; headers?: Record<string, string> }
  | { handler: (url: URL) => Route };

export interface TestServer {
  url: string;
  // Sert `route` à l'adresse `pathname` (remplace une route existante).
  set(pathname: string, route: Route): void;
  remove(pathname: string): void;
  requests: string[];
  close(): Promise<void>;
}

const TYPES: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.ts': 'video/mp2t',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
};

// Petit serveur HTTP local pour les tests (flux RSS, fichiers audio/vidéo avec plages d'octets, API simulées).
export async function startServer(): Promise<TestServer> {
  const routes = new Map<string, Route>();
  const requests: string[] = [];
  const server = http.createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    requests.push(url.pathname + url.search);
    let route = routes.get(url.pathname);
    while (route && 'handler' in route) route = route.handler(url);
    response.setHeader('Access-Control-Allow-Origin', '*');
    if (!route) {
      response.writeHead(404).end('Not found');
      return;
    }
    if ('body' in route) {
      response.writeHead(route.status ?? 200, { 'Content-Type': route.type ?? 'text/plain; charset=utf-8' }).end(route.body);
      return;
    }
    const size = fs.statSync(route.file).size;
    const type = route.type ?? TYPES[path.extname(route.file)] ?? 'application/octet-stream';
    for (const [name, value] of Object.entries(route.headers ?? {})) response.setHeader(name, value);
    const match = request.headers.range?.match(/bytes=(\d*)-(\d*)/);
    if (match && match[1] !== '') {
      const start = Number(match[1]);
      const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
      response.writeHead(206, { 'Content-Type': type, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes' });
      fs.createReadStream(route.file, { start, end }).pipe(response);
      return;
    }
    response.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'Accept-Ranges': 'bytes' });
    fs.createReadStream(route.file).pipe(response);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    set: (pathname, route) => routes.set(pathname, route),
    remove: (pathname) => routes.delete(pathname),
    requests,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
