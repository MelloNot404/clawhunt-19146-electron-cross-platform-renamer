/**
 * Platform-independent path validation, normalization, collision keying,
 * and keyboard shortcut mapping for CrossRename (reference solution).
 */
import path from 'node:path';

export const SUPPORTED_PLATFORMS = new Set(['win32', 'darwin', 'linux']);

const WIN_ILLEGAL_RE = /[<>:"/\\|?*\x00-\x1f]/;
const WIN_RESERVED_RE = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\..*)?$/i;
const DARWIN_ILLEGAL_RE = /[/:\\\x00]/;
const LINUX_ILLEGAL_RE = /[/\x00]/;

export function normalizePlatform(platform) {
  if (typeof platform === 'string' && SUPPORTED_PLATFORMS.has(platform)) {
    return platform;
  }
  return SUPPORTED_PLATFORMS.has(process.platform) ? process.platform : 'linux';
}

export function getPathImpl(platform) {
  return normalizePlatform(platform) === 'win32' ? path.win32 : path.posix;
}

export function joinSafe(dir, name, platform = process.platform) {
  const impl = normalizePlatform(platform) === 'win32' ? path.win32 : path.posix;
  // Use host path for actual disk operations when joining against host dir
  const hostResolved = path.resolve(dir, name);
  const hostDir = path.resolve(dir);
  const rel = path.relative(hostDir, hostResolved);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`PATH_TRAVERSAL: ${name}`);
  }
  return {
    diskPath: hostResolved,
    displayPath: impl.join(dir, name),
  };
}

/**
 * Returns the platform-appropriate collision key for a single filename.
 * - win32: case-insensitive + NFC-normalized
 * - darwin: case-insensitive + NFC-normalized (catches NFD e+acute vs NFC e-acute)
 * - linux: exact byte-sensitive NFC-preserved string
 */
export function collisionKey(name, platform = 'linux') {
  const p = normalizePlatform(platform);
  if (p === 'win32' || p === 'darwin') {
    return name.normalize('NFC').toLowerCase();
  }
  return name;
}

export function validateTargetName(name, { dir = '', platform = 'linux' } = {}) {
  const p = normalizePlatform(platform);
  const errors = [];

  if (typeof name !== 'string' || name.length === 0) {
    errors.push({ code: 'EMPTY_NAME', message: 'Target filename cannot be empty.' });
    return errors;
  }

  if (name === '.' || name === '..' || name.includes('\x00')) {
    errors.push({ code: 'PATH_TRAVERSAL', message: 'Relative segments or NUL bytes are forbidden.' });
    return errors;
  }

  if (name.includes('/') || (p === 'win32' && name.includes('\\'))) {
    errors.push({ code: 'ILLEGAL_SEPARATOR', message: 'Target filename must not contain path separators.' });
  }

  if (name.includes('\\') && p !== 'win32' && name.includes('..')) {
    errors.push({ code: 'PATH_TRAVERSAL', message: 'Potential path traversal segment detected.' });
  }

  const byteLen = Buffer.byteLength(name, 'utf8');
  if (p === 'win32') {
    if (WIN_ILLEGAL_RE.test(name)) {
      errors.push({ code: 'WIN_ILLEGAL_CHAR', message: 'Contains illegal Windows character (<>:"/\\|?* or control char).' });
    }
    if (WIN_RESERVED_RE.test(name)) {
      errors.push({ code: 'WIN_RESERVED_NAME', message: 'Matches a reserved Windows device name (CON, PRN, AUX, NUL, COM1-9, LPT1-9).' });
    }
    if (name.endsWith(' ') || name.endsWith('.')) {
      errors.push({ code: 'WIN_TRAILING_CHAR', message: 'Windows filenames cannot end with a space or period.' });
    }
    if (name.length > 255) {
      errors.push({ code: 'NAME_TOO_LONG', message: `Filename exceeds 255 UTF-16 code units (${name.length}).` });
    }
    if (dir) {
      const fullPath = path.win32.join(dir, name);
      if (fullPath.length > 260) {
        errors.push({ code: 'WIN_PATH_TOO_LONG', message: `Full Windows path exceeds 260 chars (${fullPath.length}).` });
      }
    }
  } else if (p === 'darwin') {
    if (DARWIN_ILLEGAL_RE.test(name)) {
      errors.push({ code: 'DARWIN_ILLEGAL_CHAR', message: 'Contains illegal macOS character (/, :, \\, or NUL).' });
    }
    if (byteLen > 255) {
      errors.push({ code: 'NAME_TOO_LONG', message: `Filename exceeds 255 UTF-8 bytes (${byteLen}).` });
    }
  } else {
    if (LINUX_ILLEGAL_RE.test(name)) {
      errors.push({ code: 'LINUX_ILLEGAL_CHAR', message: 'Contains illegal Linux character (/ or NUL).' });
    }
    if (byteLen > 255) {
      errors.push({ code: 'NAME_TOO_LONG', message: `Filename exceeds 255 UTF-8 bytes (${byteLen}).` });
    }
  }

  // Deduplicate error codes cleanly
  const seen = new Set();
  return errors.filter((e) => {
    if (seen.has(e.code)) return false;
    seen.add(e.code);
    return true;
  });
}

export function getShortcuts(platform = process.platform) {
  const p = normalizePlatform(platform);
  const isMac = p === 'darwin';
  const modLabel = isMac ? '⌘' : 'Ctrl';
  const modKey = isMac ? 'metaKey' : 'ctrlKey';
  const accelPrefix = isMac ? 'Cmd' : 'Ctrl';
  return {
    platform: p,
    modifier: isMac ? 'Meta' : 'Ctrl',
    label: modLabel,
    preview: { accelerator: `${accelPrefix}+P`, key: 'p', modifier: modKey, display: `${modLabel}+P` },
    execute: { accelerator: `${accelPrefix}+Enter`, key: 'Enter', modifier: modKey, display: `${modLabel}+Enter` },
    undo: { accelerator: `${accelPrefix}+Z`, key: 'z', modifier: modKey, display: `${modLabel}+Z` },
  };
}
