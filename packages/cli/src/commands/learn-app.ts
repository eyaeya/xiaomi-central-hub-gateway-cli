// SPDX-License-Identifier: GPL-3.0-or-later
import { execFile } from 'node:child_process';
import { lstat, realpath } from 'node:fs/promises';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import {
  ConfigError,
  HabitLearningStudyStore,
  collectAppStudy,
  planAppStudy,
  readAppStudyProfile,
} from '@eyaeya/xgg-core';
import type { Command } from 'commander';
import { wrap } from '../action-wrap.js';
import { emit } from '../output.js';
import { appClient, epochSeconds, readAppJson } from './cloud-app.js';
import type { CloudOpts } from './cloud-options.js';

const git = promisify(execFile);
export async function privateAppStudyStore(path: string) {
  const absolute = resolve(path);
  let ancestor = absolute;
  const tail: string[] = [];
  for (;;) {
    try {
      await lstat(ancestor);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || ancestor === dirname(ancestor))
        throw error;
      tail.unshift(basename(ancestor));
      ancestor = dirname(ancestor);
    }
  }
  const existing = await realpath(ancestor);
  const location = join(existing, ...tail);
  if (location !== absolute)
    throw new ConfigError('App study paths must use a real, non-symlink location');
  const env: NodeJS.ProcessEnv = { ...process.env, LC_ALL: 'C' };
  for (const name of [
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_COMMON_DIR',
    'GIT_INDEX_FILE',
    'GIT_PREFIX',
  ]) {
    delete env[name];
  }
  const execute = (directory: string, args: string[]) =>
    git('git', ['-C', directory, ...args], { env });
  let root: string | undefined;
  try {
    root = (await execute(existing, ['rev-parse', '--show-toplevel'])).stdout.trim();
  } catch (error) {
    const failure = error as { code?: unknown; stderr?: string };
    if (failure.code !== 128 || !/^fatal: not a git repository\b/m.test(failure.stderr ?? '')) {
      throw new ConfigError('Unable to verify whether the App study directory is Git-exposed');
    }
  }
  if (root) {
    const tracked = await execute(root, ['ls-files', '--', location]);
    if (tracked.stdout.trim())
      throw new ConfigError('App study directory contains Git-tracked data');
    const paths = [
      `${location}${sep}`,
      ...['state.json', 'journal.ndjson', '.writer.lock'].map((name) => join(location, name)),
    ];
    for (const path of paths) {
      try {
        await execute(root, ['check-ignore', '--no-index', '-q', '--', path]);
      } catch {
        throw new ConfigError(
          'App study directory must be outside Git or its private files ignored',
        );
      }
    }
  }
  return new HabitLearningStudyStore({ path: location });
}

interface Options extends CloudOpts {
  studyDir: string;
  homeId: string;
  since: string;
  until: string;
  timeZone: string;
  device?: string[];
  excludeDevice?: string[];
  excludeRoom?: string[];
  planId: string;
  clarifications?: string;
}

export function attachLearnApp(learn: Command) {
  const app = learn
    .command('app')
    .description('Learn from Mi Home App configuration and execution history');
  const study = (cmd: Command) =>
    cmd.requiredOption('--study-dir <path>', 'private App study directory');
  app
    .option('--auth-file <path>', 'Mi Home cloud auth file')
    .option('--timeout <ms>', 'cloud request timeout', '15000')
    .option('--pretty', 'indent JSON output');
  study(app.command('plan'))
    .requiredOption('--home-id <id>', 'Mi Home household')
    .requiredOption('--since <time>', 'start time (ISO or epoch seconds)')
    .requiredOption('--until <time>', 'end time (ISO or epoch seconds)')
    .option('--time-zone <zone>', 'IANA time zone', 'Asia/Shanghai')
    .option('--device <did...>', 'include only these devices')
    .option('--exclude-device <did...>', 'exclude devices')
    .option('--exclude-room <id...>', 'exclude rooms')
    .action(
      wrap('learn.app.plan', async (_opts, cmd: Command) => {
        const opts = cmd.optsWithGlobals<Options>();
        const plan = await planAppStudy(appClient(cmd), await privateAppStudyStore(opts.studyDir), {
          homeId: opts.homeId,
          since: epochSeconds(opts.since, '--since'),
          until: epochSeconds(opts.until, '--until'),
          timeZone: opts.timeZone,
          ...(opts.device && { deviceIds: opts.device }),
          excludedDeviceIds: opts.excludeDevice ?? [],
          excludedRoomIds: opts.excludeRoom ?? [],
        });
        emit({ ok: true, plan }, { pretty: opts.pretty === true });
      }),
    );
  study(app.command('collect'))
    .requiredOption('--plan-id <sha256>', 'user-reviewed plan ID')
    .option('--clarifications <file>', 'private JSON array of user clarifications')
    .action(
      wrap('learn.app.collect', async (_opts, cmd: Command) => {
        const opts = cmd.optsWithGlobals<Options>();
        const notes = opts.clarifications ? await readAppJson(opts.clarifications) : [];
        const result = await collectAppStudy(
          appClient(cmd),
          await privateAppStudyStore(opts.studyDir),
          opts.planId,
          notes,
        );
        emit({ ok: true, ...result }, { pretty: opts.pretty === true });
      }),
    );
  study(app.command('profile')).action(
    wrap('learn.app.profile', async (_opts, cmd: Command) => {
      const opts = cmd.optsWithGlobals<Options>();
      const profile = await readAppStudyProfile(await privateAppStudyStore(opts.studyDir));
      emit({ ok: true, profile }, { pretty: opts.pretty === true });
    }),
  );
}
