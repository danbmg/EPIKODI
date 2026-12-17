import { byId } from '../ui/dom';
import { icon } from '../ui/icons';
import { askChoice } from '../ui/confirm';
import { formatDuration } from '../library/format';
import { describePlaybackError, describeUnsupportedVideo, resumePoint } from './playback';
import type { MediaItem } from '../../shared/media';

export interface Player {
  // Joue `item` ; `queue` est la liste d'où il vient (pour suivant / précédent).
  play(item: MediaItem, queue: MediaItem[]): Promise<void>;
  currentId(): number | null;
  onChange(listener: () => void): () => void;
}

const SAVE_INTERVAL_MS = 5000;
const SEEK_STEP = 10;
const VOLUME_KEY = 'epikodi.volume';

// Lecteur unique de l'application : un seul élément <video> lit aussi l'audio.
// La barre du bas le pilote ; la scène vidéo s'affiche par-dessus la zone de contenu.
export function createPlayer(): Player {
  const media = byId<HTMLVideoElement>('media-element');
  const stage = byId('video-stage');
  const stageTitle = byId('stage-title');
  const stageError = byId('stage-error');
  const nowPlaying = byId<HTMLButtonElement>('now-playing');
  const title = byId('np-title');
  const subtitle = byId('np-subtitle');
  const playButton = byId<HTMLButtonElement>('btn-play');
  const prevButton = byId<HTMLButtonElement>('btn-prev');
  const nextButton = byId<HTMLButtonElement>('btn-next');
  const muteButton = byId<HTMLButtonElement>('btn-mute');
  const fullscreenButton = byId<HTMLButtonElement>('btn-fullscreen');
  const seek = byId<HTMLInputElement>('seek');
  const volume = byId<HTMLInputElement>('volume');
  const timeCurrent = byId('time-current');
  const timeTotal = byId('time-total');

  let queue: MediaItem[] = [];
  let index = -1;
  let current: MediaItem | null = null;
  let startAt = 0;
  let failed = false;
  let seeking = false;
  let lastSave = 0;
  const listeners = new Set<() => void>();

  // ---- Position de lecture (vidéos uniquement) ----

  function savePosition(force = false): void {
    if (!current || current.kind !== 'video' || failed || !media.currentSrc) return;
    const now = Date.now();
    if (!force && now - lastSave < SAVE_INTERVAL_MS) return;
    lastSave = now;
    const duration = Number.isFinite(media.duration) ? media.duration : current.duration;
    // Presque fini ou à peine commencé : la prochaine lecture repartira du début.
    const position = resumePoint(media.currentTime, duration) ?? 0;
    void window.epikodi.library.savePosition(current.id, position);
  }

  // ---- Affichage ----

  function updateButtons(): void {
    const loaded = current !== null && !failed;
    playButton.disabled = !loaded;
    seek.disabled = !loaded;
    prevButton.disabled = current === null;
    nextButton.disabled = index < 0 || index >= queue.length - 1;
    fullscreenButton.disabled = !(current?.kind === 'video' && !failed);
    const paused = media.paused || !loaded;
    playButton.replaceChildren(icon(paused ? 'play' : 'pause'));
    playButton.title = paused ? 'Play (Space)' : 'Pause (Space)';
    muteButton.replaceChildren(icon(media.muted || media.volume === 0 ? 'mute' : 'volume'));
    muteButton.title = media.muted ? 'Unmute (M)' : 'Mute (M)';
  }

  function updateTime(): void {
    const duration = Number.isFinite(media.duration) ? media.duration : (current?.duration ?? 0);
    seek.max = String(duration || 0);
    if (!seeking) seek.value = String(media.currentTime || 0);
    timeCurrent.textContent = formatDuration(seeking ? Number(seek.value) : media.currentTime) || '0:00';
    timeTotal.textContent = formatDuration(duration) || '0:00';
  }

  function showStage(visible: boolean): void {
    stage.hidden = !visible;
    document.body.classList.toggle('stage-open', visible);
  }

  function showError(message: string): void {
    failed = true;
    media.pause();
    subtitle.textContent = message;
    subtitle.classList.add('error-text');
    stageError.textContent = message;
    stageError.hidden = false;
    updateButtons();
  }

  function notify(): void {
    listeners.forEach((listener) => listener());
  }

  // ---- Lecture ----

  // Démarre l'élément `position` de `list`. La file n'est remplacée qu'une fois la lecture confirmée.
  async function start(list: MediaItem[], position: number): Promise<void> {
    const listed = list[position];
    if (!listed) return;
    savePosition(true);
    // Version à jour (la position enregistrée a pu changer depuis l'affichage de la liste).
    const item = (await window.epikodi.library.get(listed.id)) ?? listed;

    let from = 0;
    const point = item.kind === 'video' ? resumePoint(item.position, item.duration) : null;
    if (point !== null) {
      const choice = await askChoice(`“${item.title}” was stopped at ${formatDuration(point)}.`, [
        { label: 'Start over', value: 'restart' },
        { label: `Resume from ${formatDuration(point)}`, value: 'resume', style: 'primary' },
      ]);
      if (choice === null) return;
      if (choice === 'resume') from = point;
    }

    queue = list;
    index = position;
    current = item;
    startAt = from;
    failed = false;
    lastSave = Date.now();
    title.textContent = item.title;
    subtitle.textContent = item.kind === 'audio' ? [item.artist, item.album].filter(Boolean).join(' · ') : 'Video';
    subtitle.classList.remove('error-text');
    stageTitle.textContent = item.title;
    stageError.hidden = true;
    nowPlaying.disabled = item.kind !== 'video';
    showStage(item.kind === 'video');
    if (item.kind !== 'video' && document.fullscreenElement) void document.exitFullscreen();

    // `v` force le rechargement si le fichier a changé depuis la dernière lecture.
    media.src = `epikodi://media/${item.id}?v=${item.mtime}`;
    media.play().catch(() => {
      // Échec signalé par l'événement `error`, ou lecture interrompue par un changement de fichier.
    });
    updateButtons();
    updateTime();
    notify();
  }

  function toggle(): void {
    if (!current || failed) return;
    if (media.paused) void media.play().catch(() => {});
    else media.pause();
  }

  function seekBy(seconds: number): void {
    if (!current || failed || !Number.isFinite(media.duration)) return;
    media.currentTime = Math.min(Math.max(media.currentTime + seconds, 0), media.duration);
  }

  function previous(): void {
    // Comme sur la plupart des lecteurs : revient au début si on est déjà loin dans le média.
    if (media.currentTime > 3 || index <= 0) media.currentTime = 0;
    else void start(queue, index - 1);
  }

  function next(): void {
    if (index < queue.length - 1) void start(queue, index + 1);
  }

  async function toggleFullscreen(): Promise<void> {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else if (current?.kind === 'video' && !failed) {
      showStage(true);
      await document.documentElement.requestFullscreen();
    }
  }

  // ---- Événements du média ----

  media.addEventListener('loadedmetadata', () => {
    if (current?.kind === 'video' && current.videoCodec && media.videoWidth === 0) {
      showError(describeUnsupportedVideo(current));
      return;
    }
    if (startAt > 0) media.currentTime = startAt;
    startAt = 0;
    updateTime();
  });
  media.addEventListener('error', async () => {
    if (!current || !media.error) return;
    const item = current;
    const code = media.error.code;
    // Un fichier disparu donne la même erreur qu'un format inconnu : on vérifie pour afficher le bon message.
    const missing = !(await window.epikodi.library.exists(item.id));
    if (current === item) showError(describePlaybackError(item, code, missing));
  });
  media.addEventListener('timeupdate', () => {
    updateTime();
    savePosition();
  });
  media.addEventListener('durationchange', updateTime);
  media.addEventListener('play', updateButtons);
  media.addEventListener('pause', () => {
    updateButtons();
    savePosition(true);
  });
  media.addEventListener('ended', () => {
    savePosition(true);
    updateButtons();
    if (current?.kind === 'audio') next(); // la musique enchaîne sur le morceau suivant
  });
  media.addEventListener('volumechange', () => {
    updateButtons();
    volume.value = String(media.muted ? 0 : media.volume);
    localStorage.setItem(VOLUME_KEY, JSON.stringify({ volume: media.volume, muted: media.muted }));
  });
  media.addEventListener('click', toggle);
  media.addEventListener('dblclick', () => void toggleFullscreen());

  // ---- Commandes ----

  playButton.addEventListener('click', toggle);
  prevButton.addEventListener('click', previous);
  nextButton.addEventListener('click', next);
  fullscreenButton.addEventListener('click', () => void toggleFullscreen());
  muteButton.addEventListener('click', () => {
    if (media.muted || media.volume === 0) {
      media.muted = false;
      if (media.volume === 0) media.volume = 1;
    } else {
      media.muted = true;
    }
  });
  volume.addEventListener('input', () => {
    media.volume = Number(volume.value);
    media.muted = media.volume === 0;
  });
  seek.addEventListener('input', () => {
    seeking = true;
    updateTime();
  });
  seek.addEventListener('change', () => {
    seeking = false;
    if (Number.isFinite(media.duration)) media.currentTime = Number(seek.value);
    updateTime();
  });
  nowPlaying.addEventListener('click', () => {
    if (current?.kind === 'video') showStage(true);
  });
  byId('stage-back').addEventListener('click', () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    showStage(false);
  });
  // Choisir une section dans la sidebar masque la vidéo (la lecture continue).
  byId('nav').addEventListener('click', () => showStage(false));

  document.addEventListener('fullscreenchange', () => {
    document.body.classList.toggle('is-fullscreen', document.fullscreenElement !== null);
    fullscreenButton.title = document.fullscreenElement ? 'Exit fullscreen (F)' : 'Fullscreen (F)';
  });

  // Raccourcis clavier, sauf pendant la saisie dans un champ ou une boîte de dialogue.
  document.addEventListener('keydown', (event) => {
    const target = event.target as HTMLElement;
    if (!current || event.ctrlKey || event.metaKey || event.altKey) return;
    if (target.closest('input, select, textarea, dialog')) return;
    if (event.key === ' ' && target.closest('button')) return; // laisse le bouton gérer l'espace
    const actions: Record<string, () => void> = {
      ' ': toggle,
      ArrowLeft: () => seekBy(-SEEK_STEP),
      ArrowRight: () => seekBy(SEEK_STEP),
      f: () => void toggleFullscreen(),
      m: () => muteButton.click(),
    };
    const action = actions[event.key.length === 1 ? event.key.toLowerCase() : event.key];
    if (!action) return;
    event.preventDefault();
    action();
  });

  // Touches multimédia du clavier / du système.
  navigator.mediaSession?.setActionHandler('play', toggle);
  navigator.mediaSession?.setActionHandler('pause', toggle);
  navigator.mediaSession?.setActionHandler('previoustrack', previous);
  navigator.mediaSession?.setActionHandler('nexttrack', next);

  window.addEventListener('beforeunload', () => savePosition(true));

  // Volume de la session précédente.
  try {
    const saved = JSON.parse(localStorage.getItem(VOLUME_KEY) ?? 'null') as { volume: number; muted: boolean } | null;
    if (saved) {
      media.volume = Math.min(Math.max(saved.volume, 0), 1);
      media.muted = saved.muted;
    }
  } catch {
    // Valeur illisible : volume par défaut.
  }
  volume.value = String(media.muted ? 0 : media.volume);
  updateButtons();
  updateTime();

  return {
    async play(item, list) {
      const position = list.findIndex((candidate) => candidate.id === item.id);
      await (position >= 0 ? start([...list], position) : start([item], 0));
    },
    currentId: () => current?.id ?? null,
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
