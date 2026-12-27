'use strict';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function isNonEmptyString(val, minLen = 1, maxLen = 200) {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  return trimmed.length >= minLen && trimmed.length <= maxLen;
}

function cleanString(val, maxLen = 500) {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function isValidEmail(val) {
  return typeof val === 'string' && val.trim().length <= 160 && EMAIL_RE.test(val.trim());
}

function isValidDate(val) {
  if (typeof val !== 'string' || !DATE_RE.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function isValidTime(val) {
  return typeof val === 'string' && TIME_RE.test(val);
}

function isValidColor(val) {
  return typeof val === 'string' && COLOR_RE.test(val);
}

function isOneOf(val, allowed) {
  return typeof val === 'string' && allowed.includes(val);
}

function parsePositiveInt(val) {
  const n = Number(val);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}

function parseFiniteNumber(val, min = 0, max = 1_000_000) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

function getInitials(name) {
  const parts = String(name || 'TD')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'TD';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const AVATAR_PALETTE = [
  '#4F46E5',
  '#0D9488',
  '#D97706',
  '#E11D48',
  '#2563EB',
  '#7C3AED',
  '#059669',
  '#EA580C',
];

function pickColor(seed) {
  const str = String(seed || 'TD');
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

/**
 * Formula-safe CSV cell escaping (prevents spreadsheet formula injection).
 */
function csvCell(value) {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsv(headers, rows) {
  const headerLine = headers.map(csvCell).join(',');
  const dataLines = rows.map((row) => row.map(csvCell).join(','));
  return [headerLine, ...dataLines].join('\r\n');
}

function getMondayISO(dateInput) {
  const dt = dateInput ? new Date(dateInput + 'T00:00:00Z') : new Date();
  const day = dt.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + diff);
  return dt.toISOString().slice(0, 10);
}

function addDaysISO(dateStr, days) {
  const dt = new Date(dateStr + 'T00:00:00Z');
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

module.exports = {
  isNonEmptyString,
  cleanString,
  isValidEmail,
  isValidDate,
  isValidTime,
  isValidColor,
  isOneOf,
  parsePositiveInt,
  parseFiniteNumber,
  getInitials,
  pickColor,
  AVATAR_PALETTE,
  csvCell,
  toCsv,
  getMondayISO,
  addDaysISO,
  todayISO,
};
