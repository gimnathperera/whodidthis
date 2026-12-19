export type DisplayMode = 'minimal' | 'standard' | 'detailed';
export type DateFormat = 'relative' | 'absolute';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

const relativeFormatter = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/** "just now", "5 minutes ago", "yesterday", "3 days ago", "2 years ago". */
export function formatRelative(time: number, now: number = Date.now()): string {
  const diff = now - time;
  if (diff < 45 * SECOND && diff > -45 * SECOND) return 'just now';
  const abs = Math.abs(diff);
  const sign = diff >= 0 ? -1 : 1;
  const unit = (value: number, name: Intl.RelativeTimeFormatUnit) =>
    relativeFormatter.format(sign * Math.max(1, Math.round(value)), name);
  if (abs < HOUR) return unit(abs / MINUTE, 'minute');
  if (abs < DAY) return unit(abs / HOUR, 'hour');
  if (abs < WEEK) return unit(abs / DAY, 'day');
  if (abs < MONTH) return unit(abs / WEEK, 'week');
  if (abs < YEAR) return unit(abs / MONTH, 'month');
  return unit(abs / YEAR, 'year');
}

export function formatShortDate(time: number, locale?: string): string {
  return new Date(time).toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatLongDateTime(time: number, locale?: string): string {
  return new Date(time).toLocaleString(locale, { dateStyle: 'long', timeStyle: 'short' });
}

export function formatDate(time: number, format: DateFormat, now?: number, locale?: string): string {
  return format === 'absolute' ? formatShortDate(time, locale) : formatRelative(time, now);
}

export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Shortens text to at most `max` characters (code points), preferring a word boundary,
 * and appends an ellipsis when shortened.
 */
export function truncate(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  const chars = Array.from(clean);
  if (chars.length <= max) return clean;
  if (max <= 1) return '…';
  const cut = chars.slice(0, max - 1).join('');
  const lastSpace = cut.lastIndexOf(' ');
  const base = lastSpace >= Math.floor(max * 0.6) ? cut.slice(0, lastSpace) : cut;
  return base.replace(/[\s.,;:!?\-–—(\[{]+$/u, '') + '…';
}

export function shortSha(sha: string): string {
  return sha.slice(0, 7);
}

export interface AnnotationParts {
  author: string;
  time: number;
  sha: string;
  summary: string;
  uncommitted: boolean;
}

export interface AnnotationOptions {
  mode: DisplayMode;
  dateFormat: DateFormat;
  maxMessageLength: number;
  now?: number;
}

export const SEPARATOR = ' · ';

/** The inline text, e.g. `John Smith · 3 days ago · Fix login validation`. */
export function formatAnnotation(parts: AnnotationParts, options: AnnotationOptions): string {
  if (parts.uncommitted) {
    return parts.author ? `${parts.author}${SEPARATOR}Uncommitted changes` : 'Uncommitted changes';
  }
  const segments = [parts.author, formatDate(parts.time, options.dateFormat, options.now)];
  if (options.mode === 'detailed') segments.push(shortSha(parts.sha));
  if (options.mode !== 'minimal' && parts.summary.trim()) {
    segments.push(truncate(parts.summary, options.maxMessageLength));
  }
  return segments.join(SEPARATOR);
}

export interface Identity {
  name?: string;
  email?: string;
}

/**
 * True when the author is the current Git user. Email decides when configured;
 * the name is used only when no email is configured. Uncertain means false.
 */
export function isCurrentUser(authorName: string, authorEmail: string, identity: Identity | undefined): boolean {
  if (!identity) return false;
  const email = identity.email?.trim().toLowerCase();
  if (email) {
    return authorEmail.trim().toLowerCase() === email;
  }
  const name = identity.name?.trim();
  return !!name && authorName.trim() === name;
}

/** Neutralises `$(icon)` syntax for Quick Pick labels and descriptions. */
export function noIcons(text: string): string {
  return text.replace(/\$\(/g, '$\u200b(');
}
