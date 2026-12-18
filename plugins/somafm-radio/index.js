// Plugin d'exemple : les radios de SomaFM (https://somafm.com), dans une section "Radio".
// Un plugin est un module CommonJS qui exporte activate(api) ; voir "Plugins" dans le README.

const CHANNELS_URL = 'https://somafm.com/channels.json';

// "ambient|electronic" -> "Ambient, Electronic"
function formatGenre(genre) {
  return String(genre || '')
    .split('|')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(', ');
}

// Une chaîne SomaFM -> un élément jouable (flux MP3 128 kb/s en direct).
function toItem(channel) {
  const listeners = Number(channel.listeners) || 0;
  return {
    id: channel.id,
    title: channel.title,
    subtitle: [formatGenre(channel.genre), `${listeners.toLocaleString('en-US')} listening`].filter(Boolean).join(' · '),
    description: channel.description,
    url: `https://ice1.somafm.com/${encodeURIComponent(channel.id)}-128-mp3`,
    kind: 'audio',
    artwork: channel.largeimage || channel.image || null,
    live: true,
  };
}

// Les chaînes les plus écoutées d'abord.
async function loadChannels(api) {
  const response = await api.fetch(CHANNELS_URL);
  if (!response.ok) throw new Error(`SomaFM answered with HTTP ${response.status}`);
  const { channels } = await response.json();
  if (!Array.isArray(channels)) throw new Error('SomaFM sent an unexpected answer');
  return channels
    .filter((channel) => channel && typeof channel.id === 'string')
    .sort((a, b) => (Number(b.listeners) || 0) - (Number(a.listeners) || 0))
    .map(toItem);
}

exports.activate = (api) => {
  api.registerSection({
    id: 'radio',
    title: 'Radio',
    icon: 'radio',
    load: () => loadChannels(api),
  });
};

module.exports.toItem = toItem;
