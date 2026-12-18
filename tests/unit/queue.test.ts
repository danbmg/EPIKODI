import { describe, expect, it } from 'vitest';
import { PlayQueue } from '../../src/renderer/player/queue';

// Générateur pseudo-aléatoire déterministe pour les tests de mélange.
function seeded(seed = 42): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2 ** 31;
    return state / 2 ** 31;
  };
}

const upcoming = (queue: PlayQueue<string>) => queue.upcoming().map((entry) => entry.item);

describe('PlayQueue', () => {
  it('plays a list in order from the chosen item', () => {
    const queue = new PlayQueue<string>();
    expect(queue.replace(['a', 'b', 'c'], 1)).toBe('b');
    expect(upcoming(queue)).toEqual(['c']);
    expect(queue.next()).toBe('c');
    expect(queue.next()).toBeNull();
    expect(queue.current()).toBe('c');
    expect(queue.previous()).toBe('b');
  });

  it('adds items at the end or right after the current one', () => {
    const queue = new PlayQueue<string>();
    queue.replace(['a', 'b'], 0);
    queue.append(['c']);
    queue.playNext(['x']);
    expect(upcoming(queue)).toEqual(['x', 'b', 'c']);
  });

  it('starts from the first added item when the queue was empty', () => {
    const queue = new PlayQueue<string>();
    queue.append(['a', 'b']);
    expect(queue.current()).toBe('a');
    expect(upcoming(queue)).toEqual(['b']);
  });

  it('keeps the same item twice as two entries and removes them one by one', () => {
    const queue = new PlayQueue<string>();
    queue.replace(['a'], 0);
    queue.append(['b', 'b']);
    const [first] = queue.upcoming();
    queue.remove(first.id);
    expect(upcoming(queue)).toEqual(['b']);
  });

  it('never removes the item being played', () => {
    const queue = new PlayQueue<string>();
    queue.replace(['a', 'b'], 0);
    queue.remove(queue.currentEntry()!.id);
    expect(queue.current()).toBe('a');
    expect(queue.size()).toBe(2);
  });

  it('keeps the current item when an earlier entry is removed', () => {
    const queue = new PlayQueue<string>();
    queue.replace(['a', 'b', 'c'], 2);
    queue.remove(queue.list().entries[0].id);
    expect(queue.current()).toBe('c');
    expect(queue.list().position).toBe(1);
    expect(queue.previous()).toBe('b');
  });

  it('clears the upcoming items but keeps the current one', () => {
    const queue = new PlayQueue<string>();
    queue.replace(['a', 'b', 'c'], 1);
    queue.clearUpcoming();
    expect(queue.current()).toBe('b');
    expect(queue.size()).toBe(1);
  });

  it('jumps to an entry of the queue', () => {
    const queue = new PlayQueue<string>();
    queue.replace(['a', 'b', 'c'], 0);
    const target = queue.upcoming()[1];
    expect(queue.jump(target.id)).toBe('c');
    expect(queue.jump(999)).toBeNull();
  });

  it('repeats the whole queue', () => {
    const queue = new PlayQueue<string>();
    queue.replace(['a', 'b'], 1);
    queue.repeat = 'all';
    expect(queue.hasNext()).toBe(true);
    expect(queue.next(true)).toBe('a');
    expect(queue.previous()).toBe('b');
  });

  it('repeats one item only when it ends, not when the user skips', () => {
    const queue = new PlayQueue<string>();
    queue.replace(['a', 'b'], 0);
    queue.repeat = 'one';
    expect(queue.next(true)).toBe('a');
    expect(queue.next()).toBe('b');
  });

  it('shuffles the other items and keeps the current one first', () => {
    const queue = new PlayQueue<string>(seeded());
    const items = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    queue.replace(items, 2);
    queue.setShuffle(true);
    expect(queue.current()).toBe('c');
    const shuffled = upcoming(queue);
    expect([...shuffled].sort()).toEqual(['a', 'b', 'd', 'e', 'f', 'g', 'h']);
    expect(shuffled).not.toEqual(['a', 'b', 'd', 'e', 'f', 'g', 'h']);

    queue.next();
    const now = queue.current();
    queue.setShuffle(false);
    expect(queue.current()).toBe(now);
    expect(upcoming(queue)).toEqual(items.slice(items.indexOf(now!) + 1));
  });

  it('shuffles a new list when shuffle is already on', () => {
    const queue = new PlayQueue<string>(seeded(7));
    queue.shuffle = true;
    queue.replace(['a', 'b', 'c', 'd', 'e', 'f'], 3);
    expect(queue.current()).toBe('d');
    expect([...upcoming(queue)].sort()).toEqual(['a', 'b', 'c', 'e', 'f']);
  });
});
