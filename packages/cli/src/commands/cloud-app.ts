// SPDX-License-Identifier: GPL-3.0-or-later
import { open } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  AppAutomationClient,
  ConfigError,
  HabitLearningStudyStore,
  appCatalogue,
  appHomeCatalogue,
  appPlanPreview,
  applyAppScene,
  createCloudTransport,
  describeAppCards,
  factualHash,
  prepareAppScene,
  readCloudCredentials,
  renameCloudDevice,
  setAppAutomationEnabled,
  writeCloudSnapshot,
} from '@eyaeya/xgg-core';
import type { Command } from 'commander';
import { wrap } from '../action-wrap.js';
import {
  APP_EXECUTION_GUIDANCE,
  addNextHintFlag,
  buildNextSteps,
  nextHintOptedOut,
  printNextStepHintLine,
  withNextSteps,
} from '../agent-hints.js';
import { emit } from '../output.js';
import { assertAgentModeOrSnapshotsDir } from './_mutation-guard.js';
import { type CloudOpts, positiveInteger, runtimeOptions } from './cloud-options.js';

interface AppOptions extends CloudOpts {
  homeId: string;
  name: string;
  did?: string;
  all?: boolean;
  since: string;
  until?: string;
  maxPages?: string;
  sceneId?: string;
  device?: string[];
  body: string;
  dryRun?: boolean;
  apply?: boolean;
  confirmPlanId?: string;
  allowUnboundedLoop?: boolean;
  nextHint?: boolean;
}

export function epochSeconds(raw: string, label: string): number {
  const number = /^\d+$/.test(raw) ? Number(raw) : Math.floor(Date.parse(raw) / 1000);
  if (!Number.isSafeInteger(number) || number < 0 || number > 8_640_000_000_000) {
    throw new ConfigError(`${label} must be an ISO timestamp or epoch seconds`);
  }
  return number;
}

export async function readAppJson(path: string) {
  const handle = await open(path, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > 256 * 1024)
      throw new ConfigError('--body must be a regular JSON file up to 256 KiB');
    const data = Buffer.alloc(256 * 1024 + 1);
    let bytesRead = 0;
    while (bytesRead < data.length) {
      const read = await handle.read(data, bytesRead, data.length - bytesRead, bytesRead);
      if (!read.bytesRead) break;
      bytesRead += read.bytesRead;
    }
    if (bytesRead > 256 * 1024) throw new ConfigError('--body is too large');
    return JSON.parse(data.subarray(0, bytesRead).toString('utf8')) as unknown;
  } catch (error) {
    if (error instanceof ConfigError) throw error;
    throw new ConfigError('--body must contain valid JSON');
  } finally {
    await handle.close();
  }
}

export function appClient(command: Command) {
  return new AppAutomationClient(
    createCloudTransport(runtimeOptions(command.optsWithGlobals<CloudOpts>())),
  );
}

function home(cmd: Command) {
  return cmd.requiredOption('--home-id <id>', 'explicit Mi Home household');
}
function mutation(cmd: Command) {
  return cmd
    .option('--snapshots-dir <path>', 'private cloud snapshots')
    .option('--no-snapshot', 'skip snapshot outside Agent mode');
}

function prewrite(opts: AppOptions) {
  const guard = assertAgentModeOrSnapshotsDir(opts);
  return async (input: Parameters<typeof writeCloudSnapshot>[0]) =>
    guard.snapshotEnabled
      ? writeCloudSnapshot({
          ...input,
          ...(guard.snapshotsDir && { snapshotsDir: guard.snapshotsDir }),
        })
      : null;
}

function appWriteLease<T>(homeId: string, write: () => Promise<T>) {
  const path = join(homedir(), '.xgg', 'cloud-operation-locks', factualHash(homeId));
  return new HabitLearningStudyStore({ path, lockTimeoutMs: 35000 }).withLock(write);
}

function output(value: object, opts: AppOptions) {
  emit({ ok: true, source: 'app', ...value }, { pretty: opts.pretty === true });
}

function attachCreate(group: Command, kind: 'manual' | 'automation') {
  const create = mutation(home(group.command('create')));
  if (kind === 'automation')
    create.option('--allow-unbounded-loop', 'explicitly allow a loop with count -1');
  create
    .requiredOption('--body <json-file>', 'JSON definition using App card IDs')
    .option('--dry-run', 'prepare without writing (the default)')
    .option('--apply', 'create a disabled rule after reviewing the preview')
    .option('--confirm-plan-id <sha256>', 'plan ID from the reviewed preview')
    .addHelpText(
      'after',
      '\nDevice triggers and conditions accept durationSeconds on sustained cards. ' +
        'Use automationId and setEnabled to enable or disable an App automation. ' +
        'Use category for light and curtain quick controls and review the inferred affected devices. ' +
        'App automations also accept notify actions, voice and weather triggers, and active window presets.',
    )
    .action(
      wrap(`app.${kind}.create`, async (_flags, cmd: Command) => {
        const opts = cmd.optsWithGlobals<AppOptions>();
        if ((opts.apply && opts.dryRun) || Boolean(opts.apply) !== Boolean(opts.confirmPlanId)) {
          throw new ConfigError('Use --dry-run or --apply with --confirm-plan-id');
        }
        const save = opts.apply ? prewrite(opts) : undefined;
        const raw = await readAppJson(opts.body);
        const client = appClient(cmd);
        await client.home(opts.homeId);
        const credentials = await readCloudCredentials(runtimeOptions(opts));
        const prepare = () =>
          prepareAppScene(client, opts.homeId, kind, raw, credentials.userId ?? '', {
            allowUnboundedLoop: opts.allowUnboundedLoop === true,
          });
        const result = save
          ? await appWriteLease(opts.homeId, async () =>
              applyAppScene(client, await prepare(), opts.confirmPlanId ?? '', save),
            )
          : appPlanPreview(await prepare());
        output(result, opts);
      }),
    );
}

export function attachCloudApp(cloud: Command, scene: Command, device: Command) {
  const automation = cloud
    .command('automation')
    .description('Read and author automations in the Mi Home app');
  home(automation.command('list')).action(
    wrap('app.automation.list', async (_flags, cmd: Command) => {
      const opts = cmd.optsWithGlobals<AppOptions>();
      output(
        {
          automations: (await appClient(cmd).list(opts.homeId)).filter(
            (item) => item.kind === 'automation',
          ),
        },
        opts,
      );
    }),
  );
  for (const [group, kind] of [
    [scene, 'manual'],
    [automation, 'automation'],
  ] as const) {
    home(group.command('view <scene-id>'))
      .description(
        'Read the App definition, decoded cards, references and available execution metadata',
      )
      .action(
        wrap(`app.${kind}.view`, async (id: string, _flags, cmd: Command) => {
          const opts = cmd.optsWithGlobals<AppOptions>();
          output({ scene: await appClient(cmd).view(opts.homeId, id, kind) }, opts);
        }),
      );
    attachCreate(group, kind);
  }
  home(automation.command('logs'))
    .requiredOption('--since <time>', 'start time (ISO timestamp or epoch seconds)')
    .option('--until <time>', 'end time (defaults to now)')
    .option('--scene-id <id>', 'filter one App automation')
    .option('--device <did...>', 'limit the device scope')
    .option('--max-pages <n>', 'page limit per device batch', '10')
    .action(
      wrap('app.automation.logs', async (_flags, cmd: Command) => {
        const opts = cmd.optsWithGlobals<AppOptions>();
        const api = appClient(cmd);
        const filter = opts.sceneId
          ? await api.view(opts.homeId, opts.sceneId, 'automation')
          : undefined;
        output(
          await api.history({
            homeId: opts.homeId,
            since: epochSeconds(opts.since, '--since'),
            until: opts.until ? epochSeconds(opts.until, '--until') : Math.floor(Date.now() / 1000),
            maxPages: positiveInteger(opts.maxPages ?? '10', '--max-pages'),
            ...(opts.device && { deviceIds: opts.device }),
            ...(filter && { sceneId: filter.id, sceneName: filter.name }),
          }),
          opts,
        );
      }),
    );
  home(automation.command('cards'))
    .description('List one device’s cards or browse the full household catalogue')
    .option('--did <id>', 'device in the selected home')
    .option('--all', 'browse all devices in the selected home')
    .action(
      wrap('app.automation.cards', async (_flags, cmd: Command) => {
        const opts = cmd.optsWithGlobals<AppOptions>();
        if (Boolean(opts.did) === Boolean(opts.all))
          throw new ConfigError('Choose exactly one of --did or --all');
        const client = appClient(cmd);
        output(
          opts.did
            ? describeAppCards(await appCatalogue(client, opts.homeId, opts.did))
            : await appHomeCatalogue(client, opts.homeId),
          opts,
        );
      }),
    );
  for (const verb of ['enable', 'disable'] as const) {
    const tag = `app.automation.${verb}`;
    addNextHintFlag(mutation(home(automation.command(`${verb} <scene-id>`))))
      .description(
        `${verb === 'enable' ? 'Enable' : 'Disable'} an App automation and read back its state and execution placement`,
      )
      .addHelpText('after', `\n${APP_EXECUTION_GUIDANCE.join('\n')}.\n`)
      .action(
        wrap(tag, async (id: string, _flags, cmd: Command) => {
          const opts = cmd.optsWithGlobals<AppOptions>();
          const save = prewrite(opts);
          const result = await appWriteLease(opts.homeId, () =>
            setAppAutomationEnabled(appClient(cmd), opts.homeId, id, verb === 'enable', save),
          );
          const hints = nextHintOptedOut(opts) ? [] : buildNextSteps(tag, result, opts);
          output(withNextSteps(result, hints), opts);
          printNextStepHintLine(hints, opts, { contextLabel: 'App automation' });
        }),
      );
  }
  mutation(home(device.command('rename')))
    .requiredOption('--did <id>', 'exact device in the selected household')
    .requiredOption('--name <name>', 'new Mi Home name')
    .action(
      wrap('cloud.device.rename', async (_flags, cmd: Command) => {
        const opts = cmd.optsWithGlobals<AppOptions>();
        const save = prewrite(opts);
        output(
          await appWriteLease(opts.homeId, () =>
            renameCloudDevice(appClient(cmd), opts.homeId, opts.did ?? '', opts.name, save),
          ),
          opts,
        );
      }),
    );
}
