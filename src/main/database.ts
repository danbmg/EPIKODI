import Database from 'better-sqlite3';

export type Db = Database.Database;

// Chaque entrée fait passer le schéma à la version suivante (stockée dans PRAGMA user_version).
// On n'édite jamais une migration existante : on en ajoute une nouvelle à la fin.
const MIGRATIONS: string[] = [
  `CREATE TABLE sources (
     id INTEGER PRIMARY KEY,
     path TEXT NOT NULL UNIQUE,
     added_at INTEGER NOT NULL,
     last_scan_at INTEGER
   );
   CREATE TABLE media (
     id INTEGER PRIMARY KEY,
     source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
     path TEXT NOT NULL UNIQUE,
     kind TEXT NOT NULL CHECK (kind IN ('video', 'audio')),
     title TEXT NOT NULL,
     size INTEGER NOT NULL,
     mtime INTEGER NOT NULL,
     added_at INTEGER NOT NULL
   );
   CREATE INDEX media_source ON media(source_id);
   CREATE INDEX media_kind ON media(kind);`,

  // Métadonnées lues par ffprobe et miniature générée par ffmpeg.
  `ALTER TABLE media ADD COLUMN duration REAL;
   ALTER TABLE media ADD COLUMN artist TEXT;
   ALTER TABLE media ADD COLUMN album TEXT;
   ALTER TABLE media ADD COLUMN video_codec TEXT;
   ALTER TABLE media ADD COLUMN audio_codec TEXT;
   ALTER TABLE media ADD COLUMN width INTEGER;
   ALTER TABLE media ADD COLUMN height INTEGER;
   ALTER TABLE media ADD COLUMN thumbnail TEXT;
   ALTER TABLE media ADD COLUMN metadata_status TEXT NOT NULL DEFAULT 'pending'
     CHECK (metadata_status IN ('pending', 'done', 'error'));
   ALTER TABLE media ADD COLUMN metadata_error TEXT;
   CREATE INDEX media_metadata_status ON media(metadata_status);`,

  // Position de lecture, pour reprendre une vidéo là où on l'a laissée.
  `ALTER TABLE media ADD COLUMN position REAL NOT NULL DEFAULT 0;
   ALTER TABLE media ADD COLUMN last_played_at INTEGER;`,

  // Playlists : listes ordonnées de médias. Un média supprimé disparaît des playlists.
  `CREATE TABLE playlists (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL UNIQUE COLLATE NOCASE,
     created_at INTEGER NOT NULL
   );
   CREATE TABLE playlist_items (
     id INTEGER PRIMARY KEY,
     playlist_id INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
     media_id INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE,
     position INTEGER NOT NULL
   );
   CREATE INDEX playlist_items_order ON playlist_items(playlist_id, position);
   CREATE INDEX playlist_items_media ON playlist_items(media_id);`,

  // Podcasts suivis par leur flux RSS, et leurs épisodes (lus en streaming).
  `CREATE TABLE podcasts (
     id INTEGER PRIMARY KEY,
     feed_url TEXT NOT NULL UNIQUE,
     title TEXT NOT NULL,
     author TEXT,
     description TEXT,
     image_url TEXT,
     link TEXT,
     added_at INTEGER NOT NULL,
     refreshed_at INTEGER
   );
   CREATE TABLE episodes (
     id INTEGER PRIMARY KEY,
     podcast_id INTEGER NOT NULL REFERENCES podcasts(id) ON DELETE CASCADE,
     guid TEXT NOT NULL,
     title TEXT NOT NULL,
     description TEXT,
     published_at INTEGER,
     duration REAL,
     url TEXT NOT NULL,
     kind TEXT NOT NULL CHECK (kind IN ('video', 'audio')),
     played INTEGER NOT NULL DEFAULT 0,
     position REAL NOT NULL DEFAULT 0,
     UNIQUE (podcast_id, guid)
   );
   CREATE INDEX episodes_podcast ON episodes(podcast_id, published_at);`,

  // Sources réseau (partage SMB/NFS monté) et dernière erreur de scan ; flux ouverts par URL.
  `ALTER TABLE sources ADD COLUMN network INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE sources ADD COLUMN last_error TEXT;
   CREATE TABLE streams (
     id INTEGER PRIMARY KEY,
     url TEXT NOT NULL UNIQUE,
     title TEXT NOT NULL,
     kind TEXT NOT NULL CHECK (kind IN ('video', 'audio')),
     added_at INTEGER NOT NULL,
     last_played_at INTEGER
   );`,

  // Réglages (clé API TheMovieDB…) et infos de films trouvées sur TheMovieDB (cache).
  `CREATE TABLE settings (
     key TEXT PRIMARY KEY,
     value TEXT NOT NULL
   );
   CREATE TABLE movie_info (
     media_id INTEGER PRIMARY KEY REFERENCES media(id) ON DELETE CASCADE,
     query TEXT NOT NULL,
     tmdb_id INTEGER,
     title TEXT,
     original_title TEXT,
     overview TEXT,
     tagline TEXT,
     release_date TEXT,
     rating REAL,
     vote_count INTEGER,
     runtime INTEGER,
     genres TEXT,
     poster_path TEXT,
     backdrop_path TEXT,
     fetched_at INTEGER NOT NULL
   );`,
];

export function openDatabase(file: string): Db {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
}

function migrate(db: Db): void {
  const version = db.pragma('user_version', { simple: true }) as number;
  for (let next = version; next < MIGRATIONS.length; next++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[next]);
      db.pragma(`user_version = ${next + 1}`);
    })();
  }
}
