import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { privateAppStudyStore } from '../dist/commands/learn-app.js';

test('App studies use the actual Git worktree and verify each private file', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'xgg-app-study-git-')));
  t.after(async () => rm(root, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q', root]);
  await writeFile(join(root, '.gitignore'), 'nested/\nprivate/\n!private/journal.ndjson\n');
  const nested = join(root, 'nested');
  execFileSync('git', ['init', '-q', nested]);
  await assert.rejects(privateAppStudyStore(nested), /private files ignored/);
  await writeFile(join(nested, '.gitignore'), 'state.json\njournal.ndjson\n.writer.lock\n');
  await assert.rejects(privateAppStudyStore(nested), /private files ignored/);
  await writeFile(join(nested, '.gitignore'), 'study/\n');
  assert.equal(
    (await privateAppStudyStore(join(nested, 'study'))).paths.study,
    join(nested, 'study'),
  );
  await writeFile(join(root, '.gitignore'), 'nested/\nprivate/*\n!private/journal.ndjson\n');
  await assert.rejects(privateAppStudyStore(join(root, 'private')), /private files ignored/);
});
