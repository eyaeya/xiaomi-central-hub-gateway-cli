// SPDX-License-Identifier: GPL-3.0-or-later
import {
  type AppAutomationClient,
  type AppSceneView,
  ConfigError,
  DeviceSpecSchema,
  XggError,
  appCatalogue,
  appHistoryAttributor,
  asObject,
  createStore,
  describeAppCards,
  discoverAppGateways,
  discoverLanGateways,
  factualHash,
  fetchRuleLogs,
  getRule,
  listDevices,
  listRules,
  readCloudGatewayUrl,
  status,
} from '@eyaeya/xgg-core';
import { Command, Option } from 'commander';
import { wrap } from '../action-wrap.js';
import { emit } from '../output.js';
import { appClient, epochSeconds } from './cloud-app.js';
import { type CloudOpts, positiveInteger } from './cloud-options.js';

interface Options extends CloudOpts {
  homeId: string;
  gatewayDid?: string;
  baseUrl?: string;
  sessionFile?: string;
  target?: 'app' | 'gateway';
  ruleId?: string;
  name?: string;
  device?: string;
  since?: string;
  until?: string;
  direction?: 'app-to-gateway' | 'gateway-to-app';
  signal?: string;
  lanCidr?: string;
  port?: string[];
}

function home(cmd: Command) {
  return cmd.requiredOption('--home-id <id>', 'explicit Mi Home household');
}
const codeOf = (error: unknown) => (error instanceof XggError ? error.code : 'unavailable');
export function attachGatewayDiscover(gateway: Command) {
  gateway
    .command('discover')
    .option('--home-id <id>', 'Mi Home household for cloud-assisted discovery')
    .description('Find possible Geek Edition gateways without starting sessions')
    .option('--gateway-did <did>', 'check one device in this home')
    .option('--lan-cidr <net>', 'explicit directly connected private IPv4 /24–/30')
    .option('--port <port...>', 'management ports to verify inside the selected LAN')
    .action(
      wrap('cloud.gateway.discover', async (_flags, cmd: Command) => {
        const opts = cmd.optsWithGlobals<Omit<Options, 'homeId'> & { homeId?: string }>();
        if (opts.port && !opts.lanCidr) throw new ConfigError('--port requires --lan-cidr');
        if (opts.gatewayDid && !opts.homeId)
          throw new ConfigError('--gateway-did requires --home-id');
        const ports = opts.port?.map((raw) => positiveInteger(raw, '--port'));
        const portOptions = ports ? { ports } : {};
        let result:
          | Awaited<ReturnType<typeof discoverAppGateways>>
          | Awaited<ReturnType<typeof discoverLanGateways>>;
        if (opts.homeId) {
          result = await discoverAppGateways(appClient(cmd), {
            homeId: opts.homeId,
            ...(opts.gatewayDid && { gatewayDid: opts.gatewayDid }),
            ...(opts.lanCidr && { lanCidr: opts.lanCidr }),
            ...portOptions,
          });
        } else if (opts.lanCidr) {
          result = await discoverLanGateways({ cidr: opts.lanCidr, ...portOptions });
        } else {
          throw new ConfigError(
            'Provide --home-id for Mi Home discovery or --lan-cidr for local discovery',
          );
        }
        emit({ ok: true, ...result }, { pretty: opts.pretty === true });
      }),
    );
}

export async function scopedGateway(
  api: AppAutomationClient,
  opts: Pick<Options, 'homeId' | 'gatewayDid' | 'baseUrl' | 'sessionFile' | 'timeout'>,
) {
  const selected = opts.gatewayDid
    ? {
        did: opts.gatewayDid,
        baseUrl:
          opts.baseUrl ??
          process.env.XGG_BASE_URL ??
          (await readCloudGatewayUrl(api.transport, opts.gatewayDid)),
      }
    : await discoverAppGateways(api, { homeId: opts.homeId }).then((result) => {
        if (result.state !== 'verified')
          throw new ConfigError('Select an accessible gateway in this home');
        return result.candidates.find((entry) => entry.verified);
      });
  if (!selected?.did || !selected.baseUrl)
    throw new ConfigError('Gateway identity has not been matched to this home');
  const device = await api.devices.resolveDevice({ homeId: opts.homeId, did: selected.did });
  const sessionFile = opts.sessionFile ?? process.env.XGG_SESSION_FILE;
  const deps = {
    baseUrl: selected.baseUrl,
    store: createStore(sessionFile ? { sessionFile } : {}),
    timeoutMs: positiveInteger(opts.timeout ?? '10000', '--timeout'),
  };
  if (!(await status(deps)).live)
    throw new ConfigError('Gateway session is unavailable for the selected target');
  const inventory = await listDevices(deps);
  if (!Object.hasOwn(inventory, selected.did) || inventory[selected.did]?.model !== device.model) {
    throw new ConfigError(
      'Live gateway inventory does not prove the selected home and gateway identity',
    );
  }
  return { id: selected.did, deps, inventory };
}

function withGateway(cmd: Command) {
  return cmd
    .option('--gateway-did <did>', 'gateway DID in the selected Mi Home household')
    .option('--base-url <url>', 'management URL override with explicit gateway DID')
    .option('--session-file <path>', 'existing gateway session file');
}

type DeviceMatch = {
  role: 'trigger' | 'condition' | 'query' | 'action';
  via: 'direct' | 'scene' | 'group' | 'scene-and-group';
  groupDid?: string;
};

function appDeviceMatches(
  usage: AppSceneView['deviceUsage'],
  device: string,
  groupDids: ReadonlySet<string>,
): DeviceMatch[] {
  const roles = ['trigger', 'condition', 'action', 'sceneAction'] as const;
  return roles.flatMap((key) =>
    usage[key].flatMap((did): DeviceMatch[] => {
      const role = key === 'sceneAction' ? 'action' : key;
      const viaScene = key === 'sceneAction';
      if (did === device) return [{ role, via: viaScene ? 'scene' : 'direct' }];
      if (groupDids.has(did))
        return [{ role, via: viaScene ? 'scene-and-group' : 'group', groupDid: did }];
      return [];
    }),
  );
}

function gatewayDeviceUsage(nodes: readonly unknown[]) {
  const usage = { trigger: new Set<string>(), query: new Set<string>(), action: new Set<string>() };
  for (const raw of nodes) {
    const node = asObject(raw);
    const did = asObject(node?.props)?.did;
    if (typeof did !== 'string') continue;
    switch (node?.type) {
      case 'deviceOutput':
        usage.action.add(did);
        break;
      case 'deviceGet':
      case 'deviceGetSetVar':
        usage.query.add(did);
        break;
      case 'deviceInput':
      case 'deviceInputSetVar':
        usage.trigger.add(did);
        break;
    }
  }
  return { trigger: [...usage.trigger], query: [...usage.query], action: [...usage.action] };
}

async function diagnosis(api: AppAutomationClient, opts: Options) {
  if (!opts.ruleId && !opts.name && !opts.device)
    throw new ConfigError('Provide --rule-id, --name or --device');
  if (opts.until && !opts.since) throw new ConfigError('--until requires --since');
  if (opts.baseUrl && !opts.gatewayDid) throw new ConfigError('--base-url requires --gateway-did');
  const since = opts.since ? epochSeconds(opts.since, '--since') : undefined;
  const until = opts.until ? epochSeconds(opts.until, '--until') : Math.floor(Date.now() / 1000);
  if (since !== undefined && until < since) throw new ConfigError('The time window is reversed');
  const select = (row: { id: string; name: string }) =>
    (!opts.ruleId || row.id === opts.ruleId) &&
    (!opts.name || row.name.toLocaleLowerCase().includes(opts.name.toLocaleLowerCase()));
  const [app, hub] = await Promise.all([
    (async () => {
      try {
        const device = opts.device;
        const [scenes, inventory] = await Promise.all([
          api.views(opts.homeId),
          device ? api.devices.listDevices(opts.homeId).catch(() => null) : null,
        ]);
        const groups = inventory?.filter((item) => item.did.startsWith('group.'));
        const groupDids = new Set(
          groups?.flatMap((group) =>
            device && group.groupMembers?.includes(device) ? [group.did] : [],
          ),
        );
        const matching = scenes.filter(select);
        const rows = matching.flatMap((row) => {
          if (!device) return [row];
          const deviceMatches = appDeviceMatches(row.deviceUsage, device, groupDids);
          return deviceMatches.length ? [{ ...row, deviceMatches }] : [];
        });
        const issueCounts = new Map<string, number>();
        for (const row of matching)
          for (const issue of row.issues) issueCounts.set(issue, (issueCounts.get(issue) ?? 0) + 1);
        const log =
          since === undefined
            ? null
            : await api
                .history({
                  homeId: opts.homeId,
                  since,
                  until,
                  ...(opts.device && { deviceIds: [opts.device] }),
                })
                .catch((error) => ({ issue: codeOf(error) }));
        const ids = new Set(rows.map((row) => row.id));
        const attribute = appHistoryAttributor(scenes);
        const matched =
          log && 'records' in log
            ? log.records.map((record) => ({ record, ...attribute(record) }))
            : [];
        return {
          source: 'app',
          available: true,
          rows,
          configurationCoverage: {
            inspected: matching.length,
            issueCounts: Object.fromEntries(issueCounts),
            ...(device && {
              groupMembership: !groups
                ? 'unavailable'
                : groups.some((group) => group.groupMembers === undefined)
                  ? 'partial'
                  : 'available',
            }),
          },
          history:
            log && 'records' in log
              ? {
                  ...log,
                  records: matched
                    .filter(({ confirmedId }) => confirmedId !== undefined && ids.has(confirmedId))
                    .map(({ record }) => record),
                  unmatchedCandidates: matched
                    .filter(({ candidateIds }) => candidateIds.some((id) => ids.has(id)))
                    .map(({ record }) => record),
                }
              : log,
        };
      } catch (error) {
        return { source: 'app', available: false, rows: [], issue: codeOf(error) };
      }
    })(),
    (async () => {
      try {
        const gateway = await scopedGateway(api, opts);
        const all = await listRules(gateway.deps);
        const matches = all.filter((row) => select({ id: row.id, name: row.userData.name }));
        const rows = [];
        const issues: { id: string; code: string }[] = [];
        for (const cfg of matches.slice(0, 100)) {
          try {
            const graph = await getRule(cfg.id, gateway.deps);
            const deviceUsage = gatewayDeviceUsage(graph.nodes);
            const device = opts.device;
            const deviceMatches = device
              ? (['trigger', 'query', 'action'] as const)
                  .filter((role) => deviceUsage[role].includes(device))
                  .map((role) => ({ role, via: 'direct' as const }))
              : undefined;
            const row = {
              id: cfg.id,
              name: cfg.userData.name,
              enabled: cfg.enable,
              deviceIds: deviceUsage.action,
              deviceUsage,
              ...(deviceMatches && { deviceMatches }),
            };
            if (!deviceMatches || deviceMatches.length) rows.push(row);
          } catch (error) {
            issues.push({ id: cfg.id, code: codeOf(error) });
          }
        }
        const ids = new Set(rows.map((row) => row.id));
        const log =
          since === undefined
            ? null
            : await fetchRuleLogs(gateway.deps).catch((error) => ({ issue: codeOf(error) }));
        return {
          source: 'gateway',
          available: true,
          rows,
          gatewayDid: gateway.id,
          inspected: Math.min(100, matches.length),
          candidates: matches.length,
          issues,
          history:
            log && 'entries' in log
              ? {
                  blocksRead: log.blocksRead,
                  cursorWrapped: log.cursorWrapped,
                  unparsedCount: log.unparsed.length,
                  entries: log.entries.filter(
                    (entry) =>
                      ids.has(entry.graphId) &&
                      entry.timestamp >= (since ?? 0) * 1000 &&
                      entry.timestamp < (until + 1) * 1000,
                  ),
                }
              : log,
        };
      } catch (error) {
        return { source: 'gateway', available: false, rows: [], issue: codeOf(error) };
      }
    })(),
  ]);
  const hubDevices = new Set(hub.rows.flatMap((row) => row.deviceIds));
  return {
    homeId: opts.homeId,
    ...(since !== undefined && { since, until }),
    app,
    gateway: hub,
    overlappingDeviceIds: [
      ...new Set(
        app.rows.flatMap(({ deviceUsage }) => [...deviceUsage.action, ...deviceUsage.sceneAction]),
      ),
    ].filter((did) => hubDevices.has(did)),
  };
}

const urnName = (type: string) => type.split(':')[3] ?? '';
function hasSignal(value: unknown, signal: string): boolean {
  const pending = [value];
  while (pending.length) {
    const entry = pending.pop();
    if (entry === signal) return true;
    if (entry && typeof entry === 'object') {
      for (const field of Object.values(entry)) pending.push(field);
    }
  }
  return false;
}

async function bridgePlan(api: AppAutomationClient, opts: Options) {
  const did = opts.device;
  const signal = opts.signal;
  const direction = opts.direction;
  if (!did || !direction || !signal || !signal.trim() || signal.length > 500)
    throw new ConfigError('A bridge signal must contain 1–500 characters');
  const [catalogue, gateway] = await Promise.all([
    appCatalogue(api, opts.homeId, did),
    scopedGateway(api, opts),
  ]);
  const local = gateway.inventory[did];
  if (
    !local ||
    local.urn !== catalogue.device.spec_type ||
    local.model !== catalogue.device.model ||
    (!local.specV2Access && !local.specV3Access)
  ) {
    throw new ConfigError(
      'Virtual event device is unavailable on the same local gateway and Mi Home household',
    );
  }
  const spec = DeviceSpecSchema.parse(await api.transport.getSpec(local.urn));
  const service = spec.services.find((service) => urnName(service.type) === 'virtual-service');
  const event = service?.events?.find((event) => urnName(event.type) === 'virtual-event');
  const action = service?.actions?.find((action) => urnName(action.type) === 'emit-virtual-event');
  const [eventPiid] = event?.arguments ?? [];
  const [actionPiid] = action?.in ?? [];
  const eventParam = service?.properties?.find((p) => p.iid === eventPiid && p.format === 'string');
  const actionParam = service?.properties?.find(
    (p) => p.iid === actionPiid && p.format === 'string',
  );
  if (
    !service ||
    !event ||
    !action ||
    !eventParam ||
    !actionParam ||
    event.arguments?.length !== 1 ||
    action.in.length !== 1
  ) {
    throw new ConfigError(
      'The required exact-string virtual event action and argument were not verified',
    );
  }
  const app = describeAppCards(catalogue);
  const send = app.actions.filter(
    (card) =>
      card.virtualEvent && 'aiid' in card && card.siid === service.iid && card.aiid === action.iid,
  );
  const receive = app.triggers.filter(
    (card) => card.virtualEvent && card.key === `event.${service.iid}.${event.iid}`,
  );
  if (
    direction === 'app-to-gateway'
      ? send.length !== 1 || !local.pushAvailable
      : receive.length !== 1
  ) {
    throw new ConfigError(
      'The selected direction does not have unambiguous App and gateway card support',
    );
  }
  await api.assertBridgeSignalAvailable(opts.homeId, signal, {
    did,
    siid: service.iid,
    aiid: action.iid,
    eiid: event.iid,
  });
  const rules = await listRules(gateway.deps);
  if (rules.length > 100)
    throw new ConfigError('Too many gateway rules to rule out signal reuse in one bridge plan');
  for (const rule of rules) {
    const graph = await getRule(rule.id, gateway.deps);
    if (hasSignal(graph.nodes, signal))
      throw new ConfigError('A gateway rule already uses this signal; choose a fresh one');
  }
  const sendCard = send[0];
  const receiveCard = receive[0];
  const binding =
    direction === 'app-to-gateway' && sendCard
      ? {
          appAction: { did, cardId: sendCard?.cardId ?? '', inputs: [signal] },
          gatewayReceiver: {
            did,
            type: 'deviceInput',
            siid: service.iid,
            eiid: event.iid,
            exactEventArgument: { piid: eventParam.iid, value: signal },
          },
        }
      : {
          appTrigger: { type: 'device', did, cardId: receiveCard?.cardId ?? '', value: signal },
          gatewayAction: {
            did,
            type: 'deviceOutput',
            siid: service.iid,
            aiid: action.iid,
            action: urnName(action.type),
            params: { [urnName(actionParam.type)]: signal },
          },
        };
  const plan = {
    homeId: opts.homeId,
    gatewayDid: gateway.id,
    deviceDid: did,
    signal,
    direction,
    ...binding,
  };
  return {
    ...plan,
    planId: factualHash(plan),
    runtimeVerified: false,
    phaseOrder: [
      'save-receiver-disabled',
      'save-sender-disabled',
      'readback-both',
      'enable-receiver',
      'enable-sender',
      'verify-direction',
    ],
  };
}

export function automationCommand() {
  const command = new Command('automation')
    .description('Choose, diagnose or link Mi Home App and Geek Edition automations')
    .option('--auth-file <path>', 'Mi Home cloud credential file')
    .option('--timeout <ms>', 'request timeout', '10000')
    .option('--pretty', 'indent JSON output');
  withGateway(home(command.command('recommend')))
    .addOption(new Option('--target <side>', 'side chosen by the user').choices(['app', 'gateway']))
    .action(
      wrap('automation.recommend', async (_flags, cmd: Command) => {
        const opts = cmd.optsWithGlobals<Options>();
        const result = await discoverAppGateways(appClient(cmd), {
          homeId: opts.homeId,
          ...(opts.gatewayDid && { gatewayDid: opts.gatewayDid }),
        });
        if (opts.baseUrl && !opts.gatewayDid)
          throw new ConfigError('--base-url requires --gateway-did');
        const live = opts.gatewayDid
          ? await scopedGateway(appClient(cmd), opts).catch(() => null)
          : null;
        const recommendedTarget =
          live || result.state === 'verified'
            ? 'gateway'
            : result.state === 'not-found'
              ? 'app'
              : null;
        emit(
          {
            ok: true,
            ...result,
            recommendedTarget,
            ...(live && { liveGateway: { did: live.id, baseUrl: live.deps.baseUrl } }),
            selectedTarget: opts.target ?? null,
            requiresConfirmation: true,
          },
          { pretty: opts.pretty === true },
        );
      }),
    );
  withGateway(home(command.command('diagnose')))
    .option('--rule-id <id>', 'exact rule or scene ID')
    .option('--name <text>', 'rule name filter')
    .option(
      '--device <did>',
      'find the exact device in rule inputs and actions, including known App group and scene links',
    )
    .option('--since <time>', 'start of runtime evidence window')
    .option('--until <time>', 'end of runtime evidence window')
    .action(
      wrap('automation.diagnose', async (_flags, cmd: Command) => {
        const opts = cmd.optsWithGlobals<Options>();
        emit(
          { ok: true, ...(await diagnosis(appClient(cmd), opts)) },
          { pretty: opts.pretty === true },
        );
      }),
    );
  const bridge = command.command('bridge').description('Plan a one-way virtual-event bridge');
  home(bridge.command('plan'))
    .requiredOption('--gateway-did <did>', 'gateway DID in the selected home')
    .option('--base-url <url>', 'gateway address override')
    .option('--session-file <path>', 'gateway session file')
    .requiredOption('--device <did>', 'virtual event device visible on both sides')
    .addOption(
      new Option('--direction <direction>', 'event direction')
        .choices(['app-to-gateway', 'gateway-to-app'])
        .makeOptionMandatory(),
    )
    .requiredOption('--signal <text>', 'unique exact virtual event string')
    .action(
      wrap('automation.bridge.plan', async (_flags, cmd: Command) => {
        const opts = cmd.optsWithGlobals<Options>();
        emit(
          { ok: true, ...(await bridgePlan(appClient(cmd), opts)) },
          { pretty: opts.pretty === true },
        );
      }),
    );
  return command;
}
