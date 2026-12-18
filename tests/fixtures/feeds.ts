// Flux RSS de test (podcasts).

export interface TestEpisode {
  title: string;
  url: string;
  date: string;
  duration?: string;
  type?: string;
  guid?: string;
}

export function makeFeed(title: string, episodes: TestEpisode[], extra = ''): string {
  const items = episodes
    .map(
      (episode) => `
    <item>
      <title>${episode.title}</title>
      ${episode.guid === undefined ? '' : `<guid isPermaLink="false">${episode.guid}</guid>`}
      <pubDate>${episode.date}</pubDate>
      ${episode.duration ? `<itunes:duration>${episode.duration}</itunes:duration>` : ''}
      <description><![CDATA[<p>About <b>${episode.title}</b></p>]]></description>
      <enclosure url="${episode.url}" length="1000" type="${episode.type ?? 'audio/mpeg'}"/>
    </item>`,
    )
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
  <channel>
    <title>${title}</title>
    <link>https://example.com/</link>
    <description>A podcast &amp; its episodes</description>
    <itunes:author>Jane Doe</itunes:author>
    <itunes:image href="https://example.com/cover.jpg"/>
    ${extra}${items}
  </channel>
</rss>`;
}
