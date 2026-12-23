import type { DataState } from './types';
import * as local from './db';
import * as cloud from './cloud';

/** Picks cloud storage when Supabase is configured, otherwise the browser's IndexedDB. */
const backend = cloud.cloudEnabled ? cloud : local;

export const loadAll = (): Promise<DataState> => backend.loadAll();
export const persistDiff = (prev: DataState, next: DataState): Promise<void> => backend.persistDiff(prev, next);
export const replaceAll = (state: DataState): Promise<void> => backend.replaceAll(state);

export const FREE_ACTIVITY_LIMIT = 1;
export type { Plan } from './cloud';

/** Without cloud storage there are no accounts, so there are no limits. */
export const fetchPlan = () => (cloud.cloudEnabled ? cloud.fetchPlan() : Promise.resolve({ pro: true, proUntil: null }));
export const peekDeviceData = () => (cloud.cloudEnabled ? local.peekAll() : Promise.resolve(null));
