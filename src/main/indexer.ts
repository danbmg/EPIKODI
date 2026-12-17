import fs from 'node:fs/promises';
import path from 'node:path';
import type { MediaLibrary } from './library';
import { parseProbe, thumbnailTime, type MediaTools } from './metadata';
import type { MediaItem } from '../shared/media';

const BATCH_SIZE = 16;

// Lit en tâche de fond les métadonnées des médias en attente et génère les miniatures des vidéos.
// Un fichier illisible ou corrompu est marqué en erreur : il ne bloque jamais les autres.
export class MetadataIndexer {
  private running: Promise<void> | null = null;
  private again = false;

  constructor(
    private readonly library: MediaLibrary,
    private readonly tools: MediaTools,
    private readonly thumbnailsDir: string,
    private readonly onChange: () => void = () => {},
    private readonly concurrency = 3,
  ) {}

  // Lance le traitement (ou le relance à la fin du passage en cours). Ne rejette jamais.
  schedule(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.loop().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  // Attend la fin de tout le travail en cours (utile aux tests).
  async idle(): Promise<void> {
    while (this.running) await this.running;
  }

  private async loop(): Promise<void> {
    do {
      this.again = false;
      await fs.mkdir(this.thumbnailsDir, { recursive: true });
      await this.pruneThumbnails();
      const attempted = new Set<number>();
      let batch: MediaItem[];
      while ((batch = this.library.pendingMetadata(BATCH_SIZE, attempted)).length > 0) {
        batch.forEach((item) => attempted.add(item.id));
        await runPool(batch, this.concurrency, (item) => this.process(item));
        this.onChange();
      }
    } while (this.again);
  }

  private async process(item: MediaItem): Promise<void> {
    try {
      const metadata = parseProbe(await this.tools.probe(item.path));
      let thumbnail: string | null = null;
      if (item.kind === 'video' && metadata.videoCodec) {
        const output = path.join(this.thumbnailsDir, `${item.id}.jpg`);
        // Une miniature ratée n'empêche pas d'enregistrer le reste des métadonnées.
        thumbnail = await this.tools.thumbnail(item.path, output, thumbnailTime(metadata.duration)).then(
          () => output,
          () => null,
        );
      }
      if (!this.library.saveMetadata(item.id, metadata, thumbnail) && thumbnail) {
        await fs.rm(thumbnail, { force: true }); // média supprimé pendant le traitement
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      try {
        this.library.markMetadataError(item.id, message);
      } catch {
        // Base indisponible : l'élément reste "pending" et sera retenté au prochain passage.
      }
    }
  }

  // Supprime les miniatures dont le média n'existe plus.
  private async pruneThumbnails(): Promise<void> {
    const known = this.library.thumbnailPaths();
    const files = await fs.readdir(this.thumbnailsDir).catch(() => [] as string[]);
    await Promise.all(
      files
        .map((name) => path.join(this.thumbnailsDir, name))
        .filter((file) => !known.has(file))
        .map((file) => fs.rm(file, { force: true })),
    );
  }
}

// Exécute `task` sur chaque élément avec au plus `limit` tâches en parallèle.
async function runPool<T>(items: T[], limit: number, task: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) await task(items[next++]);
  });
  await Promise.all(workers);
}
