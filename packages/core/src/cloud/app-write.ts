// SPDX-License-Identifier: GPL-3.0-or-later
// App scene and device request shapes adapted from ZZX-Cui/zzx-mijia-app-cli (GPL-3.0-or-later).
import {
  AppRenameAck,
  AppSceneAck,
  AppSceneInput,
  AppSceneStatusAck,
} from '../schemas/cloud-app.js';
import { ConfigError, GatewayError, NotConfirmedError, SchemaError } from '../transport/errors.js';
import { type AppCatalogue, appCatalogue, wireAppAction, wireAppInput } from './app-cards.js';
import {
  APP_SCENE_SERVICE,
  APP_SCENE_VERSION,
  type AppAutomationClient,
  type AppManualSceneReview,
  type AppSceneView,
  type JsonObject,
  factualHash,
  projectBehavior,
} from './app.js';

const domain = { domain: 'cloud' } as const;
type Kind = 'manual' | 'automation';
type Prewrite = (input: {
  operation: string;
  target: JsonObject;
  request: JsonObject;
  before?: unknown;
}) => Promise<string | null>;
type ScenePlan = {
  planId: string;
  homeId: string;
  kind: Kind;
  name: string;
  enabled: false;
  definition: JsonObject;
  referencedScenes: AppManualSceneReview[];
  body: JsonObject;
};
function invalid(message: string): never {
  throw new ConfigError(message, domain);
}

function cron(clock: string, days = '*') {
  const [hour, minute] = clock.split(':').map(Number);
  return [0, minute, hour, '*', '*', days, '*'].join(' ');
}

function windowFor(window: AppSceneInput['activeWindow'], timeZone: string) {
  const { from, to, weekdays } = window ?? {};
  if ((from === undefined) !== (to === undefined) || (from !== undefined && from === to)) {
    invalid('Active window requires two distinct start and end times');
  }
  const selected = [...new Set(weekdays ?? [])].sort();
  return {
    from: cron(from ?? '00:00', selected.length && selected.length < 7 ? selected.join(',') : '*'),
    to: cron(to ?? '00:00'),
    filter: '',
    extra: '',
    time_zone: timeZone,
  };
}

function directTrigger(at: string | undefined, timeZone: string, order: number) {
  const base = {
    id: 0,
    order,
    extra: '',
    name: '',
    value: '',
    value_type: 5,
    protocol_type: 2,
    from: 0,
    value_operation: 0,
    std_sc_id: '',
    duration: 0,
    option_ids: [],
    data_ver: 0,
    need_fill: 0,
  };
  return at === undefined
    ? {
        ...base,
        src: 'user',
        key: 'user.click',
        sc_id: 1,
        extra_json: { voice_alias: { alias: [], use_title: 1 } },
        value_json: null,
      }
    : {
        ...base,
        src: 'timer',
        key: 'timer.crontab',
        sc_id: 12,
        extra_json: { time_zone: timeZone },
        value_json: cron(at),
      };
}

export async function prepareAppScene(
  client: AppAutomationClient,
  homeId: string,
  kind: Kind,
  raw: unknown,
  actorUid: string,
): Promise<ScenePlan> {
  const parsed = AppSceneInput.safeParse(raw);
  if (!parsed.success) {
    const fields = parsed.error.issues
      .slice(0, 10)
      .map((issue) => issue.path.join('.') || '(root)');
    throw new ConfigError('Invalid App rule JSON', { ...domain, fields });
  }
  const args = parsed.data;
  if (!/^\d+$/.test(actorUid)) invalid('Mi Home account identity is unavailable');
  if ((kind === 'automation') !== Boolean(args.trigger)) {
    invalid('An App automation requires a trigger; a manual scene has its own manual trigger');
  }
  if (
    kind === 'manual' &&
    (args.conditions || args.elseActions || args.conditionMode || args.activeWindow)
  ) {
    invalid('Conditions and active windows require an App automation');
  }
  const conditionRefs = args.conditions ?? [];
  if (!conditionRefs.length && (args.elseActions || args.conditionMode))
    invalid('Condition branches require at least one state condition');
  const timeZone = args.timeZone ?? 'Asia/Shanghai';
  try {
    new Intl.DateTimeFormat('en', { timeZone });
  } catch {
    invalid('Invalid IANA time zone');
  }
  const home = await client.home(homeId);
  const triggerRefs =
    args.trigger === undefined ? [] : Array.isArray(args.trigger) ? args.trigger : [args.trigger];
  const refs = [...args.actions, ...(args.elseActions ?? []), ...conditionRefs, ...triggerRefs];
  const ids = [...new Set(refs.flatMap((ref) => ('did' in ref ? [ref.did] : [])))];
  const referencedScenes = await client.reviewManualScenes(
    homeId,
    refs.flatMap((ref) => ('sceneId' in ref ? [ref.sceneId] : [])),
  );
  const catalogues = new Map<string, AppCatalogue>();
  for (const did of ids) catalogues.set(did, await appCatalogue(client, homeId, did));
  const catalogue = (did: string) =>
    catalogues.get(did) ?? invalid('App card device catalogue is unavailable');
  const actionGroup = (refs: AppSceneInput['actions']) => ({
    mode: 1,
    actions: refs.map((ref, index) => {
      const order = index + 1;
      if (!('sceneId' in ref))
        return wireAppAction(catalogue(ref.did), ref, order, String(home.uid));
      const scene = referencedScenes.find((s) => s.id === ref.sceneId);
      if (!scene) invalid('Referenced manual scene does not belong to this home');
      return {
        group_id: 0,
        id: order,
        order,
        type: 2,
        name: scene.name,
        payload: '',
        payload_json: { scene_id: scene.id, delay_time: ref.delaySeconds ?? 0 },
        protocol_type: 2,
        sa_id: 0,
        from: 0,
        device_group_id: 0,
        nested_scene_info: null,
        std_sa_id: '',
        option_ids: [],
        data_ver: 0,
        need_fill: 0,
      };
    }),
  });
  const triggers = triggerRefs.length
    ? triggerRefs.map((ref, i) =>
        ref.type === 'daily'
          ? directTrigger(ref.at, timeZone, i + 1)
          : wireAppInput(catalogue(ref.did), ref, i + 1, false),
      )
    : [directTrigger(undefined, timeZone, 1)];
  const definition = {
    scene_trigger: { express: 1, triggers },
    scene_condition: {
      express: args.conditionMode === 'any' ? 1 : 0,
      conditions: conditionRefs.map((ref, i) => wireAppInput(catalogue(ref.did), ref, i + 1, true)),
    },
    scene_else_action: args.elseActions ? actionGroup(args.elseActions) : null,
    scene_action: actionGroup(args.actions),
    timewindow: windowFor(args.activeWindow, timeZone),
  };
  const body = {
    scene_id: '0',
    home_id: homeId,
    owner_uid: String(home.uid),
    uid: actorUid,
    name: args.name,
    type: 0,
    local_dev: '',
    enable: false,
    enable_push: false,
    common_use: false,
    sub_usIds: [],
    no_record_log: false,
    parent_usId: '0',
    scene_id_v1: '0',
    room_id: '0',
    common_used_roomIds: [],
    tags: {},
    extra: null,
    icon_url: '',
    enable_consist: false,
    scene_version: 0,
    temporary: false,
    data_type: 0,
    hm_extra_info: null,
    template_id: '0',
    value_format: 1,
    ...definition,
  };
  return {
    homeId,
    kind,
    name: args.name,
    enabled: false,
    planId: factualHash({
      kind,
      body,
      ...(referencedScenes.length && { referencedScenes: sceneFingerprints(referencedScenes) }),
    }),
    definition: Object.fromEntries(
      Object.entries(definition).map(([key, value]) => [key, projectBehavior(value, new Set())]),
    ),
    referencedScenes,
    body,
  };
}

function sceneFingerprints(scenes: readonly AppManualSceneReview[]) {
  return scenes.map(({ id, name, definitionFingerprint }) => ({ id, name, definitionFingerprint }));
}

export function appPlanPreview(plan: ScenePlan) {
  const { body: _body, ...preview } = plan;
  return { ...preview, source: 'app' as const, status: 'preview' as const };
}

function matchingDefinition(expected: unknown, actual: unknown): boolean {
  if (expected == null) return actual == null;
  if (Array.isArray(expected))
    return (
      Array.isArray(actual) &&
      expected.length === actual.length &&
      expected.every((entry, index) => matchingDefinition(entry, actual[index]))
    );
  if (typeof expected === 'object') {
    if (!actual || typeof actual !== 'object') return false;
    return Object.entries(expected).every(([key, value]) =>
      matchingDefinition(value, (actual as JsonObject)[key]),
    );
  }
  return expected === actual;
}

export async function applyAppScene(
  client: AppAutomationClient,
  plan: ScenePlan,
  reviewedPlanId: string,
  prewrite: Prewrite,
) {
  if (reviewedPlanId !== plan.planId) invalid('App creation plan changed; review another dry run');
  const existing = (await client.list(plan.homeId)).filter((scene) => scene.name === plan.name);
  if (existing.length)
    invalid('A scene already has this name in the selected home; inspect it before repeating');
  if (plan.referencedScenes.length) {
    const current = await client.reviewManualScenes(
      plan.homeId,
      plan.referencedScenes.map((scene) => scene.id),
    );
    if (
      factualHash(sceneFingerprints(current)) !==
      factualHash(sceneFingerprints(plan.referencedScenes))
    ) {
      invalid('A referenced manual scene changed; review another dry run');
    }
  }
  const target = { homeId: plan.homeId, name: plan.name, kind: plan.kind };
  const snapshot = await prewrite({
    operation: 'app.scene.create',
    target,
    request: { ...appPlanPreview(plan), enabled: false },
    before: { absent: true },
  });
  let sceneId: string | undefined;
  let submitted = false;
  try {
    const raw = await client.transport.request(`${APP_SCENE_SERVICE}Edit`, plan.body, {
      mutation: true,
    });
    submitted = true;
    const parsed = AppSceneAck.safeParse(raw);
    if (parsed.success) sceneId = parsed.data.scene_id;
  } catch (error) {
    if (!(error instanceof NotConfirmedError)) throw error;
  }
  let actual: AppSceneView | undefined;
  try {
    if (!sceneId) {
      const matches = (await client.list(plan.homeId)).filter(
        (scene) => scene.name === plan.name && scene.kind === plan.kind,
      );
      if (matches.length === 1) sceneId = matches[0]?.id;
    }
    if (sceneId) actual = await client.view(plan.homeId, sceneId, plan.kind);
  } catch {
    // A lost readback never authorizes a second submission.
  }
  if (!actual || actual.name !== plan.name || actual.enabled !== false) {
    throw new NotConfirmedError(
      'App creation or disabled state could not be confirmed; inspect the selected home before retrying',
      {
        ...domain,
        ...target,
        sceneId,
        snapshot,
        submitted,
      },
    );
  }
  const { scene_trigger, scene_condition, scene_else_action, scene_action, timewindow } = plan.body;
  const definition = Object.fromEntries(
    Object.entries({
      scene_trigger,
      scene_condition,
      scene_else_action,
      scene_action,
      timewindow,
    }).map(([key, value]) => [key, projectBehavior(value, new Set())]),
  );
  return {
    ...target,
    sceneId: actual.id,
    enabled: false,
    snapshot,
    submitted,
    definitionConfirmed: matchingDefinition(definition, actual.definition),
    status: 'readback' as const,
    runtimeVerified: false,
  };
}

export async function setAppAutomationEnabled(
  client: AppAutomationClient,
  homeId: string,
  sceneId: string,
  enabled: boolean,
  prewrite: Prewrite,
) {
  const home = await client.home(homeId);
  const before = await client.view(homeId, sceneId, 'automation');
  if (before.enabled === undefined)
    throw new SchemaError('Cannot determine prior App automation state', domain);
  if (before.enabled === enabled)
    return { homeId, sceneId, enabled, changed: false, snapshot: null };
  const target = { homeId, sceneId };
  const snapshot = await prewrite({
    operation: enabled ? 'app.automation.enable' : 'app.automation.disable',
    target,
    request: { enabled },
    before: { enabled: before.enabled },
  });
  try {
    const raw = await client.transport.request(
      `${APP_SCENE_SERVICE}SetSceneStatus`,
      {
        app_version: 14,
        scene_id: sceneId,
        home_id: homeId,
        owner_uid: home.uid,
        enable: enabled,
        status: enabled ? 1 : 0,
      },
      { mutation: true },
    );
    if (!AppSceneStatusAck.safeParse(raw).success && raw === false) {
      throw new GatewayError('App automation state change was rejected', domain);
    }
  } catch (error) {
    if (!(error instanceof NotConfirmedError)) throw error;
  }
  const actual = await client.view(homeId, sceneId, 'automation').catch(() => undefined);
  if (actual?.enabled !== enabled)
    throw new NotConfirmedError('App automation state was not confirmed after submission', {
      ...domain,
      ...target,
      snapshot,
    });
  return { ...target, enabled, changed: true, snapshot };
}

export async function renameCloudDevice(
  client: AppAutomationClient,
  homeId: string,
  did: string,
  name: string,
  prewrite: Prewrite,
) {
  if (
    !name ||
    name.trim() !== name ||
    [...name].length > 64 ||
    [...name].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)
  ) {
    invalid(
      'Device name must be 1–64 characters without surrounding whitespace or control characters',
    );
  }
  const target = { homeId, did };
  client.devices.clearCache();
  const previous = await client.devices.resolveDevice(target);
  if (previous.home_id !== homeId) invalid('Device does not belong to the selected home');
  if (previous.name === name) return { ...target, name, changed: false, snapshot: null };
  const snapshot = await prewrite({
    operation: 'cloud.device.rename',
    target,
    request: { name },
    before: { name: previous.name },
  });
  try {
    const ack = AppRenameAck.safeParse(
      await client.transport.request(
        '/device/rename',
        {
          did,
          newName: name,
          is_group: false,
          app_version: 1,
        },
        { mutation: true },
      ),
    );
    if (ack.success && ack.data === false)
      throw new GatewayError('Mi Home rejected device rename', domain);
  } catch (error) {
    if (!(error instanceof NotConfirmedError)) throw error;
  }
  client.devices.clearCache();
  const current = await client.devices.resolveDevice(target).catch(() => undefined);
  if (current?.name !== name)
    throw new NotConfirmedError('New device name was not confirmed by list readback', {
      ...domain,
      ...target,
      snapshot,
    });
  return { ...target, name, changed: true, snapshot };
}
