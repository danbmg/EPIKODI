import { XMLParser } from 'fast-xml-parser';
import type { MediaKind } from '../shared/media';

export interface FeedEpisode {
  guid: string;
  title: string;
  description: string | null;
  publishedAt: number | null;
  duration: number | null;
  url: string;
  kind: MediaKind;
}

export interface Feed {
  title: string;
  author: string | null;
  description: string | null;
  imageUrl: string | null;
  link: string | null;
  episodes: FeedEpisode[];
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  textNodeName: '#text',
  cdataPropName: false,
  parseTagValue: false, // tout en texte : "2024" reste "2024", pas le nombre 2024
  trimValues: true,
  processEntities: true,
  htmlEntities: true,
});

type Node = Record<string, unknown>;

function asArray(value: unknown): unknown[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

// Texte d'un nœud (chaîne directe, ou `#text` quand le nœud a aussi des attributs).
function text(value: unknown): string | null {
  const first = asArray(value)[0];
  if (typeof first === 'string') return first.trim() || null;
  if (typeof first === 'number') return String(first);
  if (first && typeof first === 'object' && '#text' in first) return text((first as Node)['#text']);
  return null;
}

function attribute(value: unknown, name: string): string | null {
  const first = asArray(value)[0];
  if (first && typeof first === 'object') {
    const attr = (first as Node)[`@${name}`];
    return typeof attr === 'string' && attr.trim() !== '' ? attr.trim() : null;
  }
  return null;
}

// Les descriptions sont souvent en HTML : on n'en garde que le texte.
export function stripHtml(html: string | null): string | null {
  if (!html) return null;
  const plain = html
    .replace(/<(br|p|div|li)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
  return plain || null;
}

// Durée iTunes : "1:02:03", "02:03" ou un nombre de secondes.
export function parseDuration(value: string | null): number | null {
  if (!value) return null;
  const parts = value.trim().split(':').map(Number);
  if (parts.length === 0 || parts.length > 3 || parts.some((part) => !Number.isFinite(part) || part < 0)) return null;
  const seconds = parts.reduce((total, part) => total * 60 + part, 0);
  return seconds > 0 ? seconds : null;
}

function parseDate(value: string | null): number | null {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function isHttpUrl(value: string | null): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

// Vidéo si le type MIME (ou l'extension) l'indique, audio sinon.
function episodeKind(type: string | null, url: string): MediaKind {
  if (type?.startsWith('video/')) return 'video';
  if (type?.startsWith('audio/')) return 'audio';
  return /\.(mp4|m4v|mov|webm|mkv)(\?|$)/i.test(url) ? 'video' : 'audio';
}

// Lit un flux RSS 2.0 de podcast. Lève une erreur si ce n'est pas un flux RSS.
export function parseFeed(xml: string): Feed {
  let document: Node;
  try {
    document = parser.parse(xml, true) as Node;
  } catch {
    throw new Error('not valid XML');
  }
  const rss = document.rss as Node | undefined;
  const channel = asArray(rss?.channel)[0] as Node | undefined;
  if (!channel) throw new Error('no RSS channel');

  const episodes: FeedEpisode[] = [];
  for (const raw of asArray(channel.item)) {
    const item = raw as Node;
    const url = attribute(item.enclosure, 'url');
    if (!isHttpUrl(url)) continue; // pas de fichier à lire
    const type = attribute(item.enclosure, 'type');
    episodes.push({
      guid: text(item.guid) ?? url,
      title: text(item.title) ?? text(item['itunes:title']) ?? 'Untitled episode',
      description: stripHtml(text(item['itunes:summary']) ?? text(item.description) ?? text(item['content:encoded'])),
      publishedAt: parseDate(text(item.pubDate)),
      duration: parseDuration(text(item['itunes:duration'])),
      url,
      kind: episodeKind(type, url),
    });
  }

  const image = attribute(channel['itunes:image'], 'href') ?? text((asArray(channel.image)[0] as Node | undefined)?.url);
  return {
    title: text(channel.title) ?? 'Untitled podcast',
    author: text(channel['itunes:author']) ?? text(channel.managingEditor),
    description: stripHtml(text(channel.description) ?? text(channel['itunes:summary'])),
    imageUrl: isHttpUrl(image) ? image : null,
    link: isHttpUrl(text(channel.link)) ? text(channel.link) : null,
    episodes,
  };
}
