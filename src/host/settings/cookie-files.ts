/** Temporary Netscape cookie files for yt-dlp child processes (mode 0600, always removed). */
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

export const TEMP_COOKIE_PREFIX = '.yt-cookies-';

/** Write a temporary Netscape cookie file for yt-dlp, then always remove it. */
export async function withTempYoutubeCookies<T>(dataRoot: string, content: string, fn: (file: string) => Promise<T>): Promise<T> {
  if (!content) return fn('');
  await fs.mkdir(dataRoot, { recursive: true });
  const file = join(dataRoot, `${TEMP_COOKIE_PREFIX + process.pid}-${randomBytes(8).toString('hex')}.txt`);
  await fs.writeFile(file, content, { encoding: 'utf8', mode: 0o600 });
  try {
    await fs.chmod(file, 0o600);
  } catch {}
  try {
    return await fn(file);
  } finally {
    try {
      await fs.rm(file, { force: true });
    } catch {}
  }
}
