/* Keeps the player's city in the browser (IndexedDB) and brings it back on the next visit.

   Saving is incremental: each chunk is a record of its own, written again only when its save
   version has moved since the last save. A save of a city where little happened writes the small
   state record and a handful of chunks.

   The citizens are saved in the state record, but the map only ever starts them: it is the Citizens
   page that lives their months. So a save of the map writes the citizens for a new city, and
   otherwise leaves the saved ones alone; the map may be open in another tab with older ones. */

import type { CityModel } from '../model/city/city-model';
import { captureChunk, captureState, isLoadable, restoreCity, type CitySnapshot, type SavedChunk, type SavedCityState } from '../model/save/city-snapshot';
import type { TileChunk } from '../model/map/storage/chunked-tile-store';
import type { CitizensSave } from './citizens/citizens';
import type { PlannedRoute } from './freeway-planning/freeway-plan-book';

/** The planner's own record: its routes (with their exit marks) and the next route number. */
export interface PlannerSave {
  plans: PlannedRoute[];
  nextId: number;
}

export interface SavedGame extends CitySnapshot {
  planner: PlannerSave;
  /** The citizens. Cities saved before there were any have none. */
  citizens?: unknown;
}

/** The citizens of a saved city, read without its map. */
export interface SavedCitizens {
  /** Undefined for a city saved before there were citizens. */
  citizens: unknown;
}

export interface SaveUpdate {
  state: SavedCityState;
  planner: PlannerSave;
  /** Written for a new city, or when none are saved yet; otherwise the saved citizens stay. */
  citizens: CitizensSave;
  chunks: SavedChunk[];
  replaceAll: boolean;
}

/** Where saves go. */
export interface SaveBackend {
  load(): Promise<SavedGame | null>;
  /** The saved citizens only: quick, however big the map. Null when no city is saved. */
  loadCitizens(): Promise<SavedCitizens | null>;
  /**
   * Replace the saved citizens with what `change` makes of them, in one step, so nothing written
   * in between is lost. Resolves to false, with nothing written, when no city is saved.
   */
  updateCitizens(change: (saved: SavedCitizens) => CitizensSave): Promise<boolean>;
  /** Write the state and these chunks; with `replaceAll`, chunks not listed are deleted first. */
  write(update: SaveUpdate): Promise<void>;
  clear(): Promise<void>;
}

/** The planner, as saving sees it. */
export interface PlannerRecord {
  snapshot(): PlannerSave;
  restore(saved: PlannerSave): void;
}

/** The citizens, as saving sees them. */
export interface CitizensRecord {
  /** Dollars left to the city so far. */
  readonly wealthWithoutHeir: number;
  snapshot(): CitizensSave;
  restore(saved: unknown): void;
}

export class SaveGame {
  private savedVersions = new WeakMap<TileChunk, number>();
  /** The next save replaces every chunk record (a new city was started). */
  private replaceAll = true;
  private saving: Promise<number> | null = null;
  /** Set once the page is on its way out: no more saves start after the last one. */
  private leaving = false;

  constructor(
    private readonly model: CityModel,
    private readonly planner: PlannerRecord,
    private readonly citizens: CitizensRecord,
    private readonly backend: SaveBackend,
    private readonly gridSize: number,
  ) {}

  /** Load the saved city, if there is one this version of the game can read. Returns whether it did. */
  async load(): Promise<boolean> {
    const saved = await this.backend.load();
    if (!saved || !isLoadable(saved, this.gridSize)) return false;
    restoreCity(this.model, saved);
    this.planner.restore(saved.planner);
    if (saved.citizens !== undefined) {
      this.citizens.restore(saved.citizens);
      // Their months pass on the Citizens page: what they left to the city since the map was last saved comes in now.
      this.model.treasury.receiveFromCitizens(this.citizens.wealthWithoutHeir);
    }
    // What was just loaded is what's stored.
    this.replaceAll = false;
    this.savedVersions = new WeakMap();
    for (const chunk of this.model.map.builtChunks()) this.savedVersions.set(chunk, this.model.map.saveVersionOf(chunk));
    return true;
  }

  /** The player started a new city: the next save replaces the old one entirely. */
  startNewCity(): void {
    this.replaceAll = true;
    this.savedVersions = new WeakMap();
  }

  /** Write what changed since the last save. Resolves to the number of chunks written. */
  save(): Promise<number> {
    // One save at a time; a call during a save waits for it, then saves again.
    const previous = this.saving ?? Promise.resolve(0);
    const next = previous.then(() => this.writeChanges(), () => this.writeChanges());
    this.saving = next;
    void next.finally(() => { if (this.saving === next) this.saving = null; });
    return next;
  }

  private async writeChanges(): Promise<number> {
    const map = this.model.map;
    const changed: { chunk: TileChunk; version: number }[] = [];
    for (const chunk of map.builtChunks()) {
      const version = map.saveVersionOf(chunk);
      if (this.replaceAll || this.savedVersions.get(chunk) !== version) changed.push({ chunk, version });
    }
    const replaceAll = this.replaceAll;
    await this.backend.write({
      state: captureState(this.model, this.gridSize),
      planner: this.planner.snapshot(),
      citizens: this.citizens.snapshot(),
      chunks: changed.map(({ chunk }) => captureChunk(this.model, chunk)),
      replaceAll,
    });
    if (replaceAll) this.replaceAll = false;
    for (const { chunk, version } of changed) this.savedVersions.set(chunk, version);
    return changed.length;
  }

  /**
   * Save, then stop saving: the page is about to go. Resolves when the save is written, or after
   * `limitMilliseconds` at most, so leaving is never held up for long.
   *
   * A save must not still be running when the page goes. The browser either cuts it off (the save is
   * lost) or freezes the page with it half done in the back/forward cache, where it keeps the save
   * locked: the next page to load the city would then wait for it forever.
   */
  async saveBeforeLeaving(limitMilliseconds: number): Promise<void> {
    const saved = this.save().catch((error: unknown) => { console.warn('Saving the city failed', error); });
    this.leaving = true;
    await Promise.race([saved, new Promise((resolve) => setTimeout(resolve, limitMilliseconds))]);
  }

  /**
   * Save every `intervalMs`, and when the player switches to another tab. Nothing starts while the
   * page is being left (see saveBeforeLeaving). Returns a function that stops it.
   */
  startAutosave(intervalMs: number): () => void {
    const saveQuietly = () => {
      if (this.leaving) return;
      this.save().catch((error: unknown) => { console.warn('Saving the city failed', error); });
    };
    const timer = setInterval(saveQuietly, intervalMs);
    const onHidden = () => { if (document.visibilityState === 'hidden') saveQuietly(); };
    // Once the page is going, it's too late to start a save.
    const onLeaving = () => { this.leaving = true; };
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', onLeaving);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', onLeaving);
    };
  }

  /** The page came back from the back/forward cache: saving resumes. */
  resume(): void {
    this.leaving = false;
  }
}

/** Keeps saves in memory: for tests, and when the browser offers no storage. */
export class MemorySaveBackend implements SaveBackend {
  private state: StoredState | null = null;
  private readonly chunks = new Map<number, SavedChunk>();
  writes = 0;

  load(): Promise<SavedGame | null> {
    const stored = this.state;
    if (!stored) return Promise.resolve(null);
    return Promise.resolve(structuredClone({ ...stored, chunks: [...this.chunks.values()] }));
  }

  loadCitizens(): Promise<SavedCitizens | null> {
    const stored = this.state;
    return Promise.resolve(stored ? structuredClone({ citizens: stored.citizens }) : null);
  }

  updateCitizens(change: (saved: SavedCitizens) => CitizensSave): Promise<boolean> {
    const stored = this.state;
    if (!stored) return Promise.resolve(false);
    this.state = structuredClone({ ...stored, citizens: change({ citizens: stored.citizens }) });
    return Promise.resolve(true);
  }

  write(update: SaveUpdate): Promise<void> {
    this.writes++;
    if (update.replaceAll) this.chunks.clear();
    this.state = structuredClone(stateToStore(update, this.state ?? undefined));
    for (const chunk of update.chunks) this.chunks.set(chunk.key, structuredClone(chunk));
    return Promise.resolve();
  }

  clear(): Promise<void> {
    this.state = null;
    this.chunks.clear();
    return Promise.resolve();
  }

  get chunkCount(): number {
    return this.chunks.size;
  }
}

/** Cities saved before a new city started as empty land sit under the old name, 'metro-game', untouched. */
const DATABASE_NAME = 'metro-game-2';
const DATABASE_VERSION = 1;
const STATE_STORE = 'state';
const CHUNK_STORE = 'chunks';
const STATE_KEY = 'city';

/** The one record that is not a chunk. */
interface StoredState {
  state: SavedCityState;
  planner: PlannerSave;
  citizens?: unknown;
}

/** The state record for a save, keeping the citizens already saved unless the city is a new one. */
function stateToStore(update: SaveUpdate, stored: StoredState | undefined): StoredState {
  const keptCitizens = update.replaceAll ? undefined : stored?.citizens;
  return { state: update.state, planner: update.planner, citizens: keptCitizens ?? update.citizens };
}

/** Turn an IndexedDB request into a promise. */
function completed<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => { resolve(request.result); };
    request.onerror = () => { reject(request.error ?? new Error('IndexedDB request failed')); };
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => { resolve(); };
    transaction.onabort = () => { reject(transaction.error ?? new Error('IndexedDB transaction aborted')); };
    transaction.onerror = () => { reject(transaction.error ?? new Error('IndexedDB transaction failed')); };
  });
}

/** Saves in the browser's IndexedDB: one record for the state, one per chunk. */
export class IndexedDbSaveBackend implements SaveBackend {
  private constructor(private readonly database: IDBDatabase) {}

  /** Open the database, or null when the browser won't give us one (private windows, old browsers). */
  static async open(): Promise<IndexedDbSaveBackend | null> {
    if (typeof indexedDB === 'undefined') return null;
    try {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STATE_STORE)) database.createObjectStore(STATE_STORE);
        if (!database.objectStoreNames.contains(CHUNK_STORE)) database.createObjectStore(CHUNK_STORE, { keyPath: 'key' });
      };
      return new IndexedDbSaveBackend(await completed(request));
    } catch (error) {
      console.warn('The city cannot be saved in this browser', error);
      return null;
    }
  }

  async load(): Promise<SavedGame | null> {
    const transaction = this.database.transaction([STATE_STORE, CHUNK_STORE], 'readonly');
    const stored = await completed(transaction.objectStore(STATE_STORE).get(STATE_KEY)) as StoredState | undefined;
    const chunks = await completed(transaction.objectStore(CHUNK_STORE).getAll()) as SavedChunk[];
    return stored ? { ...stored, chunks } : null;
  }

  async loadCitizens(): Promise<SavedCitizens | null> {
    const transaction = this.database.transaction([STATE_STORE], 'readonly');
    const stored = await completed(transaction.objectStore(STATE_STORE).get(STATE_KEY)) as StoredState | undefined;
    return stored ? { citizens: stored.citizens } : null;
  }

  async updateCitizens(change: (saved: SavedCitizens) => CitizensSave): Promise<boolean> {
    const transaction = this.database.transaction([STATE_STORE], 'readwrite');
    const stateStore = transaction.objectStore(STATE_STORE);
    const stored = await completed(stateStore.get(STATE_KEY)) as StoredState | undefined;
    if (!stored) return false;
    stateStore.put({ ...stored, citizens: change({ citizens: stored.citizens }) }, STATE_KEY);
    await transactionDone(transaction);
    return true;
  }

  async write(update: SaveUpdate): Promise<void> {
    const transaction = this.database.transaction([STATE_STORE, CHUNK_STORE], 'readwrite');
    const chunkStore = transaction.objectStore(CHUNK_STORE);
    if (update.replaceAll) chunkStore.clear();
    for (const chunk of update.chunks) chunkStore.put(chunk);
    const stateStore = transaction.objectStore(STATE_STORE);
    const stored = await completed(stateStore.get(STATE_KEY)) as StoredState | undefined;
    stateStore.put(stateToStore(update, stored), STATE_KEY);
    await transactionDone(transaction);
  }

  async clear(): Promise<void> {
    const transaction = this.database.transaction([STATE_STORE, CHUNK_STORE], 'readwrite');
    transaction.objectStore(STATE_STORE).clear();
    transaction.objectStore(CHUNK_STORE).clear();
    await transactionDone(transaction);
  }
}
