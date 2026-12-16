import { readdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';

// A synced editor copy such as "app 2.ts" is still a TypeScript input.
// Fail before building or packing; do not remove any source file.
async function rejectCopies(dir) {
  const entries = await readdir(dir, { withFileTypes: true }).catch((error) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const names = new Set(entries.map((entry) => entry.name));
  for (const entry of entries) {
    const path = resolve(dir, entry.name);
    if (entry.isDirectory()) await rejectCopies(path);
    else if (
      / \d+\.[^.]+$/.test(entry.name) &&
      names.has(entry.name.replace(/ \d+(?=\.[^.]+$)/, ''))
    ) {
      throw new Error(`Move duplicate package input out of the package before building: ${path}`);
    }
  }
}
for (const dir of ['src', 'tests', 'skills']) await rejectCopies(resolve(process.cwd(), dir));
await rm(resolve(process.cwd(), 'dist'), { force: true, recursive: true });
