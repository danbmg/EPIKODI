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
