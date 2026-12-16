import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StableVersion } from '@eyaeya/xgg-core';
import { detectInstall } from './install.js';
import { runUpdate, synchronizeSkills } from './service.js';
import { type SkillSyncResult, syncInstalledSkills } from './skills.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// Only finite reads. This list is intentionally explicit: new commands do not opt in.
const READ_COMMANDS = new Set([
  'status',
  'device list',
  'device get',
  'device spec',
  'rule list',
  'rule view',
  'rule get',
  'variable list',
  'variable get',
  'variable get-value',
  'backup list',
  'cloud status',
  'cloud home list',
  'cloud device list',
  'cloud device spec',
  'cloud device get',
  'cloud scene list',
  'cloud consumable list',
]);

function automaticChecksEnabled(env: NodeJS.ProcessEnv): boolean {
  return !(
    env.XGG_UPDATE_HANDOFF === '1' ||
    env.XGG_AUTO_UPDATE === '0' ||
    (env.CI && env.CI !== '0' && env.CI !== 'false')
  );
}

export function isAutomaticUpdateEligible(argv: string[], env: NodeJS.ProcessEnv): boolean {
  if (!automaticChecksEnabled(env)) return false;
  if (argv.some((arg) => /^(?:--help|--version|-h|-V|--follow|--watch)(?:=|$)/.test(arg)))
    return false;
  // Options and positional IDs follow the command; only compare the leading command tokens.
  return [1, 2, 3].some((length) => READ_COMMANDS.has(argv.slice(0, length).join(' ')));
}

/** A newly handed-off CLI must repair Skills even though it must not check for updates again. */
export function isAutomaticSkillSyncEligible(argv: string[], env: NodeJS.ProcessEnv): boolean {
  return isAutomaticUpdateEligible(argv, { ...env, XGG_UPDATE_HANDOFF: undefined });
}

export function notifySkillSync(result: SkillSyncResult, notify: (message: string) => void): void {
  const report = (message: string) => {
    try {
      notify(message);
    } catch {
      // A closed diagnostics stream must not undo the update decision or replay a query.
    }
  };
  for (const skillPath of result.updatedPaths) {
    report(
      `[xgg update] Agent Skill updated at ${JSON.stringify(skillPath)}. Reread SKILL.md and relevant references before subsequent work.`,
    );
  }
  for (const backup of result.backups) {
    if (backup.customized) {
      report(
        `[xgg update] Skill customization was preserved at ${JSON.stringify(backup.backupPath)}; it was not merged into the new active Skill.`,
      );
    }
  }
  if (result.status === 'partial') {
    for (const issue of result.issues) {
      report(
        `[xgg update] Agent Skill issue at ${JSON.stringify(issue.path)}: ${JSON.stringify(issue.reason)}`,
      );
    }
    report(
      '[xgg update] Agent Skill synchronization is incomplete. Continuing the query; inspect the issues above before retrying.',
    );
  }
}

export interface AutomaticDependencies {
  fs: Pick<typeof fs, 'mkdir' | 'readFile' | 'writeFile' | 'rename' | 'readdir' | 'unlink'>;
  now: () => number;
  stateRoot: string;
  packageRoot: string;
  detect: typeof detectInstall;
  run: typeof runUpdate;
  syncSkills: typeof syncInstalledSkills;
  notify: (message: string) => void;
}

interface State {
  attemptedAt: number;
  succeededAt?: number | undefined;
  lastResult?:
    | {
        status: 'current' | 'updated';
        versionBefore: string;
        registryVersion: string;
      }
    | undefined;
}

type Clock = Pick<AutomaticDependencies, 'now' | 'packageRoot' | 'stateRoot'> & {
  fs: Pick<AutomaticDependencies['fs'], 'readFile'>;
};

function localClock() {
  return {
    fs,
    now: Date.now,
    stateRoot: path.join(homedir(), '.xgg', 'updates'),
    packageRoot: fileURLToPath(new URL('../../', import.meta.url)),
  };
}

function stateLocation(deps: Clock) {
  const key = createHash('sha256')
    .update(path.resolve(deps.packageRoot))
    .digest('hex')
    .slice(0, 24);
  return { key, file: path.join(deps.stateRoot, `${key}.json`) };
}

function timestamp(value: unknown) {
  return typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= 8_640_000_000_000_000 - DAY
    ? value
    : undefined;
}

async function readState(file: string, deps: Clock): Promise<State | undefined> {
  try {
    const state = JSON.parse(await deps.fs.readFile(file, 'utf8')) as State;
    const attemptedAt = timestamp(state.attemptedAt);
    const succeededAt = timestamp(state.succeededAt);
    if (!attemptedAt && !succeededAt) return;
    const result = state.lastResult;
    // Never echo arbitrary local JSON into an Agent response. Old files only contain times.
    const lastResult =
      succeededAt &&
      result &&
      (result.status === 'current' || result.status === 'updated') &&
      StableVersion.safeParse(result.versionBefore).success &&
      StableVersion.safeParse(result.registryVersion).success
        ? {
            status: result.status,
            versionBefore: result.versionBefore,
            registryVersion: result.registryVersion,
          }
        : undefined;
    return { attemptedAt: attemptedAt ?? 0, succeededAt, lastResult };
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return { attemptedAt: 0 };
    return;
  }
}

// Share the time test between the read-only diagnostic and the foreground hook.
// Later launches still need an eligible command and the exclusive per-hour claim.
function throttle(state: State, now: number) {
  const { attemptedAt, succeededAt } = state;
  const successEnd = succeededAt && now >= succeededAt ? succeededAt + DAY : 0;
  const attemptEnd = attemptedAt && now >= attemptedAt ? attemptedAt + HOUR : 0;
  const until = Math.max(successEnd, attemptEnd);
  if (now >= until) return;
  return { status: successEnd >= attemptEnd ? 'cooldown' : 'backoff', until };
}

export async function automaticCheckInfo(
  supported: boolean,
  env: NodeJS.ProcessEnv = process.env,
  deps: Clock = localClock(),
) {
  if (!supported) return { status: 'unsupported' };
  if (!automaticChecksEnabled(env)) return { status: 'disabled' };
  const state = await readState(stateLocation(deps).file, deps);
  if (!state) return { status: 'unknown' };
  const wait = throttle(state, deps.now());
  return {
    status: wait?.status ?? 'eligible',
    nextEligibleAt: wait ? new Date(wait.until).toISOString() : null,
    lastAttemptAt: state.attemptedAt ? new Date(state.attemptedAt).toISOString() : null,
    lastSuccessfulCheckAt: state.succeededAt ? new Date(state.succeededAt).toISOString() : null,
    lastResult: state.lastResult ?? null,
  };
}

/** Called by Commander preAction after validation, before a finite query runs. */
export async function maybeAutomaticUpdate(
  currentVersion: string,
  argv = process.argv.slice(2),
  env = process.env,
  overrides: Partial<AutomaticDependencies> = {},
): Promise<boolean> {
  if (!isAutomaticSkillSyncEligible(argv, env)) return false;
  const deps: AutomaticDependencies = {
    ...localClock(),
    detect: detectInstall,
    run: runUpdate,
    syncSkills: syncInstalledSkills,
    notify: (message) => process.stderr.write(`${message}\n`),
    ...overrides,
  };
  try {
    const installation = await deps.detect();
    if (!installation.supported) return false;
    // This local pass repairs old copies even while offline or inside the registry
    // cooldown, and bootstraps a handoff from an unmodified 3.2.0 updater.
    const skills = await synchronizeSkills(installation.packageRoot, deps.syncSkills);
    notifySkillSync(skills, deps.notify);
    if (!isAutomaticUpdateEligible(argv, env)) return false;
    const { key, file: stateFile } = stateLocation(deps);
    const now = deps.now();
    const oldState = await readState(stateFile, deps);
    if (oldState && throttle(oldState, now)) return false;
    await deps.fs.mkdir(deps.stateRoot, { recursive: true, mode: 0o700 });
    // Exclusive per-hour reservation requires no stale PID lock stealing. A crashed
    // attempt naturally expires after the failure backoff. Keep reservations until aged out.
    const reservation = `${key}-${Math.floor(now / HOUR)}.claim`;
    await deps.fs.writeFile(path.join(deps.stateRoot, reservation), '', {
      flag: 'wx',
      mode: 0o600,
    });
    const state = await readState(stateFile, deps);
    if (state && throttle(state, now)) return false;
    const save = async (value: State) => {
      const temp = `${stateFile}.${process.pid}.tmp`;
      await deps.fs.writeFile(temp, `${JSON.stringify(value)}\n`, { mode: 0o600 });
      await deps.fs.rename(temp, stateFile);
    };
    await save({ ...state, attemptedAt: now });
    // Cleanup is bounded to this installation's expired reservations only.
    const entries = await deps.fs.readdir(deps.stateRoot);
    for (const entry of entries) {
      if (entry.startsWith(`${key}-`) && entry.endsWith('.claim')) {
        const bucket = Number(entry.slice(key.length + 1, -6));
        if (Number.isInteger(bucket) && bucket * HOUR < now - 2 * DAY) {
          await deps.fs.unlink(path.join(deps.stateRoot, entry)).catch(() => {});
        }
      }
    }
    try {
      const result = await deps.run(currentVersion, {
        registry: env.XGG_UPDATE_REGISTRY,
        skipCurrentSkillSync: true,
      });
      if (result.status !== 'current' && result.status !== 'updated')
        throw new Error('Automatic update did not complete.');
      if ('skills' in result && result.skills) notifySkillSync(result.skills, deps.notify);
      // An installed update remains installed even if saving its throttle fails.
      await save({
        attemptedAt: now,
        succeededAt: deps.now(),
        lastResult: {
          status: result.status,
          versionBefore: currentVersion,
          registryVersion: result.latestVersion,
        },
      }).catch(() => {});
      return result.status === 'updated';
    } catch {
      deps.notify(
        '[xgg update] Update deferred; continuing with the installed version. Run xgg update --check for details.',
      );
    }
  } catch {
    // State permissions, a competing foreground process or npm detection failure
    // must never turn an pending device read into a command failure.
  }
  return false;
}
