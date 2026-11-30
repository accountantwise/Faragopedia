/** Per-page read state from GET /pages/metadata (backend `.page-metadata.json`). */
export interface PageMeta {
  read: boolean;
  read_at: string | null;
  /** When ingest or lint last wrote the page (UTC, "YYYY-MM-DD HH:MM:SS"). Absent on old entries. */
  changed_at?: string | null;
  /** Whether that write created the page or changed an existing one. Absent on old entries. */
  change?: 'created' | 'updated';
}

export type PagesMetadata = Record<string, PageMeta>;

/** Short "how long ago" for a backend UTC timestamp, e.g. "5m", "3h", "2d", "14 Nov". */
export function timeAgo(utc: string | null | undefined, now: Date = new Date()): string {
  if (!utc) return '';
  const then = new Date(utc.replace(' ', 'T') + 'Z');
  if (isNaN(then.getTime())) return '';
  const mins = Math.max(0, Math.round((now.getTime() - then.getTime()) / 60000));
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d`;
  return then.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
