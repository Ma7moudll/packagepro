import { AppError } from '../../utils/errors';

const LOCAL_PREFIX = '/api/files/';

/**
 * A client-supplied DesignFile.fileUrl that points at local storage may only name a file under
 * this design's own folder. Otherwise the server-side readers (pre-press, approval snapshot)
 * would read any stored key, such as another customer's design or snapshot, bypassing the file-access rules.
 * Non-local URLs are left to fetchStoredFile's host allowlist.
 */
export function assertClientFileUrlAllowed(fileUrl: string, designId: string): void {
  if (!fileUrl.startsWith(LOCAL_PREFIX)) {
    if (/^\s*\/(?!\/)/.test(fileUrl) || /^\s*\.{0,2}\//.test(fileUrl)) throw new AppError(400, 'Invalid file URL');
    return;
  }
  let key: string;
  try {
    key = decodeURIComponent(fileUrl.slice(LOCAL_PREFIX.length).split(/[?#]/)[0]);
  } catch {
    throw new AppError(400, 'Invalid file URL');
  }
  const prefix = `designs/${designId}/`;
  if (!key.startsWith(prefix) || key.length === prefix.length || key.split('/').some((p) => p === '..' || p === '.' || p === '') || key.includes('\\') || key.includes('\0')) {
    throw new AppError(400, 'Invalid file URL');
  }
}
