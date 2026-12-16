import { open } from 'node:fs/promises';

import {
  AppAutomationClient,
  ConfigError,
  type SaveAudit,
  cameraEvents,
  confirmPlan,
  dumpBeforeWrite,
  householdSnapshot,
  liveFrame,
  localFrame,
  manualSettings,
  migrateDevice,
  music,
  partialScene,
  prepareControl,
  querySeries,
  readCloudCredentials,
  roomMove,
  runControls,
  sceneOperation,
  semanticDevice,
} from '@eyaeya/xgg-core';
import type { Command } from 'commander';
import { wrap } from '../action-wrap.js';
import { emit } from '../output.js';
import { assertAgentModeOrSnapshotsDir } from './_mutation-guard.js';
import { scopedGateway } from './automation.js';
import {
  type AppOptions,
  appClient,
  appPlanFlags,
  appWriteLease,
  assertAppPlanFlags,
  epochSeconds,
  mutation,
  prewrite,
  readAppJson,
} from './cloud-app.js';
import { positiveInteger, runtimeOptions, sourcePolicy } from './cloud-options.js';

type Flags = AppOptions & {
  gatewayDid?: string;
  baseUrl?: string;
  sessionFile?: string;
  toDid: string;
  only?: string[];
  did: string;
  roomId?: string;
  role: string;
  key: string;
  type: string;
  event?: string;
  out: string;
  stream: string;
  device?: string[];
};
export type Operation = {
  api: AppAutomationClient;
  o: Flags;
  id: string;
  save?: SaveAudit;
  actor: string;
};
export function operation(
  cmd: Command,
  write: boolean,
  action: (req: Operation) => Promise<object>,
) {
  cmd.requiredOption('--home-id <id>', 'Mi Home household');
  if (write) appPlanFlags(mutation(cmd), 'apply reviewed plan');
  cmd.action(
    wrap(`cloud.${cmd.name()}`, async (...args: unknown[]) => {
      const c = args.at(-1) as Command;
      const o = c.optsWithGlobals<Flags>();
      if (
        o.roomId?.trim() === '' ||
        o.properties?.split(',').some((v) => !v.trim()) ||
        o.device?.some((v) => !v.trim())
      )
        throw new ConfigError('Empty device, property or room selector');
      if (write) assertAppPlanFlags(o);
      const save = write && o.apply ? prewrite(o) : undefined;
      const execute = async () => {
        const base = appClient(c);
        await base.home(o.homeId);
        const creds = await readCloudCredentials(runtimeOptions(o));
        const api = new AppAutomationClient(base.transport, { mutationKey: creds.ssecurity });
        return action({
          api,
          o,
          id: String(args[0]),
          actor: creds.userId ?? '',
          ...(save && { save }),
        });
      };
      const result = save ? await appWriteLease(o.homeId, execute) : await execute();
      emit({ ok: true, ...result }, { pretty: !!o.pretty });
    }),
  );
}
function target(c: Command) {
  return c.requiredOption('--did <did>', 'exact device ID');
}
function interval(c: Command) {
  return c
    .requiredOption('--since <time>', 'ISO or epoch seconds')
    .option('--until <time>', 'inclusive ISO or epoch seconds')
    .option('--max-pages <n>', 'bounded pages, default 5');
}
function window(o: Flags) {
  return [
    epochSeconds(o.since, '--since'),
    o.until ? epochSeconds(o.until, '--until') : Math.floor(Date.now() / 1000),
    positiveInteger(o.maxPages ?? '5', '--max-pages'),
  ] as const;
}
async function persist(out: string, image: Buffer) {
  const f = await open(out, 'wx', 0o600);
  try {
    await f.writeFile(image);
  } finally {
    await f.close();
  }
  return { path: out, bytes: image.length };
}
export function attachHousehold(cloud: Command, device: Command, speaker: Command) {
  operation(
    target(device.command('move')).requiredOption('--room-id <id>', 'room ID or default'),
    true,
    async ({ api, o, save }) =>
      roomMove(
        api,
        o.homeId,
        o.did,
        o.roomId === 'default' ? '' : (o.roomId ?? ''),
        save ? { id: o.confirmPlanId ?? '', save } : undefined,
      ),
  );
  operation(target(device.command('capabilities')), false, async ({ api, o }) =>
    semanticDevice(api, o.homeId, o.did),
  );
  operation(
    target(device.command('control'))
      .requiredOption('--role <role>', 'role or SIID.PIID')
      .requiredOption('--value <json>', 'native value'),
    true,
    async ({ api, o, save }) => {
      let value: unknown;
      try {
        value = JSON.parse(o.value ?? '');
      } catch {
        throw new ConfigError('Expected JSON value');
      }
      const plan = await prepareControl(api, o.homeId, o.did, o.role, value);
      if (!save) return { ...plan, status: 'preview' };
      confirmPlan(plan.planId, o.confirmPlanId ?? '');
      return runControls(api, [plan], save);
    },
  );
  operation(
    device
      .command('snapshot')
      .option('--device <did...>', 'limit device IDs')
      .option('--properties <csv>', 'roles, service.property or SIID.PIID')
      .option('--source <source>', 'device, auto or cache', 'device')
      .option('--room-id <id>', 'room'),
    false,
    async ({ api, o }) =>
      householdSnapshot(api, o.homeId, {
        source: sourcePolicy(o),
        ...(o.device && { dids: o.device }),
        ...(o.properties && { properties: o.properties.split(',').map((v) => v.trim()) }),
        ...(o.roomId && { roomId: o.roomId === 'default' ? '' : o.roomId }),
      }),
  );
  operation(
    interval(target(device.command('history')))
      .requiredOption('--type <type>', 'event or prop')
      .requiredOption('--key <key>', 'MIoT pair or vendor key'),
    false,
    async ({ api, o }) =>
      querySeries(api, o.homeId, [{ did: o.did, key: o.key, type: o.type }], ...window(o)),
  );
  operation(
    interval(cloud.command('analyze')).requiredOption(
      '--body <json-file>',
      'array of calibrated device series',
    ),
    false,
    async ({ api, o }) =>
      querySeries(api, o.homeId, await readAppJson(o.body), ...window(o), false),
  );
  operation(
    target(device.command('migrate'))
      .requiredOption('--to-did <did>', 'replacement device')
      .option('--only <id...>', 'limit direct rule IDs')
      .option('--gateway-did <did>', 'include verified gateway')
      .option('--base-url <url>', 'management URL')
      .option('--session-file <path>', 'gateway session'),
    true,
    async ({ api, o, save }) => {
      if (!o.gatewayDid && (o.baseUrl || o.sessionFile))
        throw new ConfigError('Specify --gateway-did');
      const gateway = o.gatewayDid
        ? await scopedGateway(api, { ...o, gatewayDid: o.gatewayDid })
        : undefined;
      return migrateDevice(
        api,
        o.homeId,
        o.did,
        o.toDid,
        o.only,
        gateway
          ? {
              ...gateway,
              backup: async () => {
                const guard = assertAgentModeOrSnapshotsDir(o);
                return guard.snapshotEnabled
                  ? dumpBeforeWrite({
                      ...gateway.deps,
                      ...(guard.snapshotsDir && { snapshotsDir: guard.snapshotsDir }),
                    })
                  : null;
              },
            }
          : undefined,
        save ? { id: o.confirmPlanId ?? '', save } : undefined,
      );
    },
  );
  const cam = cloud.command('camera');
  operation(interval(target(cam.command('events'))), false, async ({ api, o }) =>
    cameraEvents(api, runtimeOptions(o), o.homeId, o.did, ...window(o)),
  );
  operation(
    interval(target(cam.command('image')))
      .requiredOption('--event <id>', 'event fingerprint')
      .requiredOption('--out <path>', 'new private JPEG'),
    false,
    async ({ api, o }) => {
      const { image, ...metadata } = await cameraEvents(
        api,
        runtimeOptions(o),
        o.homeId,
        o.did,
        ...window(o),
        o.event,
      );
      if (!image) throw new ConfigError('Event has no image');
      return { ...metadata, ...(await persist(o.out, image)) };
    },
  );
  cam
    .command('frame')
    .description(
      'Read one video keyframe with Mi Home authorization and local FFmpeg, or use an existing local stream alias',
    )
    .option('--home-id <id>', 'target Mi Home household')
    .option('--did <did>', 'online camera in this household')
    .option('--stream <name>', 'configured local go2rtc alias')
    .requiredOption('--out <path>', 'new private JPEG')
    .action(
      wrap('camera.frame', async (_flags, c: Command) => {
        const o = c.optsWithGlobals<Flags>();
        if (
          o.stream !== undefined
            ? !o.stream || o.homeId !== undefined || o.did !== undefined
            : !o.homeId || !o.did
        )
          throw new ConfigError('Select --home-id with --did or a local --stream alias');
        const { image, ...metadata } = o.stream
          ? await localFrame(o.stream, runtimeOptions(o))
          : await liveFrame(appClient(c), o.homeId, o.did, runtimeOptions(o).timeoutMs);
        emit({ ok: true, ...metadata, ...(await persist(o.out, image)) }, { pretty: !!o.pretty });
      }),
    );
  const player = speaker.command('music');
  for (const action of [
    'status',
    'queue',
    'play',
    'pause',
    'stop',
    'next',
    'previous',
    'volume',
    'index',
    'seek',
    'url',
  ]) {
    const cmd = target(player.command(action)).requiredOption('--home-id <id>', 'household');
    if (action === 'url')
      cmd.description('Play public HTTPS audio immediately; this may discard the current queue');
    const write = !['status', 'queue'].includes(action);
    if (write) mutation(cmd);
    if (['volume', 'index', 'seek', 'url'].includes(action))
      cmd.requiredOption('--value <value>', 'percent, zero-based index, milliseconds or HTTPS URL');
    cmd.action(
      wrap(`music.${action}`, async (_flags, c: Command) => {
        const o = c.optsWithGlobals<Flags>();
        const save = write ? prewrite(o) : undefined;
        const result = await music(
          appClient(c),
          runtimeOptions(o),
          o.homeId,
          o.did,
          action,
          o.value,
          save,
        );
        emit({ ok: true, ...result }, { pretty: !!o.pretty });
      }),
    );
  }
}

export function attachScenes(scene: Command, automation: Command) {
  operation(scene.command('settings <scene-id>'), false, ({ api, o, id }) =>
    manualSettings(api, o.homeId, id),
  );
  operation(target(scene.command('run-device <scene-id>')), true, ({ api, o, id, save }) =>
    partialScene(api, o.homeId, id, o.did, save ? { id: o.confirmPlanId ?? '', save } : undefined),
  );
  for (const [group, kind] of [
    [scene, 'manual'],
    [automation, 'automation'],
  ] as const) {
    for (const verb of (kind === 'manual'
      ? ['rename', 'edit', 'delete', 'copy']
      : ['patch', 'copy']) as ('rename' | 'edit' | 'delete' | 'copy' | 'patch')[]) {
      const cmd = group.command(`${verb} <scene-id>`);
      if (verb === 'edit' || verb === 'patch')
        cmd.requiredOption('--body <file>', 'partial definition or actionEdits');
      if (verb === 'copy' || verb === 'rename') cmd.requiredOption('--name <name>', 'new name');
      if (kind === 'automation') cmd.option('--allow-unbounded-loop', 'allow unbounded loop');
      operation(cmd, true, async ({ api, o, id, actor, save }) =>
        sceneOperation(
          api,
          o.homeId,
          kind,
          id,
          actor,
          verb === 'edit' || verb === 'rename' ? 'patch' : verb,
          o.body ? await readAppJson(o.body) : { name: o.name },
          save ? { id: o.confirmPlanId ?? '', save } : undefined,
          o.allowUnboundedLoop,
        ),
      );
    }
  }
}
