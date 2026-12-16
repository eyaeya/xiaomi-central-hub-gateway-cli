import { AppSceneDeleteAck } from '../schemas/cloud-app.js';
// SPDX-License-Identifier: GPL-3.0-or-later
// Manual display and preset fields based on ZZX-Cui/zzx-mijia-app-cli.
import { AppPatch } from '../schemas/household.js';
import { GatewayError, NotConfirmedError } from '../transport/errors.js';
import {
  appAutomationToggleFields,
  asObject,
  decodeSection,
  isAppLoopHead,
} from './app-actions.js';
import { normalizeAppTriggerGroup } from './app-extra.js';
import { groupAppLoopActions } from './app-loops.js';
import {
  assertRenameDefinition,
  prepareAppScene,
  projectSceneDefinition,
  sameRetainedMetadata,
  submitAppEdit,
  updatedAppAutomationBody,
} from './app-write.js';
import {
  APP_SCENE_SERVICE,
  type AppAutomationClient,
  type JsonObject,
  canonicalAppValue,
  factualHash,
} from './app.js';
import {
  type SaveAudit,
  confirmPlan,
  prepareControl,
  preserveReadbackAuth,
  reject,
  runControls,
} from './household.js';

const icons = {
  home: 'b_home',
  door: 'e_door',
  lighton: 'q_lighton',
  lightoff: 't_lightoff',
  sun: 'v_sun',
  moon: 'p_moon',
  night: 's_moonover',
  video: 'x_video',
  rice: 'j_rice',
  music: 'i_music',
  book: 'ze_book',
  curtain: 'w_curtainclose',
  clouds: 'za_clouds',
  time: 'r_time',
  device: 'h_device',
  batch: 'a_batch',
  automation: 'm_automation',
  default: '',
};
function iconUrl(key: keyof typeof icons) {
  return key === 'default'
    ? ''
    : `https://cnbj1.fds.api.xiaomi.com/scenetemplate/user_scene/${icons[key]}.png`;
}
function object(raw: unknown) {
  return asObject(decodeSection(raw)) ?? reject('Unrecognized App section');
}
function list(raw: unknown) {
  if (!Array.isArray(raw) || raw.length > 256) reject('Invalid or oversized App group');
  return raw.map((item) => object(item));
}
function manual(wire: JsonObject) {
  const triggers = list(object(wire.scene_trigger).triggers);
  const trigger = triggers[0];
  if (triggers.length !== 1 || trigger?.src !== 'user' || trigger.key !== 'user.click')
    reject('Expected a manual scene');
  const extra = object(trigger.extra_json || {});
  const voice = object(extra.voice_alias || { use_title: 1 });
  return { trigger, extra, voice };
}
function manualMetadata(wire: JsonObject) {
  const { edit_from: _edit, ...rest } = wire;
  return rest;
}
export function sameSceneMetadata(
  kind: 'manual' | 'automation',
  submitted: JsonObject,
  saved: JsonObject,
) {
  return kind === 'manual'
    ? sameRetainedMetadata(manualMetadata(submitted), manualMetadata(saved))
    : sameRetainedMetadata(submitted, saved);
}
function settings(wire: JsonObject) {
  const { voice } = manual(wire);
  const aliases = voice.alias ?? [];
  const rooms = wire.common_used_roomIds ?? [];
  if (
    !Array.isArray(aliases) ||
    !aliases.every((v) => typeof v === 'string') ||
    !Array.isArray(rooms) ||
    !rooms.every((v) => /^\d+$/.test(String(v)))
  )
    reject('Unsupported scene settings');
  return {
    wholeHome: wire.common_use === true,
    roomIds: rooms.map(String).sort(),
    aliases,
    enablePush: wire.enable_push === true,
    icon:
      (Object.keys(icons) as (keyof typeof icons)[]).find(
        (k) => iconUrl(k) === (wire.icon_url ?? ''),
      ) ?? null,
  };
}
export async function manualSettings(api: AppAutomationClient, homeId: string, id: string) {
  const current = await api.automationForMutation(homeId, id, true, 'manual');
  if (!current) reject('Manual scene not found');
  return { settings: settings(current.wire), referencedBy: current.referencedBy };
}
const sections = [
  'scene_trigger',
  'scene_condition',
  'scene_action',
  'scene_else_action',
  'timewindow',
];
function decoded(wire: JsonObject) {
  return Object.fromEntries(
    sections.map((k) => [k, canonicalAppValue(decodeSection(wire[k] || null), true)]),
  );
}
// Comparison may decode JSON. Writes preserve the original wire representation.
export function restoreEncoding(original: unknown, next: unknown, level = 0): unknown {
  if (level > 32) reject('Definition too deep');
  if (typeof original === 'string' && typeof next !== 'string' && next != null) {
    const value = decodeSection(original);
    if (typeof value === 'object' && value !== null) {
      if (
        factualHash(canonicalAppValue(value, true)) === factualHash(canonicalAppValue(next, true))
      )
        return original;
      return JSON.stringify(restoreEncoding(value, next, level + 1));
    }
  }
  if (Array.isArray(next))
    return next.map((v, i) =>
      restoreEncoding(Array.isArray(original) ? original[i] : undefined, v, level + 1),
    );
  if (asObject(next))
    return Object.fromEntries(
      Object.entries(next as JsonObject).map(([k, v]) => [
        k,
        restoreEncoding(asObject(original)?.[k], v, level + 1),
      ]),
    );
  return next;
}
function unchangedSections(original: JsonObject, body: JsonObject, actual: JsonObject) {
  return sections.every((k) => {
    const hash = (w: JsonObject) => factualHash(canonicalAppValue(decodeSection(w[k] || null)));
    return hash(original) !== hash(body) || hash(original) === hash(actual);
  });
}
export function restoreSections(original: JsonObject, body: JsonObject) {
  for (const k of sections) {
    const source = original[k];
    if (source === undefined && body[k] === null) continue;
    if (
      factualHash(canonicalAppValue(decodeSection(source || null), true)) ===
      factualHash(canonicalAppValue(body[k] ?? null, true))
    )
      body[k] = source;
    else body[k] = restoreEncoding(source, body[k]);
  }
  return body;
}
export function behaviorKey(wire: JsonObject, purpose: 'readback' | 'duplicates' = 'readback') {
  const def = decoded(wire);
  def.scene_trigger = normalizeAppTriggerGroup(def.scene_trigger);
  // C17: native App and CLI encode any-trigger with different flags.
  // Keep the submitted flag for readback, and never relax condition logic.
  const trigger = asObject(def.scene_trigger);
  if (purpose === 'duplicates' && trigger?.express === 0) trigger.express = 1;
  for (const [k, key] of [
    ['scene_trigger', 'triggers'],
    ['scene_condition', 'conditions'],
    ['scene_action', 'actions'],
    ['scene_else_action', 'actions'],
  ] as const) {
    if (!def[k]) continue;
    const group = object(def[k]);
    const entries = list(group[key]);
    if (!entries.length && (k === 'scene_condition' || k === 'scene_else_action')) {
      def[k] = null;
      continue;
    }
    for (const item of entries) {
      if (item.src === 'user' && item.key === 'user.click') {
        const extra = asObject(item.extra_json);
        const voice = asObject(extra?.voice_alias);
        if (voice) voice.alias = [];
      }
      if (key !== 'actions' && item.src === 'device') {
        const extra = asObject(item.extra_json);
        if (extra?.did != null) {
          const { device_name: _display, ...identity } = extra;
          item.extra_json = identity;
        }
      }
      item.name = undefined;
      item.order = undefined;
      if (item.protocol_type === 2) item.id = undefined;
      const toggle = appAutomationToggleFields(item);
      if (toggle) item.payload_json = toggle;
      const payload = asObject(item.payload_json);
      if (payload) {
        const { device_name: _name, uid: _uid, ...stable } = payload;
        item.payload_json = stable;
      }
    }
    if (key === 'actions' && entries.some(isAppLoopHead))
      group[key] = groupAppLoopActions(entries) ?? reject('Unknown loop layout');
  }
  if (!def.scene_trigger || !def.scene_action) reject('Missing definition');
  return factualHash(canonicalAppValue(def));
}
type Kind = 'manual' | 'automation';
export async function duplicateScenes(
  api: AppAutomationClient,
  homeId: string,
  kind: Kind,
  body: JsonObject,
  exclude?: string,
) {
  const key = behaviorKey(body, 'duplicates');
  const duplicates = [] as { id: string; name: string; reason: string; enabled?: boolean }[];
  const unverified: string[] = [];
  await api.compareScenes(homeId, (scene, wire) => {
    if (scene.id === exclude) return;
    let reason = '';
    if (scene.name.trim().normalize() === String(body.name).trim().normalize()) reason = 'name';
    else if (scene.kind === kind) {
      try {
        if (!wire || wire.name !== scene.name) throw Error();
        if (behaviorKey(wire, 'duplicates') === key) reason = 'behavior';
      } catch {
        unverified.push(scene.id);
      }
    }
    if (reason) duplicates.push({ ...scene, reason });
  });
  return { duplicates, unverified };
}
type Apply = { id: string; save: SaveAudit };
export async function sceneOperation(
  api: AppAutomationClient,
  homeId: string,
  kind: Kind,
  id: string,
  actor: string,
  verb: 'copy' | 'patch' | 'delete',
  input: unknown,
  apply?: Apply,
  allowLoop = false,
) {
  const current = await api.automationForMutation(homeId, id, true, kind);
  if (!current) reject('No scene in selected home and category');
  const { wire, scene, revision, referencedBy } = current;
  const home = await api.home(homeId);
  const copy = verb === 'copy';
  const del = verb === 'delete';
  const base = { homeId, kind, id, verb, referencedBy, before: scene };
  if (del) {
    if (kind !== 'manual') reject('Use automation delete');
    const plan = { ...base, planId: factualHash([verb, revision]) };
    if (!apply) return { ...plan, status: 'preview' };
    confirmPlan(plan.planId, apply.id);
    const snapshot = await apply.save({
      operation: 'scene.delete',
      target: { homeId, id },
      before: scene,
      request: plan,
    });
    try {
      const raw = await api.transport.request(
        `${APP_SCENE_SERVICE}Delete`,
        { app_version: 14, scene_id: id, home_id: homeId, owner_uid: home.uid },
        { mutation: true },
      );
      const ack = AppSceneDeleteAck.safeParse(raw);
      if (ack.success && ack.data === false)
        throw new GatewayError('Scene deletion rejected', { domain: 'cloud' });
    } catch (e) {
      if (!(e instanceof NotConfirmedError)) throw e;
    }
    try {
      if (!(await api.automationForMutation(homeId, id, false, kind)))
        return { homeId, id, deleted: true, snapshot, status: 'readback' };
    } catch (e) {
      preserveReadbackAuth(e, { snapshot, sceneId: id });
    }
    throw new NotConfirmedError('Inspect exact scene before retrying deletion', {
      domain: 'cloud',
      snapshot,
    });
  }
  const parsed = AppPatch.safeParse(input);
  if (!parsed.success) reject('Invalid scene patch; inspect fields and action indices');
  const p = parsed.data;
  if (copy && !p.name) reject('Provide a distinct copy name');
  if (
    kind === 'manual' &&
    (p.timer ||
      p.trigger ||
      p.conditions ||
      p.activeWindow !== undefined ||
      p.elseActions !== undefined)
  )
    reject('Manual scenes cannot take automation inputs');
  if (kind === 'automation' && p.settings) reject('Display settings are for manual scenes');
  assertRenameDefinition(wire);
  const body: JsonObject = updatedAppAutomationBody(
    wire,
    home,
    copy ? '0' : id,
    copy ? false : current.enabled,
    { name: p.name ?? scene.name, ...decoded(wire) },
  );
  if (copy) {
    for (const k of ['create_time', 'update_time', 'timespan']) delete body[k];
    Object.assign(body, {
      uid: actor,
      scene_version: 0,
      parent_usId: '0',
      scene_id_v1: '0',
      sub_usIds: [],
    });
  }
  if (kind === 'manual') {
    const s = p.settings;
    Object.assign(body, { app_version: 19, edit_from: 1, value_format: 1 });
    if (s?.roomIds) {
      if (
        !(await api.devices.roomAssignmentsComplete(homeId, s.roomIds)) ||
        s.roomIds.some(
          (r) => r === homeId || home.roomlist?.filter((room) => room.id === r).length !== 1,
        )
      )
        reject('Invalid scene room selection');
      body.common_used_roomIds = [...new Set(s.roomIds)].sort();
    }
    if (s?.wholeHome !== undefined) body.common_use = s.wholeHome;
    if (s?.enablePush !== undefined) body.enable_push = s.enablePush;
    if (s?.icon) body.icon_url = iconUrl(s.icon);
    if (s?.aliases) {
      const { trigger, extra, voice } = manual(body);
      const aliases = s.aliases.map((a) => a.replace(/^小爱同学[，,、。！!\s]*/u, '').trim());
      if (aliases.some((a) => !a)) reject('Empty alias');
      trigger.extra_json = { ...extra, voice_alias: { ...voice, alias: [...new Set(aliases)] } };
    }
  }
  if (p.timer) {
    const clock = list(object(body.scene_trigger).triggers)[p.timer.index];
    if (
      !clock ||
      clock.src !== 'timer' ||
      clock.key !== 'timer.crontab' ||
      typeof clock.value_json !== 'string' ||
      !/^0 \d{1,2} \d{1,2} \* \* [0-6,*]+ \*$/.test(clock.value_json)
    )
      reject('Select one supported daily timer');
    const [hour, minute] = p.timer.at.split(':').map(Number);
    clock.value_json = clock.value_json.replace(/^0 \d+ \d+ /, `0 ${minute} ${hour} `);
  }
  const encodingSource = { ...wire };
  // New groups use the compiler wire format, never the old card at that position.
  for (const [k, value] of Object.entries({
    scene_action: p.actions,
    scene_trigger: p.trigger,
    scene_condition: p.conditions,
    scene_else_action: p.elseActions,
    timewindow: p.activeWindow,
  })) {
    if (value !== undefined) encodingSource[k] = undefined;
  }
  const impacts: JsonObject[] = [];
  const compile = async (actions: unknown, fields: JsonObject = {}, branch = 'then') => {
    const built = await prepareAppScene(
      api,
      homeId,
      kind,
      {
        name: body.name,
        actions,
        ...(kind === 'automation' && { trigger: { type: 'daily', at: '00:00' } }),
        ...fields,
      },
      actor,
      { allowUnboundedLoop: allowLoop },
    );
    if (
      !copy &&
      (built.referencedScenes.some((s) => s.id === id || referencedBy.some((d) => d.id === s.id)) ||
        built.automationToggles?.some((t) => t.id === id))
    )
      reject('Scene cannot target itself');
    impacts.push({
      branch,
      categoryActions: built.categoryActions?.map((x) => ({ ...x, branch })),
      referencedScenes: built.referencedScenes,
      automationToggles: built.automationToggles?.map((x) => ({ ...x, branch })),
      loopActions: built.loopActions,
    });
    return built;
  };
  const evidence: string[] = [];
  if (p.actions || p.trigger || p.conditions || p.elseActions || p.activeWindow) {
    const zones = new Set(
      list(object(body.scene_trigger).triggers)
        .map((t) => asObject(t.extra_json)?.time_zone)
        .filter((v) => typeof v === 'string'),
    );
    const original = asObject(body.timewindow)?.time_zone;
    if (typeof original === 'string') zones.add(original);
    if (!p.timeZone && zones.size > 1 && (p.trigger || p.activeWindow))
      reject('Specify timeZone when existing clocks differ');
    const compiled = await compile(p.actions ?? [{ notify: { text: 'preview' } }], {
      trigger: p.trigger ?? (kind === 'automation' ? { type: 'daily', at: '00:00' } : undefined),
      conditions: p.conditions,
      conditionMode:
        p.conditionMode ??
        (p.conditions?.length && asObject(body.scene_condition)?.express === 1 ? 'any' : undefined),
      activeWindow: p.activeWindow ?? undefined,
      timeZone: p.timeZone ?? [...zones][0],
    });
    evidence.push(compiled.planId);
    if (p.actions) body.scene_action = compiled.body.scene_action;
    if (p.trigger) body.scene_trigger = compiled.body.scene_trigger;
    if (p.conditions) body.scene_condition = compiled.body.scene_condition;
    if (p.activeWindow) body.timewindow = compiled.body.timewindow;
  }
  if (p.activeWindow === null) body.timewindow = null;
  if (p.elseActions === null) body.scene_else_action = null;
  if (p.elseActions) {
    const compiled = await compile(p.elseActions, {}, 'else');
    evidence.push(compiled.planId);
    body.scene_else_action = compiled.body.scene_action;
  }
  if (
    body.scene_else_action &&
    list(object(body.scene_else_action).actions).length &&
    !list(object(body.scene_condition).conditions).length
  )
    reject('Else actions require conditions');
  if (p.actionEdits) {
    const group = object(body.scene_action);
    const actions = list(group.actions);
    const originalGroup = object(wire.scene_action);
    const originalActions = list(originalGroup.actions);
    const originals = new Map(actions.map((a, i) => [a, originalActions[i]]));
    if (actions.some((a) => isAppLoopHead(a) || asObject(a.payload_json)?.cycle_id !== undefined))
      reject('Replace the entire action group to edit loop members');
    for (const edit of p.actionEdits) {
      const at = edit.index;
      const item = actions[at];
      if (!item && (edit.op !== 'insert' || at !== actions.length))
        reject('Action index outside list');
      if (edit.op === 'remove') actions.splice(at, 1);
      else if (edit.op === 'move') {
        if (edit.to >= actions.length || !item) reject('Invalid destination');
        actions.splice(at, 1);
        actions.splice(edit.to, 0, item);
      } else if (edit.op === 'delay' && item) {
        const payload = object(item.payload_json);
        if (typeof payload.delay_time !== 'number') reject('Unknown delay format');
        payload.delay_time = edit.seconds;
      } else if ('action' in edit) {
        const compiled = await compile([edit.action]);
        evidence.push(compiled.planId);
        const inserted = list(object(compiled.body.scene_action).actions);
        if (inserted.length !== 1 || !inserted[0] || isAppLoopHead(inserted[0]))
          reject('Cannot splice a loop');
        actions.splice(at, edit.op === 'insert' ? 0 : 1, inserted[0]);
      }
    }
    if (!actions.length || actions.length > 256) reject('Action group must contain 1–256 items');
    group.actions = actions.map((a, i) => ({ ...a, order: i + 1 }));
    const reordered = { ...originalGroup, actions: actions.map((a) => originals.get(a) ?? a) };
    encodingSource.scene_action =
      typeof wire.scene_action === 'string' ? JSON.stringify(reordered) : reordered;
  }
  if (
    copy &&
    !allowLoop &&
    list(object(body.scene_action).actions).some(
      (a) => isAppLoopHead(a) && object(a.payload_json).cycle_num === -1,
    )
  )
    reject('Confirm unbounded loop before copying');
  const projection = projectSceneDefinition(body);
  const review = {
    ...base,
    impacts,
    name: body.name,
    enabled: body.enable,
    definition: projection,
    ...(kind === 'manual' && { settings: settings(body) }),
  };
  const planId = factualHash([revision, verb, p, evidence, allowLoop, homeId, id, kind, impacts]);
  if (!apply) return { ...review, status: 'preview', planId };
  confirmPlan(planId, apply.id);
  if ((await api.list(homeId)).some((s) => (copy || s.id !== id) && s.name === body.name))
    reject('Name already exists');
  if ((await api.automationForMutation(homeId, id, true, kind))?.revision !== revision)
    reject('Source changed before saving');
  const snapshot = await apply.save({
    operation: `${kind}.${verb}`,
    target: { homeId, id },
    before: scene,
    request: review,
  });
  const ack = await submitAppEdit(
    api,
    restoreSections(encodingSource, { ...body }),
    copy ? undefined : id,
    {
      domain: 'cloud',
      snapshot,
    },
  );
  let resultId = ack.sceneId;
  try {
    if (copy && !resultId) {
      const candidates = (await api.list(homeId)).filter(
        (s) => s.kind === kind && s.name === body.name,
      );
      if (candidates.length === 1) resultId = candidates[0]?.id;
    }
    if (resultId && (!copy || resultId !== id)) {
      const actual = await api.automationForMutation(homeId, resultId, false, kind);
      if (
        actual &&
        actual.scene.name === body.name &&
        actual.enabled === body.enable &&
        (copy || current.createTime === actual.createTime) &&
        sameSceneMetadata(kind, body, actual.wire) &&
        behaviorKey(body) === behaviorKey(actual.wire) &&
        unchangedSections(wire, body, actual.wire) &&
        (kind !== 'manual' || factualHash(settings(body)) === factualHash(settings(actual.wire)))
      )
        return {
          homeId,
          id: resultId,
          kind,
          name: body.name,
          enabled: actual.enabled,
          status: 'readback',
          snapshot,
          definitionConfirmed: true,
        };
    }
  } catch (e) {
    preserveReadbackAuth(e, { snapshot, sceneId: resultId });
  }
  throw new NotConfirmedError('Inspect scene and definition before another write', {
    domain: 'cloud',
    snapshot,
    sceneId: resultId,
  });
}

export async function partialScene(
  api: AppAutomationClient,
  homeId: string,
  id: string,
  did: string,
  apply?: Apply,
) {
  const current = await api.automationForMutation(homeId, id, false, 'manual');
  if (!current) reject('Manual scene not found');
  manual(current.wire);
  if (did.startsWith('group.') || (await api.devices.resolveDevice({ did, homeId })).groupMembers)
    reject('Choose a single physical device');
  const actions = list(object(current.wire.scene_action).actions);
  const controls = [];
  const skipped: number[] = [];
  for (const [index, a] of actions.entries()) {
    if (a.type !== 0 || a.protocol_type !== 2) {
      skipped.push(index);
      continue;
    }
    const payload = asObject(decodeSection(a.payload_json));
    if (
      payload?.command !== 'set_properties' ||
      payload.did !== did ||
      payload.delay_time !== 0 ||
      payload.cycle_id !== undefined ||
      a.device_group_id ||
      a.group_id
    ) {
      skipped.push(index);
      continue;
    }
    const writes = list(payload.value);
    if (!writes.length || writes.some((w) => w.did !== did)) {
      skipped.push(index);
      continue;
    }
    for (const w of writes) {
      if (controls.length >= 32) reject('Too many partial actions');
      const plan = await prepareControl(api, homeId, did, `${w.siid}.${w.piid}`, w.value);
      controls.push(plan);
    }
  }
  const planId = factualHash([current.revision, did, controls, skipped]);
  if (!apply) return { homeId, id, did, controls, skipped, planId, status: 'preview' };
  confirmPlan(planId, apply.id);
  if (!controls.length) reject('No independent changes to execute');
  if ((await api.automationForMutation(homeId, id, false, 'manual'))?.revision !== current.revision)
    reject('Scene changed before execution');
  return runControls(api, controls, apply.save);
}
