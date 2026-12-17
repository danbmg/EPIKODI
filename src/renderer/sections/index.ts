import { placeholderSection } from './placeholder';
import type { Section } from './section';

// Ordre d'affichage dans la sidebar.
export const sections: Section[] = [
  placeholderSection('videos', 'Videos', 'videos', 'Your videos will appear here.'),
  placeholderSection('music', 'Music', 'music', 'Your music will appear here.'),
  placeholderSection('podcasts', 'Podcasts', 'podcasts', 'Podcast subscriptions are coming soon.'),
  placeholderSection('sources', 'Sources', 'sources', 'Media folders will be managed here.'),
  placeholderSection('settings', 'Settings', 'settings', 'Settings are coming soon.'),
];
