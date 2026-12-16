// SPDX-License-Identifier: GPL-3.0-or-later
// App scene and device request shapes adapted from ZZX-Cui/zzx-mijia-app-cli (GPL-3.0-or-later).
import {
  type AppLoopInput,
  AppRenameAck,
  AppSceneAck,
  AppSceneDeleteAck,
  AppSceneInput,
  AppSceneStatusAck,
} from '../schemas/cloud-app.js';
import {
  ConfigError,
  GatewayError,
  NotConfirmedError,
  NotFoundError,
  SchemaError,
} from '../transport/errors.js';
import {
  APP_AUTOMATION_TOGGLE_TYPE,
  appAutomationToggleFields,
  appCategoryFields,
  asObject,
  decodeSection,
  isAppLoopHead,
} from './app-actions.js';
import { type AppCatalogue, appCatalogue, wireAppAction, wireAppInput } from './app-cards.js';
import {
  type AppCategoryReview,
  categoryScopeFingerprint,
  reviewAppCategory,
  wireAppCategory,
} from './app-category.js';
import {
  appCron,
  appNotificationFields,
  normalizeAppTriggerGroup,
  readAppWeatherLocation,
  wireAppDirectTrigger,
  wireAppNotification,
} from './app-extra.js';
import {
  type AppLoopReview,
  groupAppLoopActions,
  reviewAppLoop,
  wireAppLoop,
  withoutAppLoopSourceIds,
} from './app-loops.js';
import {
  APP_SCENE_SERVICE,
  APP_SCENE_VERSION,
  type AppAutomationClient,
  type AppManualSceneReview,
  type AppSceneView,
  type JsonObject,
  canonicalAppValue,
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
interface AutomationToggleReview {
  id: string;
  name: string;
  currentEnabled: boolean | null;
  setEnabled: boolean;
  delaySeconds: number;
  branch: 'then' | 'else';
  impact?: 'disables-enabled-automation';
}
type ScenePlan = {
  planId: string;
  homeId: string;
  kind: Kind;
  name: string;
  enabled: boolean;
  edit?: { sceneId: string; revision: string; before: AppSceneView };
  definition: JsonObject;
  referencedScenes: AppManualSceneReview[];
  automationToggles?: AutomationToggleReview[];
  cardEvidence?: { did: string; cardId: string; rawCard: JsonObject }[];
  categoryActions?: AppCategoryReview[];
  loopActions?: AppLoopReview[];
  voiceGuidance?: string;
  unboundedLoopConfirmed?: true;
  body: JsonObject;
};
function invalid(message: string): never {
  throw new ConfigError(message, domain);
}

function windowFor(window: AppSceneInput['activeWindow'], timeZone: string) {
  const { from, to, weekdays, preset, holidayFilter } = window ?? {};
  if ((from === undefined) !== (to === undefined) || (from !== undefined && from === to))
    invalid('Active window requires two distinct start and end times');
  const selected = [...new Set(weekdays ?? [])].sort();
  const presetCron = '0 * * * * * *';
  return {
    from: preset
      ? presetCron
      : appCron(from ?? '00:00', selected.length && selected.length < 7 ? selected.join(',') : '*'),
    to: preset ? presetCron : appCron(to ?? '00:00'),
    filter: holidayFilter ?? '',
    extra: preset ?? '',
    time_zone: timeZone,
  };
}

function wireSceneReference(
  order: number,
  name: string,
  payload_json: { scene_id: string; delay_time: number; enable?: boolean },
) {
  const toggle = payload_json.enable !== undefined;
  return {
    group_id: 0,
    id: toggle ? 0 : order,
    order,
    type: toggle ? APP_AUTOMATION_TOGGLE_TYPE : 2,
    name,
    payload: '',
    payload_json,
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
}

function toggleImpact(currentEnabled: boolean | null, setEnabled: boolean) {
  return currentEnabled && !setEnabled ? ('disables-enabled-automation' as const) : undefined;
}

export function projectSceneDefinition(scene: JsonObject): JsonObject {
  const keys = [
    'scene_trigger',
    'scene_condition',
    'scene_action',
    'scene_else_action',
    'timewindow',
  ];
  return Object.fromEntries(keys.map((key) => [key, projectBehavior(scene[key], new Set())]));
}

async function checkCategoryRooms(client: AppAutomationClient, homeId: string, roomIds: string[]) {
  if (roomIds.length && !(await client.devices.roomAssignmentsComplete(homeId, roomIds)))
    invalid('Room assignments are incomplete or conflicting; cannot review the App category scope');
}

export async function prepareAppScene(
  client: AppAutomationClient,
  homeId: string,
  kind: Kind,
  raw: unknown,
  actorUid: string,
  options: { allowUnboundedLoop?: boolean } = {},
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
  const loops = args.actions.filter((action) => 'loop' in action);
  if (loops.length && kind !== 'automation') invalid('App loops require an automation');
  if (kind === 'manual' && args.actions.some((action) => 'notify' in action))
    invalid('App notifications require an automation');
  const unbounded = loops.some((action) => action.loop.count === -1);
  if (unbounded && !options.allowUnboundedLoop)
    invalid('An unbounded App loop requires --allow-unbounded-loop');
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
  const usesWeather = triggerRefs.some((trigger) => trigger.type === 'weather');
  const location = usesWeather ? await readAppWeatherLocation(client, homeId) : undefined;
  const primary = args.actions.flatMap<Exclude<AppSceneInput['actions'][number], AppLoopInput>>(
    (action) => ('loop' in action ? action.actions : [action]),
  );
  const refs = [...primary, ...(args.elseActions ?? []), ...conditionRefs, ...triggerRefs];
  const ids = [...new Set(refs.flatMap((ref) => ('did' in ref ? [ref.did] : [])))];
  const referencedScenes = await client.reviewManualScenes(
    homeId,
    refs.flatMap((ref) => ('sceneId' in ref ? [ref.sceneId] : [])),
  );
  const availableScenes = refs.some((ref) => 'automationId' in ref)
    ? await client.list(homeId)
    : [];
  const automationTargets = new Map(
    availableScenes
      .filter((scene) => scene.kind === 'automation')
      .map((scene) => [scene.id, scene]),
  );
  const automationToggles: AutomationToggleReview[] = [];
  const categoryActions: AppCategoryReview[] = [];
  const loopActions: AppLoopReview[] = [];
  const cycleTime = Date.now();
  await checkCategoryRooms(
    client,
    homeId,
    refs.flatMap((ref) =>
      'category' in ref && ref.category.roomId !== undefined ? [ref.category.roomId] : [],
    ),
  );
  const categoryDevices = refs.some((ref) => 'category' in ref)
    ? await client.devices.listDevices(homeId)
    : [];
  const catalogues = new Map<string, AppCatalogue>();
  for (const did of ids) catalogues.set(did, await appCatalogue(client, homeId, did));
  const catalogue = (did: string) =>
    catalogues.get(did) ?? invalid('App card device catalogue is unavailable');
  const actionGroup = (refs: AppSceneInput['actions'], branch: 'then' | 'else') => {
    let nextOrder = 1;
    const actions = refs.flatMap<JsonObject>((ref) => {
      const order = nextOrder++;
      if ('loop' in ref) {
        const cycleId = loopActions.length + 1;
        const head = wireAppLoop(ref.loop, cycleId, order, cycleTime + cycleId);
        const members = ref.actions.map((member) =>
          wireAppAction(catalogue(member.did), member, nextOrder++, String(home.uid)),
        );
        loopActions.push(reviewAppLoop(ref.loop, cycleId, members));
        return [
          head,
          ...members.map((member) => ({
            ...member,
            payload_json: { ...member.payload_json, cycle_id: cycleId },
          })),
        ];
      }
      if ('did' in ref) return wireAppAction(catalogue(ref.did), ref, order, String(home.uid));
      const delaySeconds = ref.delaySeconds ?? 0;
      if ('notify' in ref) return wireAppNotification(ref.notify.text, delaySeconds, order);
      if ('category' in ref) {
        const review = reviewAppCategory(
          ref.category,
          home.roomlist ?? [],
          categoryDevices,
          branch,
          order,
        );
        categoryActions.push(review);
        return wireAppCategory(ref.category, review, delaySeconds);
      }
      if ('automationId' in ref) {
        const target = automationTargets.get(ref.automationId);
        if (!target) invalid('Toggle target must be an App automation in the selected home');
        const currentEnabled = target.enabled ?? null;
        const impact = toggleImpact(currentEnabled, ref.setEnabled);
        automationToggles.push({
          id: target.id,
          name: target.name,
          currentEnabled,
          setEnabled: ref.setEnabled,
          delaySeconds,
          branch,
          ...(impact && { impact }),
        });
        return wireSceneReference(order, target.name, {
          scene_id: target.id,
          enable: ref.setEnabled,
          delay_time: delaySeconds,
        });
      }
      const scene = referencedScenes.find((s) => s.id === ref.sceneId);
      if (!scene) invalid('Referenced manual scene does not belong to this home');
      return wireSceneReference(order, scene.name, {
        scene_id: scene.id,
        delay_time: delaySeconds,
      });
    });
    return { mode: 1, actions };
  };
  const triggers = triggerRefs.length
    ? triggerRefs.map((ref, i) =>
        ref.type === 'device'
          ? wireAppInput(catalogue(ref.did), ref, i + 1, false)
          : wireAppDirectTrigger(ref, timeZone, i + 1, location),
      )
    : [wireAppDirectTrigger(undefined, timeZone, 1)];
  const definition = {
    scene_trigger: { express: 1, triggers },
    scene_condition: {
      express: args.conditionMode === 'any' ? 1 : 0,
      conditions: conditionRefs.map((ref, i) => wireAppInput(catalogue(ref.did), ref, i + 1, true)),
    },
    scene_action: actionGroup(args.actions, 'then'),
    scene_else_action: args.elseActions ? actionGroup(args.elseActions, 'else') : null,
    timewindow: windowFor(args.activeWindow, timeZone),
  };
  const cardEvidence = [];
  const seenCards = new Set<string>();
  for (const ref of refs) {
    if (!('did' in ref)) continue;
    const { did, cardId } = ref;
    if (seenCards.has(cardId)) continue;
    seenCards.add(cardId);
    const rawCard = catalogue(did).rawCards.get(cardId);
    if (!rawCard) invalid('App card catalogue evidence is unavailable');
    cardEvidence.push({ did, cardId, rawCard });
  }
  const body = {
    scene_id: '0',
    home_id: homeId,
    owner_uid: String(home.uid),
    uid: actorUid,
    name: args.name,
    type: 0,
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
  const projected = projectSceneDefinition(definition);
  const weatherFingerprint = usesWeather
    ? client.weatherFingerprint(definition.scene_trigger)
    : undefined;
  return {
    homeId,
    kind,
    name: args.name,
    enabled: false,
    planId: factualHash({
      kind,
      body: {
        ...body,
        ...(loopActions.length && {
          scene_action: withoutAppLoopSourceIds(definition.scene_action),
        }),
        ...(usesWeather && { scene_trigger: normalizeAppTriggerGroup(projected.scene_trigger) }),
      },
      ...(weatherFingerprint && { weatherFingerprint }),
      ...(referencedScenes.length && { referencedScenes: sceneFingerprints(referencedScenes) }),
      ...(categoryActions.length && { categoryScope: categoryScopeFingerprint(categoryActions) }),
    }),
    definition: projected,
    ...(triggerRefs.some((trigger) => trigger.type === 'voice') && {
      voiceGuidance:
        'Use a common phrase and verify by speaking to XiaoAI. Text directives do not trigger voice automations.',
    }),
    referencedScenes,
    ...(automationToggles.length > 0 && { automationToggles }),
    ...(cardEvidence.length > 0 && { cardEvidence }),
    ...(categoryActions.length > 0 && { categoryActions }),
    ...(loopActions.length > 0 && { loopActions }),
    ...(unbounded && { unboundedLoopConfirmed: true }),
    body,
  };
}

async function requireAppAutomation(
  client: AppAutomationClient,
  homeId: string,
  id: string,
  dependents = false,
) {
  const record = await client.automationForMutation(homeId, id, dependents);
  if (!record) throw new NotFoundError('App automation was not found in the selected home', domain);
  return record;
}

export async function prepareAppAutomationEdit(
  client: AppAutomationClient,
  homeId: string,
  id: string,
  raw: unknown,
  actorUid: string,
  opts: { allowUnboundedLoop?: boolean } = {},
) {
  const current = await requireAppAutomation(client, homeId, id);
  assertPreservableAppWire(current.wire);
  const compiled = await prepareAppScene(client, homeId, 'automation', raw, actorUid, opts);
  const edit = { sceneId: id, revision: current.revision, before: current.scene };
  return {
    ...compiled,
    enabled: current.enabled,
    edit,
    planId: factualHash(['edit', id, current.revision, compiled.planId]),
  };
}

export function updatedAppAutomationBody(
  wire: JsonObject,
  home: { id: string; uid: number },
  sceneId: string,
  enabled: boolean,
  changes: JsonObject,
) {
  assertPreservableAppWire(wire);
  // Placement is assigned by the service, including for rules originally stored as local.
  const { type: _type, local_dev: _executor, ...body } = wire;
  return {
    ...body,
    ...changes,
    app_version: 14,
    scene_id: sceneId,
    home_id: home.id,
    owner_uid: home.uid,
    uid: body.uid ?? String(home.uid),
    enable: enabled,
  };
}

export function assertPreservableAppWire(wire: JsonObject) {
  const pending: unknown[] = [wire];
  while (pending.length) {
    const item = pending.pop();
    if (
      typeof item === 'number' &&
      (!Number.isFinite(item) || (Number.isInteger(item) && !Number.isSafeInteger(item)))
    )
      throw new SchemaError(
        'App definition contains a number that cannot be safely written back',
        domain,
      );
    if (item && typeof item === 'object') {
      for (const value of Object.values(item)) pending.push(value);
    }
  }
}

const serviceMetadata = new Set([
  'name',
  'scene_id',
  'home_id',
  'owner_uid',
  'uid',
  'enable',
  'app_version',
  'create_time',
  'update_time',
  'type',
  'local_dev',
  'scene_version',
  'timespan',
  'scene_trigger',
  'scene_condition',
  'scene_action',
  'scene_else_action',
  'timewindow',
]);

export function sameRetainedMetadata(before: JsonObject, actual: JsonObject) {
  assertPreservableAppWire(actual);
  const retained = (wire: JsonObject) =>
    canonicalAppValue(
      Object.fromEntries(Object.entries(wire).filter(([key]) => !serviceMetadata.has(key))),
    );
  return factualHash(retained(before)) === factualHash(retained(actual));
}

function sceneFingerprints(scenes: readonly AppManualSceneReview[]) {
  return scenes.map(({ id, name, definitionFingerprint }) => ({ id, name, definitionFingerprint }));
}

export function appPlanPreview(plan: ScenePlan) {
  const {
    body: _body,
    cardEvidence: _evidence,
    unboundedLoopConfirmed: _confirmed,
    edit,
    ...preview
  } = plan;
  return {
    ...preview,
    ...(edit && {
      operation: 'edit' as const,
      sceneId: edit.sceneId,
      before: edit.before,
      replacesDefinition: true,
    }),
    source: 'app' as const,
    status: 'preview' as const,
  };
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

function matchingAction(action: unknown, reported: unknown): boolean {
  const toggle = appAutomationToggleFields(action);
  if (toggle) return matchingDefinition(toggle, appAutomationToggleFields(reported));
  const notify = appNotificationFields(action);
  if (notify) return matchingDefinition(notify, appNotificationFields(reported));
  const category = appCategoryFields(action);
  return category
    ? matchingDefinition(category, appCategoryFields(reported))
    : matchingDefinition(action, reported);
}

function matchingActionGroup(expected: unknown, actual: unknown): boolean {
  const group = asObject(expected);
  if (!group) return matchingDefinition(expected, actual);
  const { actions, ...fields } = group;
  const actualActions = asObject(actual)?.actions;
  if (
    !matchingDefinition(fields, actual) ||
    !Array.isArray(actions) ||
    !Array.isArray(actualActions)
  )
    return false;
  if (!actions.some(isAppLoopHead) && !actualActions.some(isAppLoopHead))
    return (
      actions.length === actualActions.length &&
      actions.every((action, index) => matchingAction(action, actualActions[index]))
    );
  const left = groupAppLoopActions(actions);
  const right = groupAppLoopActions(actualActions);
  return Boolean(
    left &&
      right &&
      left.length === right.length &&
      left.every((entry, index) => {
        const reported = right[index];
        if (entry.kind === 'loop')
          return (
            reported?.kind === 'loop' &&
            matchingDefinition(entry.fields, reported.fields) &&
            matchingDefinition(entry.members, reported.members)
          );
        return reported?.kind === 'action' && matchingAction(entry.fields, reported.fields);
      }),
  );
}

export async function submitAppEdit(
  client: AppAutomationClient,
  body: JsonObject,
  expectedId: string | undefined,
  failureDetails: JsonObject,
) {
  let raw: unknown;
  try {
    raw = await client.transport.request(`${APP_SCENE_SERVICE}Edit`, body, { mutation: true });
  } catch (error) {
    if (!(error instanceof NotConfirmedError)) throw error;
    return { submitted: false, sceneId: expectedId };
  }
  const ack = AppSceneAck.safeParse(raw);
  if (expectedId && ack.success && ack.data.scene_id !== expectedId)
    throw new NotConfirmedError('App edit returned a different automation ID', failureDetails);
  return { submitted: true, sceneId: ack.success ? ack.data.scene_id : expectedId };
}

export async function applyAppScene(
  client: AppAutomationClient,
  plan: ScenePlan,
  reviewedPlanId: string,
  prewrite: Prewrite,
) {
  if (reviewedPlanId !== plan.planId) invalid('App scene plan changed; review another dry run');
  const currentScenes = await client.list(plan.homeId);
  if (currentScenes.some((scene) => scene.name === plan.name && scene.id !== plan.edit?.sceneId))
    invalid('A scene already has this name in the selected home; inspect it before repeating');
  const currentById = new Map(currentScenes.map((scene) => [scene.id, scene]));
  const automationToggles = plan.automationToggles?.map(({ impact: _impact, ...review }) => {
    const current = currentById.get(review.id);
    if (current?.kind !== 'automation' || current.name !== review.name)
      invalid('An App automation toggle target changed; review another dry run');
    const currentEnabled = current.enabled ?? null;
    const impact = toggleImpact(currentEnabled, review.setEnabled);
    return { ...review, currentEnabled, ...(impact && { impact }) };
  });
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
  let categoryActions: AppCategoryReview[] | undefined;
  if (plan.categoryActions?.length) {
    client.devices.clearCache();
    const home = await client.home(plan.homeId);
    await checkCategoryRooms(
      client,
      plan.homeId,
      plan.categoryActions.flatMap(({ scope }) => (scope.kind === 'room' ? [scope.roomId] : [])),
    );
    const devices = await client.devices.listDevices(plan.homeId);
    categoryActions = plan.categoryActions.map(({ commandType, scope, branch, order }) =>
      reviewAppCategory(
        { commandType, roomId: scope.kind === 'room' ? scope.roomId : undefined },
        home.roomlist ?? [],
        devices,
        branch,
        order,
      ),
    );
    if (
      categoryScopeFingerprint(categoryActions) !== categoryScopeFingerprint(plan.categoryActions)
    )
      invalid('App category device scope changed; review another dry run');
  }
  const expectedDefinition = projectSceneDefinition(plan.body);
  const expectedWeather = client.weatherFingerprint(plan.body.scene_trigger);
  let body = plan.body;
  let previousWire: JsonObject | undefined;
  let editCreateTime: string | null | undefined;
  let before: { absent: true } | AppSceneView = { absent: true };
  if (plan.edit) {
    const current = await requireAppAutomation(client, plan.homeId, plan.edit.sceneId);
    if (current.revision !== plan.edit.revision)
      invalid('App automation changed; review another dry run');
    const home = await client.home(plan.homeId);
    body = updatedAppAutomationBody(current.wire, home, plan.edit.sceneId, current.enabled, {
      name: plan.name,
      scene_trigger: plan.body.scene_trigger,
      scene_condition: plan.body.scene_condition,
      scene_action: plan.body.scene_action,
      scene_else_action: plan.body.scene_else_action,
      timewindow: plan.body.timewindow,
    });
    before = current.scene;
    previousWire = current.wire;
    editCreateTime = current.createTime;
  }
  const target = {
    homeId: plan.homeId,
    name: plan.name,
    kind: plan.kind,
    ...(plan.edit && { sceneId: plan.edit.sceneId }),
  };
  const snapshot = await prewrite({
    operation: plan.edit ? 'app.automation.edit' : 'app.scene.create',
    target,
    request: {
      ...appPlanPreview(plan),
      enabled: plan.enabled,
      ...(automationToggles && { automationToggles }),
      ...(plan.cardEvidence && { cardEvidence: plan.cardEvidence }),
      ...(categoryActions && { categoryActions }),
      ...(plan.unboundedLoopConfirmed && { unboundedLoopConfirmed: true }),
    },
    before,
  });
  const response = await submitAppEdit(client, body, plan.edit?.sceneId, {
    ...domain,
    ...target,
    snapshot,
  });
  let { sceneId } = response;
  const { submitted } = response;
  let actual: AppSceneView | undefined;
  let actualWeather: string | undefined;
  try {
    if (!sceneId) {
      const matches = (await client.list(plan.homeId)).filter(
        (scene) => scene.name === plan.name && scene.kind === plan.kind,
      );
      if (matches.length === 1) sceneId = matches[0]?.id;
    }
    if (sceneId) {
      if (plan.edit) {
        const readback = await client.automationForMutation(plan.homeId, sceneId);
        if (
          readback &&
          previousWire &&
          readback.createTime === editCreateTime &&
          sameRetainedMetadata(previousWire, readback.wire)
        ) {
          actual = readback.scene;
          if (expectedWeather)
            actualWeather = client.weatherFingerprint(readback.wire.scene_trigger);
        }
      } else {
        const readback = await client.readback(
          plan.homeId,
          sceneId,
          plan.kind,
          Boolean(expectedWeather),
        );
        actual = readback.scene;
        actualWeather = readback.weatherFingerprint;
      }
    }
  } catch {
    // A lost readback never authorizes a second submission.
  }
  if (
    !actual ||
    actual.name !== plan.name ||
    actual.enabled !== plan.enabled ||
    expectedWeather !== actualWeather
  ) {
    throw new NotConfirmedError(
      'App definition or enable state could not be confirmed; inspect the selected home before retrying',
      {
        ...domain,
        ...target,
        sceneId,
        snapshot,
        submitted,
      },
    );
  }
  const actualDefinition = actual.definition;
  const definitionConfirmed = Object.entries(expectedDefinition).every(([key, expected]) => {
    if (key === 'scene_trigger')
      return matchingDefinition(
        normalizeAppTriggerGroup(expected),
        normalizeAppTriggerGroup(actualDefinition[key]),
      );
    const matches =
      key === 'scene_action' || key === 'scene_else_action'
        ? matchingActionGroup
        : matchingDefinition;
    return matches(expected, actualDefinition[key]);
  });
  if (plan.edit && !definitionConfirmed)
    throw new NotConfirmedError(
      'App edit definition could not be confirmed; inspect the exact ID before retrying',
      {
        ...domain,
        ...target,
        sceneId,
        snapshot,
        submitted,
      },
    );
  return {
    ...target,
    sceneId: actual.id,
    enabled: plan.enabled,
    snapshot,
    submitted,
    definitionConfirmed,
    status: 'readback' as const,
    runtimeVerified: false,
  };
}

type IdentityChange = { operation: 'rename'; name: string } | { operation: 'delete' };

export function assertRenameDefinition(wire: JsonObject) {
  assertPreservableAppWire(wire);
  const triggers = asObject(decodeSection(wire.scene_trigger))?.triggers;
  const actions = asObject(decodeSection(wire.scene_action))?.actions;
  for (const items of [triggers, actions]) {
    if (
      !Array.isArray(items) ||
      !items.length ||
      !items.every((item) => {
        const card = asObject(item);
        return card && Object.keys(card).length > 0;
      })
    )
      throw new SchemaError(
        'App automation definition is incomplete; cannot rename safely',
        domain,
      );
  }
}

async function reviewIdentityChange(
  client: AppAutomationClient,
  homeId: string,
  sceneId: string,
  input: IdentityChange,
) {
  // Capture only the operation and its scalar arguments before the first await.
  const change: IdentityChange =
    input.operation === 'rename'
      ? { operation: 'rename', name: input.name }
      : { operation: input.operation };
  if (change.operation !== 'rename' && change.operation !== 'delete')
    invalid('Unknown App automation operation');
  if (
    change.operation === 'rename' &&
    (typeof change.name !== 'string' ||
      !change.name ||
      change.name.length > 100 ||
      change.name.trim() !== change.name ||
      /\p{Cc}/u.test(change.name))
  )
    invalid(
      'App automation name must be 1–100 characters without surrounding whitespace or control characters',
    );
  const current = await requireAppAutomation(
    client,
    homeId,
    sceneId,
    change.operation === 'delete',
  );
  const { revision, referencedBy, scene } = current;
  if (change.operation === 'rename' && change.name !== scene.name) {
    assertRenameDefinition(current.wire);
    if (
      (await client.list(homeId)).some(
        (entry) => entry.id !== sceneId && entry.name === change.name,
      )
    )
      invalid('A scene already has this name in the selected home');
  }
  const plan = {
    change,
    homeId,
    sceneId,
    revision,
    before: scene,
    referencedBy,
    planId: factualHash([homeId, sceneId, revision, change]),
  };
  return { current, plan };
}

export async function prepareAppAutomationIdentity(
  client: AppAutomationClient,
  homeId: string,
  id: string,
  change: IdentityChange,
) {
  return (await reviewIdentityChange(client, homeId, id, change)).plan;
}

type AppAutomationIdentityPlan = Awaited<ReturnType<typeof prepareAppAutomationIdentity>>;

export function appAutomationIdentityPreview(plan: AppAutomationIdentityPlan) {
  return {
    ...plan.change,
    homeId: plan.homeId,
    sceneId: plan.sceneId,
    planId: plan.planId,
    before: plan.before,
    referencedBy: plan.referencedBy,
    status: 'preview' as const,
  };
}

export async function applyAppAutomationIdentity(
  client: AppAutomationClient,
  preview: AppAutomationIdentityPlan,
  reviewedPlanId: string,
  prewrite: Prewrite,
) {
  if (preview.planId !== reviewedPlanId)
    invalid('App automation plan changed; review another dry run');
  const { current, plan } = await reviewIdentityChange(
    client,
    preview.homeId,
    preview.sceneId,
    preview.change,
  );
  if (plan.planId !== reviewedPlanId) invalid('App automation changed; review another dry run');
  const { homeId, sceneId, change } = plan;
  const target = { homeId, sceneId, name: current.scene.name };
  if (change.operation === 'rename' && current.scene.name === change.name)
    return {
      ...target,
      enabled: current.enabled,
      changed: false,
      snapshot: null,
      status: 'readback' as const,
    };
  const home = await client.home(homeId);
  const renameBody =
    change.operation === 'rename'
      ? updatedAppAutomationBody(current.wire, home, sceneId, current.enabled, {
          name: change.name,
        })
      : undefined;
  const snapshot = await prewrite({
    operation: `app.automation.${change.operation}`,
    target,
    request: appAutomationIdentityPreview(plan),
    before: current.scene,
  });
  if (change.operation === 'delete') {
    try {
      const raw = await client.transport.request(
        `${APP_SCENE_SERVICE}Delete`,
        { app_version: 14, scene_id: sceneId, home_id: homeId, owner_uid: home.uid },
        { mutation: true },
      );
      const ack = AppSceneDeleteAck.safeParse(raw);
      if (ack.success && ack.data === false)
        throw new GatewayError('Mi Home rejected App automation deletion', domain);
    } catch (error) {
      if (!(error instanceof NotConfirmedError)) throw error;
    }
  } else {
    if (!renameBody) invalid('App rename definition is unavailable');
    await submitAppEdit(client, renameBody, sceneId, { ...domain, ...target, snapshot });
  }
  try {
    const actual = await client.automationForMutation(homeId, sceneId);
    if (change.operation === 'delete' && !actual)
      return { ...target, deleted: true, snapshot, status: 'readback' as const };
    if (
      change.operation === 'rename' &&
      actual?.scene.name === change.name &&
      actual.enabled === current.enabled &&
      actual.createTime === current.createTime &&
      actual.privateDefinition === current.privateDefinition &&
      sameRetainedMetadata(current.wire, actual.wire)
    )
      return {
        ...target,
        name: change.name,
        enabled: actual.enabled,
        changed: true,
        definitionConfirmed: true,
        snapshot,
        status: 'readback' as const,
      };
  } catch {
    // A readback problem cannot authorize a retry of the mutation.
  }
  throw new NotConfirmedError(
    'App automation change could not be confirmed; inspect the exact ID before retrying',
    {
      ...domain,
      ...target,
      snapshot,
      operation: change.operation,
    },
  );
}

export async function setAppAutomationEnabled(
  client: AppAutomationClient,
  homeId: string,
  sceneId: string,
  enabled: boolean,
  prewrite: Prewrite,
) {
  const home = await client.home(homeId);
  const before = await client.automationStateForWrite(homeId, sceneId);
  if (!before) throw new NotFoundError('App automation was not found in the selected home', domain);
  if (before.enabled === enabled)
    return {
      homeId,
      sceneId,
      enabled,
      changed: false,
      snapshot: null,
      ...(before.execution && { execution: before.execution }),
    };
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
  const actual = await client.automationStateForWrite(homeId, sceneId).catch(() => undefined);
  if (actual?.enabled !== enabled)
    throw new NotConfirmedError('App automation state was not confirmed after submission', {
      ...domain,
      ...target,
      snapshot,
    });
  return {
    ...target,
    enabled,
    changed: true,
    snapshot,
    ...(actual.execution && { execution: actual.execution }),
  };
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
