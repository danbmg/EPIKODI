import ffmpegStatic from 'ffmpeg-static';
import ffprobeStatic from 'ffprobe-static';

// Dans l'app packagée, les binaires sont extraits à côté de l'archive asar (non exécutables dedans).
const unpacked = (binary: string) => binary.replace(`app.asar`, `app.asar.unpacked`);

export const FFMPEG_PATH = ffmpegStatic ? unpacked(ffmpegStatic) : null;
export const FFPROBE_PATH = ffprobeStatic.path ? unpacked(ffprobeStatic.path) : null;
