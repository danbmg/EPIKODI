import { musicSection } from './music';
import { playlistsSection } from './playlists';
import { podcastsSection } from './podcasts';
import { settingsSection } from './settings';
import { sourcesSection } from './sources';
import { videosSection } from './videos';
import type { Section } from './section';

// Ordre d'affichage dans la sidebar.
export const sections: Section[] = [
  videosSection,
  musicSection,
  playlistsSection,
  podcastsSection,
  sourcesSection,
  settingsSection,
];
