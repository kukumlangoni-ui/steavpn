export function todayISO(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

export function parseISODate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function daysUntil(value: string | null | undefined): number | null {
  const due = parseISODate(value);
  if (!due) return null;
  const now = new Date();
  const todayUTC = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((due.getTime() - todayUTC) / 86_400_000);
}

export function addDaysISO(value: string | null | undefined, days: number): string {
  const base = parseISODate(value) ?? parseISODate(todayISO());
  if (!base) return todayISO();
  return new Date(base.getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

export function planDurationDays(plan: string | null | undefined): number {
  const value = (plan || '').toLowerCase();
  if (/(year|annual|12\s*month|365)/.test(value)) return 365;
  if (/(6\s*month|half|180)/.test(value)) return 180;
  if (/(3\s*month|quarter|90)/.test(value)) return 90;
  if (/(week|7\s*day)/.test(value)) return 7;
  return 30;
}

export function formatDate(value: string | null | undefined): string {
  const date = parseISODate(value);
  if (!date) return value?.trim() || '—';
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatTimestamp(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}
