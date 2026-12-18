import { byId } from '../ui/dom';
import { icon } from '../ui/icons';
import { askChoice } from '../ui/confirm';
import { formatDuration } from '../library/format';
import { describePlaybackError, describeStreamError, describeUnsupportedVideo, resumePoint } from './playback';
import { finishPlayable, refreshPlayable, savePlayablePosition, type Playable } from './playable';
import { PlayQueue, type QueueEntry, type RepeatMode } from './queue';

export interface QueueState {
  current: QueueEntry<Playable> | null;
  upcoming: QueueEntry<Playable>[];
  shuffle: boolean;
  repeat: RepeatMode;
}

export interface Player {
  // Joue `item` ; `list` (la liste d'où il vient) devient la file de lecture.
  play(item: Playable, list: Playable[]): Promise<void>;
  // Joue toute une liste à la suite (album, playlist…), depuis `start`, éventuellement mélangée.
  playAll(list: Playable[], options?: { shuffle?: boolean; start?: number }): Promise<void>;
  // Ajoute à la file, juste après l'élément en cours ou à la fin. Démarre si rien ne joue.
  enqueue(items: Playable[], where: 'next' | 'end'): void;
  jump(entryId: number): Promise<void>;
  removeFromQueue(entryId: number): void;
  clearQueue(): void;
  queueState(): QueueState;
  current(): Playable | null;
  currentMediaId(): number | null;
  onChange(listener: () => void): () => void;
}

const SAVE_INTERVAL_MS = 5000;
const SEEK_STEP = 10;
const VOLUME_KEY = 'epikodi.volume';
const MODES_KEY = 'epikodi.playModes';
const REPEAT_MODES: RepeatMode[] = ['off', 'all', 'one'];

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
  const shuffleButton = byId<HTMLButtonElement>('btn-shuffle');
  const repeatButton = byId<HTMLButtonElement>('btn-repeat');
  const muteButton = byId<HTMLButtonElement>('btn-mute');
  const fullscreenButton = byId<HTMLButtonElement>('btn-fullscreen');
  const seek = byId<HTMLInputElement>('seek');
  const volume = byId<HTMLInputElement>('volume');
  const timeCurrent = byId('time-current');
  const timeTotal = byId('time-total');

  const queue = new PlayQueue<Playable>();
  let current: Playable | null = null;
  // Enchaîner automatiquement les vidéos ? Oui pour une file construite exprès (playlist, "ajouter à la file").
  let continuous = false;
  let startAt = 0;
  let failed = false;
  let seeking = false;
  let lastSave = 0;
  const listeners = new Set<() => void>();

  // ---- Position de lecture ----

  function savePosition(force = false): void {
    if (!current || !current.resumable || failed || !media.currentSrc) return;
    const now = Date.now();
    if (!force && now - lastSave < SAVE_INTERVAL_MS) return;
    lastSave = now;
    const duration = Number.isFinite(media.duration) ? media.duration : current.duration;
    // Presque fini ou à peine commencé : la prochaine lecture repartira du début.
    savePlayablePosition(current, resumePoint(media.currentTime, duration) ?? 0);
  }

  // ---- Affichage ----

  function updateButtons(): void {
    const loaded = current !== null && !failed;
    playButton.disabled = !loaded;
    seek.disabled = !loaded;
    prevButton.disabled = current === null;
    nextButton.disabled = !queue.hasNext();
    fullscreenButton.disabled = !(current?.kind === 'video' && !failed);
    const paused = media.paused || !loaded;
    playButton.replaceChildren(icon(paused ? 'play' : 'pause'));
    playButton.title = paused ? 'Play (Space)' : 'Pause (Space)';
    muteButton.replaceChildren(icon(media.muted || media.volume === 0 ? 'mute' : 'volume'));
    muteButton.title = media.muted ? 'Unmute (M)' : 'Mute (M)';
    shuffleButton.setAttribute('aria-pressed', String(queue.shuffle));
    shuffleButton.title = queue.shuffle ? 'Shuffle: on' : 'Shuffle: off';
    repeatButton.setAttribute('aria-pressed', String(queue.repeat !== 'off'));
    repeatButton.dataset.mode = queue.repeat;
    repeatButton.replaceChildren(icon(queue.repeat === 'one' ? 'repeatOne' : 'repeat'));
    repeatButton.title = { off: 'Repeat: off', all: 'Repeat: all', one: 'Repeat: one' }[queue.repeat];
  }

  function updateTime(): void {
    const duration = Number.isFinite(media.duration) ? media.duration : (current?.duration ?? 0);
    seek.max = String(duration || 0);
    if (!seeking) seek.value = String(media.currentTime || 0);
    timeCurrent.textContent = formatDuration(seeking ? Number(seek.value) : media.currentTime) || '0:00';
    // Un flux en direct (radio, HLS live) n'a pas de fin.
    timeTotal.textContent = media.duration === Infinity ? 'Live' : formatDuration(duration) || '0:00';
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
    updateButtons();
    listeners.forEach((listener) => listener());
  }

  function saveModes(): void {
    localStorage.setItem(MODES_KEY, JSON.stringify({ shuffle: queue.shuffle, repeat: queue.repeat }));
  }

  // ---- Lecture ----

  // Charge `target` dans le lecteur. `commit` applique le changement de file une fois la lecture confirmée
  // (l'utilisateur peut annuler la question "reprendre ?"). Renvoie false si annulé.
  async function load(target: Playable, commit: () => void = () => {}): Promise<boolean> {
    savePosition(true);
    const item = await refreshPlayable(target);

    let from = 0;
    const point = item.resumable ? resumePoint(item.position, item.duration) : null;
    if (point !== null) {
      const choice = await askChoice(`“${item.title}” was stopped at ${formatDuration(point)}.`, [
        { label: 'Start over', value: 'restart' },
        { label: `Resume from ${formatDuration(point)}`, value: 'resume', style: 'primary' },
      ]);
      if (choice === null) return false;
      if (choice === 'resume') from = point;
    }

    commit();
    current = item;
    startAt = from;
    failed = false;
    lastSave = Date.now();
    title.textContent = item.title;
    subtitle.textContent = item.subtitle;
    subtitle.classList.remove('error-text');
    stageTitle.textContent = item.title;
    stageError.hidden = true;
    nowPlaying.disabled = item.kind !== 'video';
    showStage(item.kind === 'video');
    if (item.kind !== 'video' && document.fullscreenElement) void document.exitFullscreen();

    media.src = item.src;
    media.play().catch(() => {
      // Échec signalé par l'événement `error`, ou lecture interrompue par un changement de fichier.
    });
    updateTime();
    notify();
    return true;
  }

  // Avance dans la file ; revient à l'entrée précédente si l'utilisateur annule.
  async function move(step: () => Playable | null): Promise<void> {
    const before = queue.currentEntry();
    const target = step();
    if (!target) return;
    const entry = queue.currentEntry();
    if (entry === before && current) {
      // Répétition d'un seul élément : on repart du début sans recharger.
      media.currentTime = 0;
      void media.play().catch(() => {});
      return;
    }
    if (!(await load(target)) && before) queue.jump(before.id);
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
    if (media.currentTime > 3 || !queue.hasPrevious()) media.currentTime = 0;
    else void move(() => queue.previous());
  }

  function next(): void {
    void move(() => queue.next());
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
    const item = current?.media;
    if (current?.kind === 'video' && item?.videoCodec && media.videoWidth === 0) {
      showError(describeUnsupportedVideo(item));
      return;
    }
    // Flux distant annoncé comme vidéo mais sans image (HLS audio) : affichage audio.
    if (current?.kind === 'video' && !item && media.videoWidth === 0) {
      current = { ...current, kind: 'audio' };
      showStage(false);
      nowPlaying.disabled = true;
      updateButtons();
    }
    if (startAt > 0) media.currentTime = startAt;
    startAt = 0;
    updateTime();
  });
  media.addEventListener('error', async () => {
    if (!current || !media.error) return;
    const playing = current;
    const code = media.error.code;
    if (!playing.media) {
      showError(describeStreamError(playing.title, code));
      return;
    }
    // Un fichier disparu donne la même erreur qu'un format inconnu : on vérifie pour afficher le bon message.
    const missing = !(await window.epikodi.library.exists(playing.media.id));
    if (current === playing) showError(describePlaybackError(playing.media, code, missing));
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
  media.addEventListener('ended', async () => {
    savePosition(true);
    updateButtons();
    if (current) {
      await finishPlayable(current);
      notify(); // les vues affichent le nouvel état (épisode lu…)
    }
    // La musique enchaîne toujours ; les vidéos seulement dans une file construite exprès.
    if (current?.kind === 'audio' || continuous || queue.repeat === 'one') void move(() => queue.next(true));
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
  shuffleButton.addEventListener('click', () => {
    queue.setShuffle(!queue.shuffle);
    saveModes();
    notify();
  });
  repeatButton.addEventListener('click', () => {
    queue.repeat = REPEAT_MODES[(REPEAT_MODES.indexOf(queue.repeat) + 1) % REPEAT_MODES.length];
    saveModes();
    notify();
  });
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
    if (target.closest('input, select, textarea, dialog, .menu')) return;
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

  // Volume et modes de lecture de la session précédente.
  try {
    const saved = JSON.parse(localStorage.getItem(VOLUME_KEY) ?? 'null') as { volume: number; muted: boolean } | null;
    if (saved) {
      media.volume = Math.min(Math.max(saved.volume, 0), 1);
      media.muted = saved.muted;
    }
    const modes = JSON.parse(localStorage.getItem(MODES_KEY) ?? 'null') as { shuffle: boolean; repeat: RepeatMode } | null;
    if (modes) {
      queue.shuffle = modes.shuffle === true;
      if (REPEAT_MODES.includes(modes.repeat)) queue.repeat = modes.repeat;
    }
  } catch {
    // Valeur illisible : réglages par défaut.
  }
  volume.value = String(media.muted ? 0 : media.volume);
  updateButtons();
  updateTime();

  return {
    async play(item, list) {
      const items = list.some((candidate) => candidate.key === item.key) ? [...list] : [item];
      const start = items.findIndex((candidate) => candidate.key === item.key);
      await load(item, () => {
        queue.replace(items, start);
        continuous = false;
      });
    },
    async playAll(list, options = {}) {
      if (list.length === 0) return;
      if (options.shuffle !== undefined) queue.shuffle = options.shuffle;
      const start = options.start ?? (queue.shuffle ? Math.floor(Math.random() * list.length) : 0);
      saveModes();
      await load(list[start], () => {
        queue.replace([...list], start);
        continuous = true;
      });
    },
    enqueue(items, where) {
      if (items.length === 0) return;
      const wasEmpty = queue.current() === null;
      if (where === 'next') queue.playNext(items);
      else queue.append(items);
      continuous = true;
      if (wasEmpty && queue.current()) void load(queue.current() as Playable);
      notify();
    },
    async jump(entryId) {
      await move(() => queue.jump(entryId));
    },
    removeFromQueue(entryId) {
      queue.remove(entryId);
      notify();
    },
    clearQueue() {
      queue.clearUpcoming();
      notify();
    },
    queueState: () => ({ current: queue.currentEntry(), upcoming: queue.upcoming(), shuffle: queue.shuffle, repeat: queue.repeat }),
    current: () => current,
    currentMediaId: () => current?.media?.id ?? null,
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
