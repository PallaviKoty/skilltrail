import type { ClassSession, DataState, Package, Activity } from './types';
import { defaultActivities } from './defaults';

/**
 * Storage / repository layer. All persistence goes through IndexedDB.
 * Stores: activities, packages, sessions (class records incl. package allocation and make-up links), meta.
 */
const DB_NAME = 'kids-class-tracker';
const DB_VERSION = 1;
type StoreName = 'activities' | 'packages' | 'sessions';
const STORES: StoreName[] = ['activities', 'packages', 'sessions'];

let dbPromise: Promise<IDBDatabase> | null = null;

export class StorageError extends Error {
  constructor(message: string, public cause?: unknown) {
    super(message);
    this.name = 'StorageError';
  }
}

export function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new StorageError('IndexedDB is not available in this browser (private mode?).'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(new StorageError('Could not open the local database.', req.error));
    req.onblocked = () => reject(new StorageError('Database is blocked by another tab. Close other tabs and retry.'));
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

/** Close and forget the connection (used by tests). */
export async function closeDb(): Promise<void> {
  if (!dbPromise) return;
  const db = await dbPromise.catch(() => null);
  db?.close();
  dbPromise = null;
}

function reqToPromise<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((res, rej) => {
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error ?? new Error('Transaction aborted'));
  });
}

async function run<T>(fn: (db: IDBDatabase) => Promise<T>): Promise<T> {
  try {
    return await fn(await openDb());
  } catch (e) {
    if (e instanceof StorageError) throw e;
    throw new StorageError(`Storage error: ${e instanceof Error ? e.message : String(e)}`, e);
  }
}

/** Load all records. On the very first run, seeds the four default activities. */
export async function loadAll(): Promise<DataState> {
  return run(async (db) => {
    const tx = db.transaction([...STORES, 'meta'], 'readonly');
    const [activities, packages, sessions, seeded] = await Promise.all([
      reqToPromise(tx.objectStore('activities').getAll() as IDBRequest<Activity[]>),
      reqToPromise(tx.objectStore('packages').getAll() as IDBRequest<Package[]>),
      reqToPromise(tx.objectStore('sessions').getAll() as IDBRequest<ClassSession[]>),
      reqToPromise(tx.objectStore('meta').get('seeded')),
    ]);
    if (!seeded) {
      const defaults = defaultActivities();
      const wtx = db.transaction(['activities', 'meta'], 'readwrite');
      for (const a of defaults) wtx.objectStore('activities').put(a);
      wtx.objectStore('meta').put({ key: 'seeded', value: true });
      await txDone(wtx);
      return { activities: defaults, packages, sessions };
    }
    // One-off migration: Taekwondo used to default to red, which clashed with the red ✕ mark.
    // Only touched if the colour is still the old default (a colour you chose yourself is kept).
    const old = activities.find((a) => a.id === 'act-taekwondo' && a.color === '#ef4444');
    if (old) {
      const fixed = { ...old, color: '#0d9488', updatedAt: new Date().toISOString() };
      const mtx = db.transaction('activities', 'readwrite');
      mtx.objectStore('activities').put(fixed);
      await txDone(mtx);
      activities.splice(activities.indexOf(old), 1, fixed);
    }
    return { activities, packages, sessions };
  });
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Read this browser's saved data without seeding defaults. Returns null when there is nothing worth importing. */
export async function peekAll(): Promise<DataState | null> {
  try {
    return await run(async (db) => {
      const tx = db.transaction(STORES, 'readonly');
      const [activities, packages, sessions] = await Promise.all([
        reqToPromise(tx.objectStore('activities').getAll() as IDBRequest<Activity[]>),
        reqToPromise(tx.objectStore('packages').getAll() as IDBRequest<Package[]>),
        reqToPromise(tx.objectStore('sessions').getAll() as IDBRequest<ClassSession[]>),
      ]);
      const real = packages.some((p) => !p.isSample) || sessions.some((s) => !s.isSample);
      return real ? { activities, packages, sessions } : null;
    });
  } catch {
    return null;
  }
}

/** Persist the difference between two states atomically (single transaction). */
export async function persistDiff(prev: DataState, next: DataState): Promise<void> {
  const ops: { store: StoreName; put?: unknown; del?: string }[] = [];
  for (const store of STORES) {
    const a = prev[store] as { id: string }[];
    const b = next[store] as { id: string }[];
    const prevById = new Map(a.map((x) => [x.id, x]));
    const nextIds = new Set(b.map((x) => x.id));
    for (const x of b) {
      const old = prevById.get(x.id);
      if (!old || !sameJson(old, x)) ops.push({ store, put: x });
    }
    for (const x of a) if (!nextIds.has(x.id)) ops.push({ store, del: x.id });
  }
  if (!ops.length) return;
  await run(async (db) => {
    const tx = db.transaction(STORES, 'readwrite');
    for (const op of ops) {
      const os = tx.objectStore(op.store);
      if (op.del !== undefined) os.delete(op.del);
      else os.put(op.put);
    }
    await txDone(tx);
  });
}

/** Replace everything (used by restore). Atomic: all or nothing. */
export async function replaceAll(state: DataState): Promise<void> {
  await run(async (db) => {
    const tx = db.transaction([...STORES, 'meta'], 'readwrite');
    for (const s of STORES) {
      const os = tx.objectStore(s);
      os.clear();
      for (const rec of state[s]) os.put(rec);
    }
    tx.objectStore('meta').put({ key: 'seeded', value: true });
    await txDone(tx);
  });
}

/** Delete the whole database (tests / factory reset). */
export async function deleteDatabase(): Promise<void> {
  await closeDb();
  await new Promise<void>((res, rej) => {
    const r = indexedDB.deleteDatabase(DB_NAME);
    r.onsuccess = () => res();
    r.onerror = () => rej(r.error);
    r.onblocked = () => res();
  });
}

