import type { DataState } from './types';
import * as local from './db';
import * as cloud from './cloud';

/** Picks cloud storage when Supabase is configured, otherwise the browser's IndexedDB. */
const backend = cloud.cloudEnabled ? cloud : local;

export const loadAll = (): Promise<DataState> => backend.loadAll();
export const persistDiff = (prev: DataState, next: DataState): Promise<void> => backend.persistDiff(prev, next);
export const replaceAll = (state: DataState): Promise<void> => backend.replaceAll(state);
