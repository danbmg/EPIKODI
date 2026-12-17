import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';

// Sous-ensemble de la sortie JSON de `ffprobe -show_format -show_streams` qui nous intéresse.
export interface ProbeData {
  format?: { duration?: string; tags?: Record<string, string> };
  streams?: {
    codec_type?: string;
    codec_name?: string;
    width?: number;
    height?: number;
    duration?: string;
    tags?: Record<string, string>;
    disposition?: { attached_pic?: number };
  }[];
}

export interface MediaMetadata {
  title: string | null;
  artist: string | null;
  album: string | null;
  duration: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  width: number | null;
  height: number | null;
}

function positive(value: string | number | undefined): number | null {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

// Tags du conteneur puis des flux (Ogg/Opus les met sur le flux), clés en minuscules.
function collectTags(data: ProbeData): Map<string, string> {
  const tags = new Map<string, string>();
  const sources = [data.format?.tags, ...(data.streams ?? []).map((stream) => stream.tags)];
  for (const source of sources) {
    for (const [key, value] of Object.entries(source ?? {})) {
      const name = key.toLowerCase();
      if (!tags.has(name) && value.trim() !== '') tags.set(name, value.trim());
    }
  }
  return tags;
}

// Extrait les infos utiles de la sortie ffprobe.
export function parseProbe(data: ProbeData): MediaMetadata {
  const streams = data.streams ?? [];
  // Une pochette d'album (mp3, m4a…) apparaît comme un flux vidéo "attached_pic" : on l'ignore.
  const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const audio = streams.find((s) => s.codec_type === 'audio');
  const tags = collectTags(data);
  const streamDurations = streams.map((s) => positive(s.duration) ?? 0);

  return {
    title: tags.get('title') ?? null,
    artist: tags.get('artist') ?? tags.get('album_artist') ?? null,
    album: tags.get('album') ?? null,
    duration: positive(data.format?.duration) ?? positive(Math.max(0, ...streamDurations)),
    videoCodec: video?.codec_name ?? null,
    audioCodec: audio?.codec_name ?? null,
    width: positive(video?.width),
    height: positive(video?.height),
  };
}

// Moment de la vidéo utilisé pour la miniature : 10 % de la durée, au plus 30 s (évite les génériques noirs).
export function thumbnailTime(duration: number | null): number {
  if (!duration) return 0;
  return Math.min(duration * 0.1, 30);
}

function run(binary: string, args: string[], timeout: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(binary, args, { timeout, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        const detail = stderr.trim().split('\n').pop() || error.message;
        reject(new Error(error.killed ? `timed out after ${timeout / 1000}s` : detail));
      } else {
        resolve(stdout);
      }
    });
  });
}

export interface MediaTools {
  probe(file: string): Promise<ProbeData>;
  thumbnail(file: string, output: string, atSeconds: number): Promise<void>;
}

// Outils réels, basés sur les binaires ffprobe et ffmpeg (null si absents pour cette plateforme).
export function createMediaTools(ffmpegPath: string | null, ffprobePath: string | null): MediaTools {
  if (!ffmpegPath || !ffprobePath) {
    const unavailable = () => Promise.reject(new Error('FFmpeg is not available on this platform'));
    return { probe: unavailable, thumbnail: unavailable };
  }
  return {
    async probe(file) {
      const stdout = await run(ffprobePath, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], 20_000);
      return JSON.parse(stdout) as ProbeData;
    },

    async thumbnail(file, output, atSeconds) {
      // Écrit dans un fichier temporaire puis renomme : jamais de miniature à moitié écrite.
      const temporary = `${output}.tmp.jpg`;
      const grab = (at: number) =>
        run(
          ffmpegPath,
          ['-v', 'error', '-y', '-ss', at.toFixed(2), '-i', file, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '4', temporary],
          30_000,
        );
      await grab(atSeconds);
      // Si l'instant visé tombe après la fin réelle du flux, ffmpeg n'écrit rien : on reprend au début.
      const written = await fs.stat(temporary).then((s) => s.size > 0, () => false);
      if (!written && atSeconds > 0) await grab(0);
      await fs.rename(temporary, output);
    },
  };
}
