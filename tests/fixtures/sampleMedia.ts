import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import ffmpegPath from 'ffmpeg-static';

// Génère de vrais petits fichiers média avec ffmpeg-static pour tester la lecture des métadonnées.
export function makeSampleMedia(dir: string): Record<'video' | 'song' | 'corrupt' | 'empty', string> {
  const ffmpeg = (args: string[]) => execFileSync(ffmpegPath as string, ['-v', 'error', '-y', ...args]);
  const files = {
    video: path.join(dir, 'clip.mp4'),
    song: path.join(dir, 'song.mp3'),
    corrupt: path.join(dir, 'corrupt.mp4'),
    empty: path.join(dir, 'empty.mkv'),
  };
  const cover = path.join(dir, 'cover.png');

  ffmpeg(['-f', 'lavfi', '-i', 'testsrc=duration=2:size=320x240:rate=25', '-f', 'lavfi', '-i', 'sine=duration=2',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', files.video]);
  ffmpeg(['-f', 'lavfi', '-i', 'color=red:size=64x64', '-frames:v', '1', cover]);
  // MP3 tagué avec une pochette : la pochette ne doit pas être prise pour une vidéo.
  ffmpeg(['-f', 'lavfi', '-i', 'sine=duration=3', '-i', cover, '-map', '0', '-map', '1', '-c:a', 'libmp3lame',
    '-c:v', 'mjpeg', '-disposition:v', 'attached_pic', '-id3v2_version', '3',
    '-metadata', 'title=Test Song', '-metadata', 'artist=Test Artist', '-metadata', 'album=Test Album', files.song]);
  fs.writeFileSync(files.corrupt, Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7919) % 256)));
  fs.writeFileSync(files.empty, '');
  fs.rmSync(cover);
  return files;
}
