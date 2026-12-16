// SPDX-License-Identifier: GPL-3.0-or-later
import { createHash, createHmac } from 'node:crypto';
import {
  APP_DEFINITION_ITEM_LIMIT,
  AppHistory,
  type AppHistoryEntry,
  type AppSceneDetail,
  AppSceneDetails,
  AppSceneList,
  AppSceneWriteDetails,
  AppWeatherLocation,
} from '../schemas/cloud-app.js';
import { ConfigError, NotFoundError, SchemaError, XggError } from '../transport/errors.js';
import {
  type AppStructuredAction,
  type JsonObject,
  asObject,
  decodeAppAction,
  decodeAppTrigger,
  decodeSection,
  describeAppActions,
  describeAppTrigger,
  wireDeviceId,
} from './app-actions.js';
import { CloudClient } from './resources.js';
import type { CloudTransport } from './transport.js';

export const APP_SCENE_SERVICE = '/appgateway/miot/appsceneservice/AppSceneService/';
export const APP_SCENE_VERSION = 20;
export const APP_HISTORY_DEVICES = 20;
const domain = { domain: 'cloud' } as const;
export { type JsonObject, asObject } from './app-actions.js';

export function factualHash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

type Schema<T> = { safeParse(raw: unknown): { success: true; data: T } | { success: false } };
export function appParse<T>(schema: Schema<T>, raw: unknown, label: string): T {
  const result = schema.safeParse(raw);
  if (!result.success) throw new SchemaError(`Unrecognized Mi Home ${label} response`, domain);
  return result.data;
}

export type AppSceneKind = 'manual' | 'automation' | 'voice';
export interface AppSceneSummary {
  homeId: string;
  id: string;
  name: string;
  kind: AppSceneKind;
  enabled?: boolean;
}

const sectionKeys = [
  'scene_trigger',
  'scene_condition',
  'scene_action',
  'scene_else_action',
  'timewindow',
] as const;
const visibleKeys = new Set([
  'express',
  'mode',
  'order',
  'type',
  'src',
  'key',
  'name',
  'id',
  'duration',
  'from',
  'value',
  'value_type',
  'value_operation',
  'protocol_type',
  'sc_id',
  'sa_id',
  'option_ids',
  'kid',
  'vid',
  'data_ver',
  'extra_json',
  'value_json',
  'payload_json',
  'group_id',
  'did',
  'device_name',
  'model',
  'sub_props',
  'attr',
  'min',
  'max',
  'siid',
  'piid',
  'eiid',
  'aiid',
  'in',
  'command',
  'delay_time',
  'scene_id',
  'time_zone',
  'to',
  'filter',
  'extra',
  'triggers',
  'conditions',
  'actions',
  'property',
  'operator',
  'triggerType',
  'cron',
  'from_type',
  'description',
  'prop_id',
  'param',
  'cycle_id',
  'cycle_num',
  'interval',
  'source_cycle_id',
  'enable',
  'title',
  'desc',
  'command_type',
  'room_id',
  'filter_dids',
  'sub_command_list',
  'sub_command_type',
  'voice_alias',
  'alias',
  'use_title',
  'wday',
  'offset',
]);

export function projectBehavior(value: unknown, issues: Set<string>, depth = 0): unknown {
  if (depth > 12) {
    issues.add('definition-depth-limit');
    return null;
  }
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    if (value.length > 4096) {
      issues.add('definition-text-limit');
      return null;
    }
    return value;
  }
  if (Array.isArray(value)) {
    if (value.length > APP_DEFINITION_ITEM_LIMIT) issues.add('definition-item-limit');
    return value
      .slice(0, APP_DEFINITION_ITEM_LIMIT)
      .map((item) => projectBehavior(item, issues, depth + 1));
  }
  const raw = asObject(value);
  if (!raw) return null;
  const result: JsonObject = {};
  if (Object.hasOwn(raw, 'uid') || Object.hasOwn(raw, 'device_uuid')) {
    result.redacted = ['identity'];
  }
  for (const key of visibleKeys) {
    const value = raw[key];
    if (!Object.hasOwn(raw, key) || value === undefined) continue;
    try {
      const field = key.endsWith('_json') ? decodeSection(value) : value;
      if (key === 'did' && typeof field === 'string' && field.startsWith('athena.')) {
        result.redacted = ['account'];
      } else if ((key === 'triggers' || key === 'conditions') && Array.isArray(field)) {
        if (field.length > APP_DEFINITION_ITEM_LIMIT) issues.add('definition-item-limit');
        result[key] = field.slice(0, APP_DEFINITION_ITEM_LIMIT).map((input) => {
          try {
            const trigger = decodeAppTrigger(input);
            if (!trigger) return null;
            const definition = projectBehavior(trigger.definition, issues, depth + 2);
            return trigger.redacted
              ? { ...asObject(definition), redacted: trigger.redacted }
              : definition;
          } catch {
            issues.add('unknown-nested-definition');
            return null;
          }
        });
      } else {
        result[key] = projectBehavior(field, issues, depth + 1);
      }
    } catch {
      issues.add('unknown-nested-definition');
    }
  }
  return result;
}

function collectDeviceReferences(value: unknown, ids: Set<string>): void {
  const pending = [value];
  while (pending.length) {
    const entry = pending.pop();
    if (Array.isArray(entry)) {
      for (const item of entry) pending.push(item);
      continue;
    }
    const row = asObject(entry);
    if (!row) continue;
    // The derived device sets participate in plan revisions, just like the wire definition.
    for (const key of Object.keys(row).sort()) {
      const child = row[key];
      if (key === 'did' || key === 'device_id' || key === 'deviceId') {
        const did = wireDeviceId(child);
        if (did) ids.add(did);
      }
      pending.push(key.endsWith('_json') ? decodeSection(child) : child);
    }
  }
}

function summarizeInputs(section: unknown, key: 'triggers' | 'conditions') {
  const items = asObject(section)?.[key];
  return Array.isArray(items) ? items.map(describeAppTrigger) : [];
}

export interface AppSceneView extends AppSceneSummary {
  definition: JsonObject;
  structure: {
    triggers: ReturnType<typeof describeAppTrigger>[];
    conditions: ReturnType<typeof describeAppTrigger>[];
    actions: AppStructuredAction[];
    elseActions: AppStructuredAction[];
  };
  execution?: {
    location: 'local' | 'cloud' | 'unmatched';
    executorDid: string | null;
    evidence: 'stored-metadata';
  };
  deviceIds: string[];
  referencedDeviceIds: string[];
  deviceUsage: {
    trigger: string[];
    condition: string[];
    action: string[];
    sceneAction: string[];
  };
  issues: string[];
  references: {
    id: string;
    status: 'resolved' | 'missing' | 'cycle' | 'limit';
    name?: string;
    operation?: 'enable' | 'disable';
    deviceIds?: string[];
  }[];
}

export interface AppManualSceneReview {
  id: string;
  name: string;
  definition: JsonObject;
  definitionFingerprint: string;
}

export function canonicalAppValue(value: unknown, decodeJson = false, depth = 0): unknown {
  if (depth > 32) throw new ConfigError('App definition is too deeply nested', domain);
  if (
    typeof value === 'number' &&
    (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))
  )
    throw new ConfigError(
      'App definition contains a number that cannot be compared safely',
      domain,
    );
  if (Array.isArray(value))
    return value.map((item) => canonicalAppValue(item, decodeJson, depth + 1));
  const row = asObject(value);
  if (!row) return value;
  return Object.fromEntries(
    Object.keys(row)
      .sort()
      .map((key) => [
        key,
        canonicalAppValue(
          decodeJson && key.endsWith('_json') ? decodeSection(row[key]) : row[key],
          decodeJson,
          depth + 1,
        ),
      ]),
  );
}

function canonicalSection(value: unknown) {
  return canonicalAppValue(value, true);
}

type AppHistoryRow = ReturnType<typeof AppHistoryEntry.parse>;
export type AppHistoryRecord = AppHistoryRow & { fingerprint: string };
type HistoryScene = Pick<AppSceneSummary, 'id' | 'name'>;

function unsafeSceneIdProjection(id: string): number | undefined {
  const number = Number(id);
  return /^[0-9]+$/.test(id) && Number.isFinite(number) && !Number.isSafeInteger(number)
    ? number
    : undefined;
}

/** Share the attribution policy across logs, diagnosis and durable studies. */
export function appHistoryAttributor(scenes: readonly HistoryScene[]) {
  const exact = new Map(scenes.map((scene) => [scene.id, scene]));
  const projected = new Map<number, HistoryScene[]>();
  for (const scene of scenes) {
    const value = unsafeSceneIdProjection(scene.id);
    if (value === undefined) continue;
    const group = projected.get(value) ?? [];
    group.push(scene);
    projected.set(value, group);
  }
  return (record: Pick<AppHistoryRecord, 'userSceneId' | 'name'>) => {
    const scene = exact.get(record.userSceneId);
    const projection = unsafeSceneIdProjection(record.userSceneId);
    if (projection === undefined) return { confirmedId: scene?.id, candidateIds: [] as string[] };
    const group = projected.get(projection) ?? [];
    return {
      confirmedId: undefined,
      candidateIds: group
        .filter((item) => item.id === record.userSceneId || item.name === record.name)
        .map((item) => item.id),
    };
  };
}

export interface AppHistoryCursor {
  deviceIds: string[];
  cursor: number;
}

export interface AppHistoryGap {
  reason: string;
  deviceIds: string[];
  cursor: number;
  code?: string;
}
export interface AppHistoryResult {
  homeId: string;
  deviceIds: string[];
  since: number;
  until: number;
  records: AppHistoryRecord[];
  unmatchedCandidates?: AppHistoryRecord[];
  continuations?: AppHistoryCursor[];
  gaps: AppHistoryGap[];
}

type SceneIndex = {
  scenes: AppSceneSummary[];
  byId: Map<string, AppSceneSummary>;
  details: Map<string, AppSceneDetail>;
  issues: string[];
  unlistedTarget: boolean;
};

function describeExecution(
  row: AppSceneDetail | undefined,
  enabled: boolean | undefined,
): AppSceneView['execution'] {
  if (!row) return;
  const evidence = 'stored-metadata';
  if (row.type === 1 || row.type === '1') {
    return { location: 'local', executorDid: row.local_dev || null, evidence };
  }
  if (row.type === 0 || row.type === '0') {
    // Equality is only a heuristic for a disabled rule that has never been matched.
    const unmatched =
      enabled === false && row.create_time != null && row.create_time === row.update_time;
    return { location: unmatched ? 'unmatched' : 'cloud', executorDid: null, evidence };
  }
}

export class AppAutomationClient {
  readonly devices: CloudClient;

  constructor(
    readonly transport: CloudTransport,
    private readonly options: { mutationKey?: string | undefined } = {},
  ) {
    this.devices = new CloudClient(transport);
  }

  async home(homeId: string) {
    const matches = (await this.devices.listHomes()).filter((home) => home.id === homeId);
    const [home] = matches;
    if (!home || matches.length !== 1) {
      throw new NotFoundError('Select an unambiguous home from xgg cloud home list', domain);
    }
    return home;
  }

  async list(homeId: string) {
    const home = await this.home(homeId);
    const response = appParse(
      AppSceneList,
      await this.transport.request(`${APP_SCENE_SERVICE}GetSimpleSceneList`, {
        app_version: APP_SCENE_VERSION,
        get_type: 2,
        home_id: home.id,
        owner_uid: home.uid,
      }),
      'scene list',
    );
    const groups = [
      ['manual', response.manual_scene_info_list],
      ['automation', response.auto_scene_info_list],
      ['voice', response.voice_scene_info_list],
    ] as const;
    const scenes: AppSceneSummary[] = [];
    const ids = new Set<string>();
    for (const [kind, rows] of groups) {
      for (const row of rows ?? []) {
        if ((row.home_id != null && row.home_id !== homeId) || ids.has(row.scene_id)) {
          throw new SchemaError('Unexpected scene identity in selected home', domain);
        }
        ids.add(row.scene_id);
        scenes.push({
          homeId,
          id: row.scene_id,
          name: row.name,
          kind,
          ...(row.enable != null && { enabled: row.enable }),
        });
      }
    }
    return scenes;
  }

  private async index(homeId: string, mutationId?: string): Promise<SceneIndex> {
    const home = await this.home(homeId);
    const [scenes, raw] = await Promise.all([
      this.list(homeId),
      this.transport.request(`${APP_SCENE_SERVICE}GetSceneList`, {
        app_version: APP_SCENE_VERSION,
        get_type: 2,
        home_id: home.id,
        owner_uid: home.uid,
      }),
    ]);
    const rows = appParse(
      mutationId ? AppSceneWriteDetails : AppSceneDetails,
      raw,
      'scene detail list',
    );
    const details: SceneIndex['details'] = new Map();
    const byId = new Map(scenes.map((scene) => [scene.id, scene]));
    const issues: string[] = [];
    let unlistedTarget = false;
    for (const row of rows) {
      if (row.home_id != null && row.home_id !== homeId) {
        if (row.scene_id === mutationId)
          throw new SchemaError('App automation detail identifies another home', domain);
        continue;
      }
      if (!byId.has(row.scene_id)) {
        if (!issues.length) issues.push('detail-without-list-category');
        if (row.scene_id === mutationId) unlistedTarget = true;
        continue;
      }
      if (details.has(row.scene_id)) throw new SchemaError('Duplicate scene definition', domain);
      details.set(row.scene_id, row);
    }
    return { scenes, byId, details, issues, unlistedTarget };
  }

  private describe(scene: AppSceneSummary, index: SceneIndex): AppSceneView {
    const issues = new Set(index.issues);
    const referencedDeviceIds = new Set<string>();
    const deviceUsage = {
      trigger: new Set<string>(),
      condition: new Set<string>(),
      action: new Set<string>(),
      sceneAction: new Set<string>(),
    };
    const references: AppSceneView['references'] = [];
    const analyzed = new Map<string, string[]>();
    const walk = (id: string, ancestors: ReadonlySet<string>) => {
      const row = index.details.get(id);
      const definition: JsonObject = {};
      if (!row) issues.add('definition-unavailable');
      const next = new Set([...ancestors, id]);
      const localDevices = new Set<string>();
      const isRoot = id === scene.id;
      const inspect = (group: unknown, role: 'trigger' | 'condition') => {
        if (!Array.isArray(group)) return;
        for (const input of group.slice(0, 256)) {
          const decoded = decodeAppTrigger(input);
          if (!decoded || (decoded.source !== 'device' && decoded.source !== 'device-vendor'))
            continue;
          const refs = new Set<string>();
          collectDeviceReferences(decoded.definition, refs);
          for (const did of refs) {
            if (did.startsWith('athena.')) continue;
            referencedDeviceIds.add(did);
            if (isRoot) deviceUsage[role].add(did);
          }
          if (!refs.size) issues.add('unresolved-device-input');
        }
      };
      for (const key of sectionKeys) {
        if (row?.[key] == null || row[key] === '') continue;
        try {
          const section = decodeSection(row[key]);
          const object = asObject(section);
          if (section !== null && !object) throw new Error('Invalid section');
          if (key === 'scene_trigger') inspect(object?.triggers, 'trigger');
          else if (key === 'scene_condition') inspect(object?.conditions, 'condition');
          else if (key === 'scene_action' || key === 'scene_else_action') {
            collectDeviceReferences(section, referencedDeviceIds);
          }
          definition[key] = projectBehavior(section, issues);
        } catch {
          issues.add(`unrecognized-${key}`);
        }
      }
      const actions = describeAppActions(definition.scene_action, issues);
      const elseActions = describeAppActions(definition.scene_else_action, issues);
      for (const action of [...actions, ...elseActions]) {
        if (action.kind === 'category') issues.add('category-scope-unresolved');
        const members =
          action.kind === 'loop' ? action.actions : action.kind === 'device' ? [action] : [];
        for (const member of members) {
          for (const did of member.targetDids ?? [member.did]) {
            localDevices.add(did);
            if (isRoot) deviceUsage.action.add(did);
          }
        }
        if (action.kind !== 'manual-scene' && action.kind !== 'automation-toggle') continue;
        if (references.length >= 256) {
          issues.add('scene-reference-limit');
          continue;
        }
        const target = action.sceneId;
        const ref = index.byId.get(target);
        if (action.kind === 'automation-toggle') {
          const operation = action.setEnabled ? 'enable' : 'disable';
          references.push(
            ref?.kind === 'automation'
              ? { id: target, operation, status: 'resolved', name: ref.name }
              : { id: target, operation, status: 'missing' },
          );
        } else if (next.has(target)) {
          references.push({ id: target, status: 'cycle' });
        } else if (ref?.kind !== 'manual' || !index.details.has(target)) {
          references.push({ id: target, status: 'missing' });
        } else if (next.size >= 16) {
          references.push({ id: target, status: 'limit' });
        } else {
          if (!analyzed.has(target)) walk(target, next);
          const devices = analyzed.get(target) ?? [];
          for (const device of devices) {
            localDevices.add(device);
            if (isRoot) deviceUsage.sceneAction.add(device);
          }
          references.push({ id: target, status: 'resolved', name: ref.name, deviceIds: devices });
        }
      }
      analyzed.set(id, [...localDevices]);
      return { definition, actions, elseActions };
    };
    const { definition, actions, elseActions } = walk(scene.id, new Set());
    const row = index.details.get(scene.id);
    const enabled = row?.enable ?? scene.enabled;
    const execution = describeExecution(row, enabled);
    return {
      ...scene,
      ...(enabled !== undefined && { enabled }),
      definition,
      structure: {
        triggers: summarizeInputs(definition.scene_trigger, 'triggers'),
        conditions: summarizeInputs(definition.scene_condition, 'conditions'),
        actions,
        elseActions,
      },
      ...(execution && { execution }),
      deviceIds: issues.has('category-scope-unresolved') ? [] : (analyzed.get(scene.id) ?? []),
      referencedDeviceIds: [...referencedDeviceIds].filter((did) => !did.startsWith('athena.')),
      deviceUsage: {
        trigger: [...deviceUsage.trigger],
        condition: [...deviceUsage.condition],
        action: [...deviceUsage.action],
        sceneAction: [...deviceUsage.sceneAction],
      },
      issues: [...issues],
      references,
    };
  }

  async view(homeId: string, id: string, kind?: AppSceneKind) {
    return (await this.readback(homeId, id, kind)).scene;
  }

  async readback(homeId: string, id: string, kind?: AppSceneKind, verifyWeather = false) {
    const index = await this.index(homeId);
    const scene = index.scenes.find((item) => item.id === id && (!kind || item.kind === kind));
    if (!scene)
      throw new NotFoundError('App scene was not found in this home and category', domain);
    return {
      scene: this.describe(scene, index),
      ...(verifyWeather && {
        weatherFingerprint: this.weatherFingerprint(index.details.get(id)?.scene_trigger),
      }),
    };
  }

  /** Compare private weather settings without adding them to the public projection. */
  weatherFingerprint(section: unknown): string | undefined {
    const group = asObject(decodeSection(section));
    if (!Array.isArray(group?.triggers)) return;
    const locations = group.triggers.flatMap((raw: unknown, index: number) => {
      const trigger = asObject(raw);
      if (trigger?.src !== 'cloud') return [];
      const extra = asObject(decodeSection(trigger.extra_json));
      const location = AppWeatherLocation.safeParse({
        address: extra?.address,
        latitude: extra?.latitude,
        longitude: extra?.longtitude,
      });
      if (!location.success)
        throw new SchemaError('App weather location could not be verified', domain);
      return [[index, location.data]];
    });
    if (!locations.length) return;
    if (!this.options.mutationKey)
      throw new ConfigError('App mutation verification key is unavailable', domain);
    return createHmac('sha256', this.options.mutationKey)
      .update(JSON.stringify(['app-weather-locations', locations]))
      .digest('hex');
  }

  async compareScenes(
    homeId: string,
    compare: (summary: AppSceneSummary, detail: JsonObject | undefined) => void,
  ) {
    const index = await this.index(homeId, 'compare');
    for (const scene of index.scenes) compare(scene, asObject(index.details.get(scene.id)));
  }
  async views(homeId: string) {
    const index = await this.index(homeId);
    return index.scenes.map((scene) => this.describe(scene, index));
  }

  private async automationWriteTarget(
    homeId: string,
    id: string,
    kind: 'manual' | 'automation' = 'automation',
  ) {
    if (!/^[1-9]\d{0,127}$/.test(id))
      throw new ConfigError('Provide the exact App automation ID as a decimal string', domain);
    const index = await this.index(homeId, id);
    const summary = index.byId.get(id);
    if (!summary) {
      if (index.unlistedTarget)
        throw new SchemaError('App automation list and detail disagree', domain);
      return;
    }
    if (summary.kind !== kind)
      throw new ConfigError('Target is not an App automation in the selected home', domain);
    const detail = index.details.get(id);
    if (!detail) throw new SchemaError('App automation details are not available', domain);
    if (
      detail.name !== summary.name ||
      (detail.enable != null && summary.enabled !== undefined && detail.enable !== summary.enabled)
    )
      throw new SchemaError('App automation list and detail disagree', domain);
    const scene = this.describe(summary, index);
    if (kind === 'manual' && scene.enabled === undefined) scene.enabled = false;
    if (scene.enabled === undefined)
      throw new SchemaError('Cannot determine App automation state', domain);
    const wire = asObject(detail);
    if (!wire) throw new SchemaError('App automation wire definition is unavailable', domain);
    return { detail, index, scene, wire, enabled: scene.enabled };
  }

  async automationStateForWrite(homeId: string, id: string) {
    return (await this.automationWriteTarget(homeId, id))?.scene;
  }

  /** Internal write evidence. The wire and its private comparison key must stay in memory. */
  async automationForMutation(
    homeId: string,
    id: string,
    includeDependents = false,
    kind: 'manual' | 'automation' = 'automation',
  ) {
    const record = await this.automationWriteTarget(homeId, id, kind);
    if (!record) return;
    const { detail, index, scene, wire, enabled } = record;
    if (!this.options.mutationKey)
      throw new ConfigError('App mutation verification key is unavailable', domain);
    let privateDefinition: string;
    let revisionWire: unknown;
    try {
      const metadata = { ...wire };
      for (const key of sectionKeys) delete metadata[key];
      privateDefinition = factualHash(
        sectionKeys.map((key) => canonicalSection(decodeSection(detail[key]))),
      );
      revisionWire = { metadata: canonicalAppValue(metadata), privateDefinition };
    } catch {
      throw new SchemaError('App automation wire definition cannot be compared', domain);
    }
    const referencedBy = includeDependents
      ? index.scenes.flatMap((other) => {
          if (other.id === id) return [];
          const view = this.describe(other, index);
          return view.references.some((ref) => ref.id === id)
            ? [{ id: other.id, name: other.name, kind: other.kind }]
            : [];
        })
      : [];
    referencedBy.sort((a, b) => a.id.localeCompare(b.id));
    return {
      scene,
      enabled,
      createTime: detail.create_time,
      // Bind even hidden fields without publicly exposing an unkeyed digest of private data.
      revision: createHmac('sha256', this.options.mutationKey)
        .update(
          JSON.stringify({ scene: canonicalAppValue(scene), wire: revisionWire, referencedBy }),
        )
        .digest('hex'),
      privateDefinition,
      referencedBy,
      wire,
    };
  }

  async reviewManualScenes(
    homeId: string,
    ids: readonly string[],
  ): Promise<AppManualSceneReview[]> {
    if (!ids.length) return [];
    const index = await this.index(homeId);
    const dependencyIds = new Set<string>();
    const incomplete = () =>
      new ConfigError(
        'Referenced manual scene definition is incomplete; view it before creating the scene',
        domain,
      );
    for (const id of new Set(ids)) {
      const scene = index.byId.get(id);
      if (!scene || scene.kind !== 'manual') {
        throw new ConfigError('Referenced manual scene does not belong to this home', domain);
      }
      const view = this.describe(scene, index);
      if (view.issues.length || view.references.some((ref) => ref.status !== 'resolved'))
        throw incomplete();
      dependencyIds.add(id);
      for (const ref of view.references) {
        if (!ref.operation) dependencyIds.add(ref.id);
      }
    }
    if (dependencyIds.size > 256) throw incomplete();
    return [...dependencyIds].sort().map((id) => {
      const scene = index.byId.get(id);
      const row = index.details.get(id);
      if (!scene || !row) throw incomplete();
      const issues = new Set<string>();
      const definition: JsonObject = {};
      const wire: JsonObject = {};
      for (const key of sectionKeys) {
        if (row[key] == null || row[key] === '') continue;
        try {
          const section = decodeSection(row[key]);
          wire[key] = canonicalSection(section);
          definition[key] = projectBehavior(section, issues);
        } catch {
          throw incomplete();
        }
      }
      const actions = asObject(definition.scene_action)?.actions;
      if (
        issues.size ||
        !Array.isArray(actions) ||
        !actions.length ||
        actions.some((action) => !asObject(action))
      ) {
        throw incomplete();
      }
      return { id, name: scene.name, definition, definitionFingerprint: factualHash(wire) };
    });
  }

  async assertBridgeSignalAvailable(
    homeId: string,
    signal: string,
    target: { did: string; siid: number; aiid: number; eiid: number },
  ): Promise<void> {
    const index = await this.index(homeId);
    const incomplete = () =>
      new ConfigError(
        'App scene definitions are incomplete; virtual signal reuse cannot be checked',
        domain,
      );
    const reused = () =>
      new ConfigError('An App rule already uses this virtual signal; choose a fresh one', domain);
    const decode = (value: unknown) => {
      try {
        return decodeSection(value);
      } catch {
        throw incomplete();
      }
    };
    const entriesOf = (section: unknown, key: string, required: boolean) => {
      const value = decode(section);
      if (!required && (value == null || value === '')) return [];
      const items = asObject(value)?.[key];
      if (!Array.isArray(items) || (required && items.length === 0)) throw incomplete();
      return items.map((item) => {
        const row = asObject(item);
        if (!row) throw incomplete();
        return row;
      });
    };
    if (index.issues.length) throw incomplete();
    for (const scene of index.scenes) {
      const row = index.details.get(scene.id);
      if (!row) throw incomplete();
      const inputs = [
        ...entriesOf(row.scene_trigger, 'triggers', scene.kind === 'automation'),
        ...entriesOf(row.scene_condition, 'conditions', false),
      ];
      for (const input of inputs) {
        if (
          typeof input.src !== 'string' ||
          !input.src ||
          typeof input.key !== 'string' ||
          !input.key
        )
          throw incomplete();
        if (input.src !== 'device') continue;
        const dids = new Set<string>();
        try {
          collectDeviceReferences(input, dids);
        } catch {
          throw incomplete();
        }
        if (!dids.size) throw incomplete();
        if (!dids.has(target.did) || !input.key.startsWith('event.')) continue;
        const event = /^event\.(?:.*\.)?(\d+)\.(\d+)$/.exec(input.key);
        if (!event) throw incomplete();
        if (Number(event[1]) !== target.siid || Number(event[2]) !== target.eiid) continue;
        const value = asObject(decode(input.value_json ?? input.value));
        const args = asObject(value?.sub_props)?.attr;
        if (
          !Array.isArray(args) ||
          !args.length ||
          args.some((arg) => typeof asObject(arg)?.value !== 'string')
        )
          throw incomplete();
        if (args.some((arg) => asObject(arg)?.value === signal)) throw reused();
      }
      for (const action of [
        ...entriesOf(row.scene_action, 'actions', true),
        ...entriesOf(row.scene_else_action, 'actions', false),
      ]) {
        let decoded: ReturnType<typeof decodeAppAction>;
        try {
          decoded = decodeAppAction(action);
        } catch {
          throw incomplete();
        }
        if (!decoded) throw incomplete();
        if (decoded.kind === 'manual-scene') {
          if (index.byId.get(decoded.summary.sceneId)?.kind !== 'manual') throw incomplete();
          continue;
        }
        if (decoded.kind !== 'device') continue;
        if (decoded.summary.dialect === 'vendor') continue;
        const { payload } = decoded;
        const { command } = decoded.summary;
        if (!command || !Object.hasOwn(payload, 'value')) throw incomplete();
        const value = asObject(decode(payload.value));
        const outerDid = wireDeviceId(payload.did);
        const innerDid = wireDeviceId(value?.did);
        if (
          outerDid &&
          innerDid &&
          outerDid !== innerDid &&
          (outerDid === target.did || innerDid === target.did)
        )
          throw incomplete();
        const did = outerDid ?? innerDid;
        if (!did) throw incomplete();
        if (did !== target.did || !/(?:^|\.)action$/.test(command)) continue;
        if (!Number.isSafeInteger(value?.siid) || !Number.isSafeInteger(value?.aiid))
          throw incomplete();
        if (value?.siid !== target.siid || value.aiid !== target.aiid) continue;
        const inputs = value.in;
        if (
          !Array.isArray(inputs) ||
          !inputs.length ||
          inputs.some((item) => typeof asObject(item)?.value !== 'string')
        )
          throw incomplete();
        if (inputs.some((item) => asObject(item)?.value === signal)) throw reused();
      }
    }
  }

  async history(input: {
    homeId: string;
    deviceIds?: string[];
    since: number;
    until: number;
    maxPages?: number;
    sceneId?: string;
    sceneName?: string;
    resume?: AppHistoryCursor[];
  }): Promise<AppHistoryResult> {
    const { homeId, since, until, sceneId, maxPages = 10 } = input;
    if (
      !Number.isSafeInteger(since) ||
      since < 0 ||
      !Number.isSafeInteger(until) ||
      until < since ||
      !Number.isSafeInteger(maxPages) ||
      maxPages < 1 ||
      maxPages > 50
    ) {
      throw new ConfigError('Invalid App log time window or page limit', domain);
    }
    const devices = await this.devices.listDevices(homeId);
    const allowed = new Set(devices.map((device) => device.did));
    const deviceIds = [...new Set(input.deviceIds ?? allowed)].sort();
    if (deviceIds.some((did) => !allowed.has(did)))
      throw new ConfigError('App log devices must belong to this home', domain);
    if (deviceIds.length > 300)
      throw new ConfigError('Select at most 300 devices for App logs', domain);
    const batches: AppHistoryCursor[] = [];
    for (let offset = 0; offset < deviceIds.length; offset += APP_HISTORY_DEVICES) {
      batches.push({
        deviceIds: deviceIds.slice(offset, offset + APP_HISTORY_DEVICES),
        cursor: until,
      });
    }
    if (input.resume) {
      const batchKeys = new Set(batches.map((batch) => JSON.stringify(batch.deviceIds)));
      const remaining = new Set(deviceIds);
      for (const { deviceIds: ids, cursor } of input.resume) {
        // A continuation covers a whole sorted batch or one device from an empty batch.
        if (
          (ids.length !== 1 && !batchKeys.has(JSON.stringify(ids))) ||
          !Number.isSafeInteger(cursor) ||
          cursor < since ||
          cursor > until ||
          !ids.every((id) => remaining.delete(id))
        ) {
          throw new ConfigError(
            'App history continuation must use disjoint sorted batches or individual devices in the requested scope and time window',
            domain,
          );
        }
      }
    }
    const attribute =
      sceneId === undefined ? undefined : appHistoryAttributor(await this.list(homeId));
    const gaps: AppHistoryGap[] = [];
    const continuations: AppHistoryCursor[] = [];
    const candidates = new Set<string>();
    const records = new Map<string, AppHistoryRecord>();
    const limit = 50;
    let retainedBytes = 0;
    let allocationLimit = false;
    const queue = [...(input.resume ?? batches)];
    for (const { deviceIds: batch, cursor: start } of queue) {
      let cursor = start;
      if (allocationLimit) {
        gaps.push({ reason: 'history-size-limit', deviceIds: batch, cursor });
        continuations.push({ deviceIds: batch, cursor });
        continue;
      }
      for (let page = 1; page <= maxPages; page++) {
        let rows: AppHistoryRow[];
        try {
          rows = appParse(
            AppHistory,
            await this.transport.request('/scene/history', {
              did: batch,
              command: 'history',
              timestamp: cursor,
              limit,
              combine: 1,
            }),
            'scene history',
          ).history;
        } catch (error) {
          if (!(error instanceof XggError)) throw error;
          gaps.push({ reason: 'page-failed', code: error.code, deviceIds: batch, cursor });
          continuations.push({ deviceIds: batch, cursor });
          break;
        }
        if (!rows.length) {
          // A successful empty first page can mask every other device in the batch.
          if (page === 1 && batch.length > 1) {
            for (const did of batch) queue.push({ deviceIds: [did], cursor });
          }
          break;
        }
        const seen = new Set<string>();
        let duplicateReported = false;
        if (rows.some((record) => record.time > cursor)) {
          gaps.push({ reason: 'timestamp-outside-page', deviceIds: batch, cursor });
        }
        for (const record of rows) {
          if (record.homeId !== homeId || record.time < since || record.time > cursor) continue;
          const identity = attribute?.(record);
          const candidate = sceneId !== undefined && identity?.candidateIds.includes(sceneId);
          if (sceneId !== undefined && identity?.confirmedId !== sceneId && !candidate) continue;
          const fingerprint = factualHash(record);
          if (candidate) candidates.add(fingerprint);
          if (seen.has(fingerprint)) {
            if (!duplicateReported) {
              gaps.push({ reason: 'indistinguishable-records', deviceIds: batch, cursor });
              duplicateReported = true;
            }
          }
          seen.add(fingerprint);
          if (records.has(fingerprint)) continue;
          retainedBytes += Buffer.byteLength(JSON.stringify(record));
          if (retainedBytes > 16 * 1024 * 1024 || records.size >= 10_000) {
            gaps.push({ reason: 'history-size-limit', deviceIds: batch, cursor });
            allocationLimit = true;
            continuations.push({ deviceIds: batch, cursor });
            break;
          }
          records.set(fingerprint, { ...record, fingerprint });
        }
        if (allocationLimit) break;
        const oldest = Math.min(...rows.map((record) => record.time));
        if (rows.length < limit || oldest < since) break;
        if (oldest >= cursor) {
          gaps.push({ reason: 'saturated-boundary-second', deviceIds: batch, cursor });
          if (cursor === since) break;
          cursor--;
        } else {
          cursor = oldest;
        }
        if (page === maxPages) {
          gaps.push({ reason: 'page-limit', deviceIds: batch, cursor });
          continuations.push({ deviceIds: batch, cursor });
        }
      }
    }
    const chronological = [...records.values()].sort((a, b) => a.time - b.time);
    return {
      homeId,
      deviceIds,
      since,
      until,
      records: chronological.filter((record) => !candidates.has(record.fingerprint)),
      ...(candidates.size && {
        unmatchedCandidates: chronological.filter((record) => candidates.has(record.fingerprint)),
      }),
      ...(continuations.length && { continuations }),
      gaps,
    };
  }
}
