import type { Db } from './database';
import { UserError } from './errors';
import type { Fetcher } from './podcasts';
import type { MediaKind, Stream } from '../shared/media';

const PROBE_TIMEOUT_MS = 10_000;
const AUDIO_EXTENSIONS = /\.(mp3|aac|m4a|ogg|oga|opus|flac|wav)$/i;

const STREAM_COLUMNS = 'id, url, title, kind, added_at AS addedAt, last_played_at AS lastPlayedAt';

// Adresse de flux valide (http / https), ou erreur lisible.
export function cleanStreamUrl(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') throw new UserError('Enter the address of the stream.');
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new UserError('This is not a valid address. It should look like https://example.com/live.m3u8');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new UserError('Only http:// and https:// streams are supported.');
  return url.href;
}

// Audio ou vidéo, d'après le type annoncé par le serveur puis l'extension. HLS est traité comme une vidéo
// (le lecteur passe en affichage audio si le flux n'a pas d'image).
export function streamKind(contentType: string | null, url: string): MediaKind {
  const type = (contentType ?? '').split(';')[0].trim().toLowerCase();
  if (type.includes('mpegurl')) return 'video';
  if (type.startsWith('audio/') || type === 'application/ogg') return 'audio';
  if (type.startsWith('video/')) return 'video';
  return AUDIO_EXTENSIONS.test(new URL(url).pathname) ? 'audio' : 'video';
}

// Titre lisible : nom de la station (radios Icecast/Shoutcast), sinon le nom du fichier, sinon le serveur.
export function streamTitle(url: string, icyName: string | null): string {
  if (icyName?.trim()) return icyName.trim();
  const { pathname, hostname } = new URL(url);
  const last = decodeURIComponent(pathname.split('/').filter(Boolean).pop() ?? '');
  const name = last.replace(/\.[a-z0-9]{2,5}$/i, '');
  return name && !/^(index|playlist|master|stream|live)$/i.test(name) ? name : hostname;
}

// Flux ouverts par leur adresse : vérifiés avant lecture, puis gardés dans la liste des flux récents.
export class StreamStore {
  constructor(
    private readonly db: Db,
    private readonly fetcher: Fetcher = (url, init) => fetch(url, init),
  ) {}

  list(): Stream[] {
    return this.db.prepare(`SELECT ${STREAM_COLUMNS} FROM streams ORDER BY last_played_at DESC, added_at DESC`).all() as Stream[];
  }

  // Contacte le serveur (sans tout télécharger : une radio ne s'arrête jamais), puis enregistre le flux.
  async open(value: unknown, now = Date.now()): Promise<Stream> {
    const url = cleanStreamUrl(value);
    let response: Response;
    try {
      response = await this.fetcher(url, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    } catch (error) {
      const reason = error instanceof Error && error.name === 'TimeoutError' ? 'the server did not answer in time' : describeNetworkError(error);
      throw new UserError(`Could not open the stream: ${reason}.`);
    }
    await response.body?.cancel().catch(() => {});
    if (!response.ok) throw new UserError(`Could not open the stream: the server answered ${response.status}.`);

    const kind = streamKind(response.headers.get('content-type'), url);
    const title = streamTitle(url, response.headers.get('icy-name'));
    this.db
      .prepare(
        `INSERT INTO streams (url, title, kind, added_at, last_played_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (url) DO UPDATE SET title = excluded.title, kind = excluded.kind, last_played_at = excluded.last_played_at`,
      )
      .run(url, title, kind, now, now);
    return this.db.prepare(`SELECT ${STREAM_COLUMNS} FROM streams WHERE url = ?`).get(url) as Stream;
  }

  remove(id: number): void {
    this.db.prepare('DELETE FROM streams WHERE id = ?').run(id);
  }
}

// Erreurs réseau de Chromium (net.fetch) → explication lisible.
const CHROMIUM_ERRORS: [RegExp, string][] = [
  [/ERR_NAME_NOT_RESOLVED|ERR_NAME_RESOLUTION_FAILED/, 'the server could not be found'],
  [/ERR_CONNECTION_REFUSED/, 'the connection was refused'],
  [/ERR_INTERNET_DISCONNECTED/, 'you are offline'],
  [/ERR_(CONNECTION_)?TIMED_OUT/, 'the server did not answer in time'],
  [/ERR_ADDRESS_UNREACHABLE|ERR_NETWORK_CHANGED|ERR_CONNECTION_(RESET|CLOSED|FAILED)/, 'the server cannot be reached'],
  [/ERR_CERT_|ERR_SSL_/, 'the secure connection failed (invalid certificate)'],
  [/ERR_UNSAFE_PORT|bad port/, 'this port is not allowed'],
];

export function describeNetworkError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  for (const [pattern, text] of CHROMIUM_ERRORS) if (pattern.test(error.message)) return text;
  // fetch de Node (undici) cache la vraie raison (DNS, connexion refusée…) dans `cause`.
  const cause = (error as Error & { cause?: { code?: string; message?: string } }).cause;
  if (cause?.code === 'ENOTFOUND') return 'the server could not be found';
  if (cause?.code === 'ECONNREFUSED') return 'the connection was refused';
  return cause?.message ?? error.message;
}
