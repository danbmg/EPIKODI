import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import ffmpegPath from 'ffmpeg-static';

// Génère de vrais petits fichiers média avec ffmpeg-static pour les tests.

function ffmpeg(args: string[]): void {
  execFileSync(ffmpegPath as string, ['-v', 'error', '-y', ...args]);
}

// Vidéo H.264 + AAC (mire de test et bip).
export function makeVideo(file: string, seconds: number, size = '320x240'): string {
  ffmpeg(['-f', 'lavfi', '-i', `testsrc=duration=${seconds}:size=${size}:rate=25`, '-f', 'lavfi', '-i', `sine=duration=${seconds}`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file]);
  return file;
}

// MP4 dont la vidéo est en MPEG-4 Part 2 : Chromium ne sait pas la décoder (seul le son serait lu).
export function makeUnsupportedVideo(file: string, seconds: number): string {
  ffmpeg(['-f', 'lavfi', '-i', `testsrc=duration=${seconds}:size=320x240:rate=25`, '-f', 'lavfi', '-i', `sine=duration=${seconds}`,
    '-c:v', 'mpeg4', '-c:a', 'aac', '-shortest', file]);
  return file;
}

export interface SongTags {
  title?: string;
  artist?: string;
  album?: string;
}

// MP3 tagué, avec une pochette si `withCover` (la pochette ne doit pas être prise pour une vidéo).
export function makeSong(file: string, seconds: number, tags: SongTags = {}, withCover = false): string {
  const metadata = Object.entries(tags).flatMap(([key, value]) => ['-metadata', `${key}=${value}`]);
  if (!withCover) {
    ffmpeg(['-f', 'lavfi', '-i', `sine=duration=${seconds}`, '-c:a', 'libmp3lame', ...metadata, file]);
    return file;
  }
  const cover = `${file}.cover.png`;
  ffmpeg(['-f', 'lavfi', '-i', 'color=red:size=64x64', '-frames:v', '1', cover]);
  ffmpeg(['-f', 'lavfi', '-i', `sine=duration=${seconds}`, '-i', cover, '-map', '0', '-map', '1', '-c:a', 'libmp3lame',
    '-c:v', 'mjpeg', '-disposition:v', 'attached_pic', '-id3v2_version', '3', ...metadata, file]);
  fs.rmSync(cover);
  return file;
}

// Flux HLS (playlist .m3u8 + segments .ts) dans `dir`. Renvoie les fichiers créés.
export function makeHlsStream(dir: string, seconds: number): string[] {
  fs.mkdirSync(dir, { recursive: true });
  ffmpeg(['-f', 'lavfi', '-i', `testsrc=duration=${seconds}:size=320x240:rate=25`, '-f', 'lavfi', '-i', `sine=duration=${seconds}`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-f', 'hls', '-hls_time', '2', '-hls_playlist_type', 'vod',
    path.join(dir, 'index.m3u8')]);
  return fs.readdirSync(dir).map((name) => path.join(dir, name));
}

// Image JPEG unie (affiche, pochette…).
export function makeImage(file: string, color = 'blue', size = '200x300'): string {
  ffmpeg(['-f', 'lavfi', '-i', `color=${color}:size=${size}`, '-frames:v', '1', file]);
  return file;
}

// Octets sans structure reconnaissable : ffprobe et le lecteur échouent.
export function makeCorruptFile(file: string): string {
  fs.writeFileSync(file, Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7919) % 256)));
  return file;
}

// Jeu de base : une vidéo, une chanson taguée avec pochette, un fichier corrompu et un fichier vide.
export function makeSampleMedia(dir: string): Record<'video' | 'song' | 'corrupt' | 'empty', string> {
  const files = {
    video: makeVideo(path.join(dir, 'clip.mp4'), 2),
    song: makeSong(path.join(dir, 'song.mp3'), 3, { title: 'Test Song', artist: 'Test Artist', album: 'Test Album' }, true),
    corrupt: makeCorruptFile(path.join(dir, 'corrupt.mp4')),
    empty: path.join(dir, 'empty.mkv'),
  };
  fs.writeFileSync(files.empty, '');
  return files;
}
