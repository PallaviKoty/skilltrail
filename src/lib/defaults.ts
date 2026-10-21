import type { Activity, DataState } from './types';
import { toISO, monthStart } from './dates';

export const DEFAULT_ACTIVITY_DEFS = [
  { id: 'act-dance', name: 'Dance', dayOfWeek: 3, startTime: '17:00', endTime: '18:00', color: '#ec4899' },
  { id: 'act-music', name: 'Music', dayOfWeek: 4, startTime: '16:30', endTime: '17:30', color: '#8b5cf6' },
  { id: 'act-taekwondo', name: 'Taekwondo', dayOfWeek: 5, startTime: '17:30', endTime: '18:30', color: '#0d9488' },
  { id: 'act-swimming', name: 'Swimming', dayOfWeek: 0, startTime: '10:00', endTime: '11:00', color: '#0ea5e9' },
] as const;

export function defaultActivities(today = toISO(new Date())): Activity[] {
  const now = new Date().toISOString();
  return DEFAULT_ACTIVITY_DEFS.map((d) => ({
    ...d,
    dayOfWeek: d.dayOfWeek as Activity['dayOfWeek'],
    venue: '',
    active: true,
    scheduleStart: monthStart(today),
    createdAt: now,
    updatedAt: now,
  }));
}

export const emptyData = (): DataState => ({ activities: [], packages: [], sessions: [] });

