import { musicSection } from './music';
import { placeholderSection } from './placeholder';
import { playlistsSection } from './playlists';
import { sourcesSection } from './sources';
import { videosSection } from './videos';
import type { Section } from './section';

// Ordre d'affichage dans la sidebar.
export const sections: Section[] = [
  videosSection,
  musicSection,
  playlistsSection,
  placeholderSection('podcasts', 'Podcasts', 'podcasts', 'Podcast subscriptions are coming soon.'),
  sourcesSection,
  placeholderSection('settings', 'Settings', 'settings', 'Settings are coming soon.'),
];
