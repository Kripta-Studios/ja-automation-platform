import { createHash } from 'node:crypto';
import {
  closeSync,
  constants as fsConstants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
} from 'node:fs';
import { resolve, sep } from 'node:path';

/**
 * Read one private file by its server-owned storage key and prove it is exactly the frozen
 * bytes (sha256 + byte length). Shared by e-mail attachments at queue time (database) and at
 * delivery time (portal mail worker).
 *
 * - the key is relative, has no empty, `.` or `..` segment, no backslash and no control character;
 * - no path component under the root is a symlink, and the final file is opened with O_NOFOLLOW;
 * - the descriptor is the same inode as the checked path and a regular file of the frozen size;
 * - the bytes hash to the frozen sha256.
 *
 * Throws `PrivateFileProofError` (message without the path) on any mismatch.
 */
export class PrivateFileProofError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PrivateFileProofError';
  }
}

const SHA256 = /^[a-f0-9]{64}$/u;

export function assertPrivateStorageKey(storageKey: string): void {
  if (
    typeof storageKey !== 'string' ||
    !storageKey ||
    storageKey.length > 1024 ||
    storageKey.startsWith('/') ||
    storageKey.includes('\\') ||
    storageKey.includes(':') ||
    storageKey.toLowerCase().includes('%2e') ||
    [...storageKey].some((character) => (character.codePointAt(0) ?? 0) < 0x20) ||
    storageKey.split('/').some((part) => !part || part === '.' || part === '..')
  )
    throw new PrivateFileProofError('Invalid private storage key');
}

export function readVerifiedPrivateFile(
  documentRoot: string,
  storageKey: string,
  sha256: string,
  byteLength: number,
  maxBytes: number,
): Buffer {
  assertPrivateStorageKey(storageKey);
  if (!SHA256.test(sha256)) throw new PrivateFileProofError('Invalid private file hash');
  if (!Number.isSafeInteger(byteLength) || byteLength <= 0 || byteLength > maxBytes)
    throw new PrivateFileProofError('Invalid private file size');
  const rootStats = lstatSync(documentRoot);
  if (rootStats.isSymbolicLink() || !rootStats.isDirectory())
    throw new PrivateFileProofError('Private file root is not a real directory');
  const root = realpathSync(documentRoot);
  let path = root;
  for (const part of storageKey.split('/')) {
    path = resolve(path, part);
    if (lstatSync(path).isSymbolicLink()) throw new PrivateFileProofError('Private file symlink rejected');
  }
  if (!realpathSync(path).startsWith(root + sep))
    throw new PrivateFileProofError('Private file escapes its root');
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size !== byteLength)
    throw new PrivateFileProofError('Private file size changed');
  const noFollow = (fsConstants as typeof fsConstants & { O_NOFOLLOW?: number }).O_NOFOLLOW ?? 0;
  const descriptor = openSync(path, fsConstants.O_RDONLY | noFollow);
  let content: Buffer;
  try {
    const opened = fstatSync(descriptor);
    if (
      !opened.isFile() ||
      opened.size !== stat.size ||
      opened.dev !== stat.dev ||
      opened.ino !== stat.ino
    )
      throw new PrivateFileProofError('Private file changed during read');
    content = readFileSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
  if (
    content.length !== byteLength ||
    createHash('sha256').update(content).digest('hex') !== sha256
  )
    throw new PrivateFileProofError('Private file integrity mismatch');
  return content;
}

/** The private document root used by the database layer (same default as the PDF proof). */
export function privateDocumentRoot(): string {
  return resolve(process.env.JA_DOCUMENT_ROOT ?? process.env.JA_FILES_ROOT ?? 'data/documents');
}
