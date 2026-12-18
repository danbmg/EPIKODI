// File de lecture : ordre naturel des éléments + ordre de lecture (mélangé ou non), modes de répétition.
// Aucune dépendance au DOM : testée unitairement.

export type RepeatMode = 'off' | 'all' | 'one';

export interface QueueEntry<T> {
  id: number; // identifiant unique dans la file (un même média peut y être deux fois)
  item: T;
}

export class PlayQueue<T> {
  private entries: QueueEntry<T>[] = []; // ordre d'ajout
  private order: QueueEntry<T>[] = []; // ordre de lecture
  private position = -1;
  private nextId = 1;
  shuffle = false;
  repeat: RepeatMode = 'off';

  constructor(private readonly random: () => number = Math.random) {}

  current(): T | null {
    return this.order[this.position]?.item ?? null;
  }

  currentEntry(): QueueEntry<T> | null {
    return this.order[this.position] ?? null;
  }

  // Toutes les entrées dans l'ordre de lecture, et l'index de l'élément en cours.
  list(): { entries: QueueEntry<T>[]; position: number } {
    return { entries: [...this.order], position: this.position };
  }

  // Éléments à venir, dans l'ordre où ils seront lus.
  upcoming(): QueueEntry<T>[] {
    return this.order.slice(this.position + 1);
  }

  size(): number {
    return this.order.length;
  }

  // Remplace toute la file et se place sur l'élément `start`.
  replace(items: T[], start = 0): T | null {
    this.entries = items.map((item) => this.wrap(item));
    const first = this.entries[start] ?? this.entries[0];
    this.order = this.shuffle && first ? [first, ...this.shuffled(this.entries.filter((e) => e !== first))] : [...this.entries];
    this.position = first ? this.order.indexOf(first) : -1;
    return this.current();
  }

  // Ajoute à la fin de la file.
  append(items: T[]): void {
    const added = items.map((item) => this.wrap(item));
    this.entries.push(...added);
    this.order.push(...added);
    if (this.position < 0 && added.length > 0) this.position = 0;
  }

  // Insère juste après l'élément en cours.
  playNext(items: T[]): void {
    const added = items.map((item) => this.wrap(item));
    const current = this.currentEntry();
    const naturalIndex = current ? this.entries.indexOf(current) + 1 : this.entries.length;
    this.entries.splice(naturalIndex, 0, ...added);
    this.order.splice(this.position + 1, 0, ...added);
    if (this.position < 0 && added.length > 0) this.position = 0;
  }

  // Retire une entrée (pas l'élément en cours de lecture).
  remove(id: number): void {
    const index = this.order.findIndex((entry) => entry.id === id);
    if (index < 0 || index === this.position) return;
    const [entry] = this.order.splice(index, 1);
    this.entries.splice(this.entries.indexOf(entry), 1);
    if (index < this.position) this.position--;
  }

  // Vide la file en gardant l'élément en cours.
  clearUpcoming(): void {
    const current = this.currentEntry();
    this.entries = current ? [current] : [];
    this.order = current ? [current] : [];
    this.position = current ? 0 : -1;
  }

  // Se place sur une entrée de la file.
  jump(id: number): T | null {
    const index = this.order.findIndex((entry) => entry.id === id);
    if (index < 0) return null;
    this.position = index;
    return this.current();
  }

  hasNext(): boolean {
    return this.position < this.order.length - 1 || (this.repeat === 'all' && this.order.length > 0);
  }

  hasPrevious(): boolean {
    return this.position > 0 || (this.repeat === 'all' && this.order.length > 1);
  }

  // Élément suivant. `auto` = fin de lecture (la répétition d'un seul élément ne joue qu'à ce moment-là).
  next(auto = false): T | null {
    if (this.position < 0) return null;
    if (auto && this.repeat === 'one') return this.current();
    if (this.position < this.order.length - 1) this.position++;
    else if (this.repeat === 'all') this.position = 0;
    else return null;
    return this.current();
  }

  previous(): T | null {
    if (this.position > 0) this.position--;
    else if (this.repeat === 'all' && this.order.length > 1) this.position = this.order.length - 1;
    else return null;
    return this.current();
  }

  // Active / désactive le mélange : l'élément en cours reste en tête, le reste est mélangé.
  setShuffle(enabled: boolean): void {
    this.shuffle = enabled;
    const current = this.currentEntry();
    if (enabled) {
      const rest = this.entries.filter((entry) => entry !== current);
      this.order = current ? [current, ...this.shuffled(rest)] : this.shuffled(rest);
    } else {
      this.order = [...this.entries];
    }
    this.position = current ? this.order.indexOf(current) : this.order.length > 0 ? 0 : -1;
  }

  private wrap(item: T): QueueEntry<T> {
    return { id: this.nextId++, item };
  }

  // Mélange de Fisher-Yates.
  private shuffled(list: QueueEntry<T>[]): QueueEntry<T>[] {
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }
}
