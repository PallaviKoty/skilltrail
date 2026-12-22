import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { DataState } from './types';
import * as local from './db';

/**
 * Optional cloud storage (Supabase). Enabled only when VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set.
 * Every record is one row in `records` (user_id, store, id, data); row-level security limits each login to its own rows.
 */
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const cloudEnabled = Boolean(url && key);
export const supabase: SupabaseClient | null = cloudEnabled ? createClient(url!, key!) : null;

type StoreName = 'activities' | 'packages' | 'sessions';
const STORES: StoreName[] = ['activities', 'packages', 'sessions'];
type Row = { user_id: string; store: StoreName; id: string; data: unknown };

function client(): SupabaseClient {
  if (!supabase) throw new local.StorageError('Cloud storage is not configured.');
  return supabase;
}

async function userId(): Promise<string> {
  const { data } = await client().auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new local.StorageError('You are signed out. Please sign in again.');
  return id;
}

function check(error: { message: string } | null) {
  if (error) throw new local.StorageError(`Cloud storage error: ${error.message}`, error);
}

function toRows(uid: string, state: DataState): Row[] {
  return STORES.flatMap((store) =>
    (state[store] as { id: string }[]).map((rec) => ({ user_id: uid, store, id: rec.id, data: rec })),
  );
}

async function upsert(rows: Row[]) {
  for (let i = 0; i < rows.length; i += 500) {
    check((await client().from('records').upsert(rows.slice(i, i + 500))).error);
  }
}

/** Load this login's data. First sign-in: uploads whatever this browser already holds (keeps existing records). */
export async function loadAll(): Promise<DataState> {
  const uid = await userId();
  const out: DataState = { activities: [], packages: [], sessions: [] };
  let count = 0;
  for (let from = 0; ; from += 1000) {
    const { data, error } = await client()
      .from('records')
      .select('store,data')
      .eq('user_id', uid)
      .order('store')
      .order('id')
      .range(from, from + 999);
    check(error);
    for (const r of data ?? []) {
      (out[r.store as StoreName] as unknown[]).push(r.data);
      count++;
    }
    if (!data || data.length < 1000) break;
  }
  if (count > 0) return out;
  const seed = await local.loadAll();
  await upsert(toRows(uid, seed));
  return seed;
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export async function persistDiff(prev: DataState, next: DataState): Promise<void> {
  const uid = await userId();
  const puts: Row[] = [];
  const dels: Record<StoreName, string[]> = { activities: [], packages: [], sessions: [] };
  for (const store of STORES) {
    const a = prev[store] as { id: string }[];
    const b = next[store] as { id: string }[];
    const prevById = new Map(a.map((x) => [x.id, x]));
    const nextIds = new Set(b.map((x) => x.id));
    for (const x of b) {
      const old = prevById.get(x.id);
      if (!old || !sameJson(old, x)) puts.push({ user_id: uid, store, id: x.id, data: x });
    }
    for (const x of a) if (!nextIds.has(x.id)) dels[store].push(x.id);
  }
  await upsert(puts);
  for (const store of STORES) {
    if (dels[store].length) {
      check((await client().from('records').delete().eq('user_id', uid).eq('store', store).in('id', dels[store])).error);
    }
  }
}

export async function replaceAll(state: DataState): Promise<void> {
  const uid = await userId();
  check((await client().from('records').delete().eq('user_id', uid)).error);
  await upsert(toRows(uid, state));
}
