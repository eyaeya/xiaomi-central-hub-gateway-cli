// SPDX-License-Identifier: GPL-3.0-or-later
import { createHash } from 'node:crypto';
import {
  AppHistory,
  type AppHistoryEntry,
  AppSceneDetails,
  AppSceneList,
} from '../schemas/cloud-app.js';
import { ConfigError, NotFoundError, SchemaError, XggError } from '../transport/errors.js';
import { CloudClient } from './resources.js';
import type { CloudTransport } from './transport.js';

export const APP_SCENE_SERVICE = '/appgateway/miot/appsceneservice/AppSceneService/';
export const APP_SCENE_VERSION = 20;
export const APP_HISTORY_DEVICES = 20;
const domain = { domain: 'cloud' } as const;
export type JsonObject = Record<string, unknown>;
export function asObject(value: unknown): JsonObject | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonObject)
    : undefined;
}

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
]);

function decodeSection(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trimStart();
  if (trimmed === 'null' || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    if (value.length > 128 * 1024) throw new Error('section too large');
    return JSON.parse(value);
  }
  return value;
}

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
    if (value.length > 256) issues.add('definition-item-limit');
    return value.slice(0, 256).map((item) => projectBehavior(item, issues, depth + 1));
  }
  const raw = asObject(value);
  if (!raw) return null;
  const result: JsonObject = {};
  for (const key of visibleKeys) {
    if (!Object.hasOwn(raw, key)) continue;
    try {
      const field = key.endsWith('_json') ? decodeSection(raw[key]) : raw[key];
      result[key] = projectBehavior(field, issues, depth + 1);
    } catch {
      issues.add('unknown-nested-definition');
    }
  }
  return result;
}

function wireDeviceId(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value;
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value);
}

function collectDeviceReferences(value: unknown, ids: Set<string>): void {
  const pending = [value];
  while (pending.length) {
    const entry = pending.pop();
    if (Array.isArray(entry)) {
      for (const item of entry) pending.push(item);
      continue;
    }
    for (const [key, child] of Object.entries(asObject(entry) ?? {})) {
      if (key === 'did' || key === 'device_id' || key === 'deviceId') {
        const did = wireDeviceId(child);
        if (did) ids.add(did);
      }
      pending.push(key.endsWith('_json') ? decodeSection(child) : child);
    }
  }
}

function actionsIn(definition: JsonObject): JsonObject[] {
  return [definition.scene_action, definition.scene_else_action].flatMap((section) => {
    const actions = asObject(section)?.actions;
    return Array.isArray(actions)
      ? actions.flatMap((raw) => {
          const action = asObject(raw);
          return action ? [action] : [];
        })
      : [];
  });
}

export interface AppSceneView extends AppSceneSummary {
  definition: JsonObject;
  deviceIds: string[];
  referencedDeviceIds: string[];
  issues: string[];
  references: {
    id: string;
    status: 'resolved' | 'missing' | 'cycle' | 'limit';
    name?: string;
    deviceIds?: string[];
  }[];
}

export interface AppManualSceneReview {
  id: string;
  name: string;
  definition: JsonObject;
  definitionFingerprint: string;
}

function canonicalSection(value: unknown, depth = 0): unknown {
  if (depth > 32) throw new ConfigError('App manual scene definition is too deeply nested', domain);
  if (Array.isArray(value)) return value.map((item) => canonicalSection(item, depth + 1));
  const row = asObject(value);
  if (!row) return value;
  return Object.fromEntries(
    Object.keys(row)
      .sort()
      .map((key) => [
        key,
        canonicalSection(key.endsWith('_json') ? decodeSection(row[key]) : row[key], depth + 1),
      ]),
  );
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
  details: Map<string, ReturnType<typeof AppSceneDetails.parse>[number]>;
  issues: string[];
};

export class AppAutomationClient {
  readonly devices: CloudClient;

  constructor(readonly transport: CloudTransport) {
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

  private async index(homeId: string): Promise<SceneIndex> {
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
    const rows = appParse(AppSceneDetails, raw, 'scene detail list');
    const details: SceneIndex['details'] = new Map();
    const byId = new Map(scenes.map((scene) => [scene.id, scene]));
    const issues: string[] = [];
    for (const row of rows) {
      if (row.home_id != null && row.home_id !== homeId) continue;
      if (!byId.has(row.scene_id)) {
        if (!issues.length) issues.push('detail-without-list-category');
        continue;
      }
      if (details.has(row.scene_id)) throw new SchemaError('Duplicate scene definition', domain);
      details.set(row.scene_id, row);
    }
    return { scenes, byId, details, issues };
  }

  private describe(scene: AppSceneSummary, index: SceneIndex): AppSceneView {
    const candidates = index.byId;
    const issues = new Set(index.issues);
    const deviceIds = new Set<string>();
    const referencedDeviceIds = new Set<string>();
    const references: AppSceneView['references'] = [];
    const analyzed = new Map<string, string[]>();
    const walk = (id: string, ancestors: ReadonlySet<string>): JsonObject => {
      const row = index.details.get(id);
      const definition: JsonObject = {};
      if (!row) {
        issues.add('definition-unavailable');
        return definition;
      }
      const next = new Set([...ancestors, id]);
      const localDevices = new Set<string>();
      for (const key of sectionKeys) {
        if (row[key] == null || row[key] === '') continue;
        try {
          const section = decodeSection(row[key]);
          if (section !== null && !asObject(section)) throw new Error('Invalid section');
          collectDeviceReferences(section, referencedDeviceIds);
          for (const group of [asObject(section)?.triggers, asObject(section)?.conditions]) {
            if (!Array.isArray(group)) continue;
            for (const input of group) {
              if (asObject(input)?.src !== 'device') continue;
              const refs = new Set<string>();
              collectDeviceReferences(input, refs);
              if (!refs.size) issues.add('unresolved-device-input');
            }
          }
          definition[key] = projectBehavior(section, issues);
        } catch {
          issues.add(`unrecognized-${key}`);
        }
      }
      for (const action of actionsIn(definition)) {
        const payload = asObject(action.payload_json);
        const did = payload?.did ?? asObject(payload?.value)?.did;
        const referenceId = payload?.scene_id ?? action.scene_id;
        if (action.type === 2 || action.type === '2') {
          const target =
            typeof referenceId === 'string' || typeof referenceId === 'number'
              ? String(referenceId)
              : '';
          if (references.length >= 256) {
            issues.add('scene-reference-limit');
            continue;
          }
          const ref = candidates.get(target);
          if (next.has(target)) {
            references.push({ id: target, status: 'cycle' });
            continue;
          }
          if (ref?.kind !== 'manual' || !index.details.has(target)) {
            references.push({ id: target, status: 'missing' });
            continue;
          }
          if (next.size >= 16) {
            references.push({ id: target, status: 'limit' });
            continue;
          }
          if (!analyzed.has(target)) walk(target, next);
          const devices = analyzed.get(target) ?? [];
          for (const device of devices) localDevices.add(device);
          references.push({ id: target, status: 'resolved', name: ref.name, deviceIds: devices });
        } else if (typeof did === 'string' || typeof did === 'number') {
          localDevices.add(String(did));
        } else if (
          (action.type !== 1 && action.type !== '1') ||
          !Number.isFinite(payload?.delay_time)
        ) {
          issues.add('unrecognized-action');
        }
      }
      analyzed.set(id, [...localDevices]);
      for (const did of localDevices) deviceIds.add(did);
      return definition;
    };
    const definition = walk(scene.id, new Set());
    const enabled = index.details.get(scene.id)?.enable ?? scene.enabled;
    return {
      ...scene,
      ...(enabled !== undefined && { enabled }),
      definition,
      deviceIds: [...deviceIds],
      referencedDeviceIds: [...referencedDeviceIds],
      issues: [...issues],
      references,
    };
  }

  async view(homeId: string, id: string, kind?: AppSceneKind) {
    const index = await this.index(homeId);
    const scene = index.scenes.find((item) => item.id === id && (!kind || item.kind === kind));
    if (!scene)
      throw new NotFoundError('App scene was not found in this home and category', domain);
    return this.describe(scene, index);
  }

  async views(homeId: string) {
    const index = await this.index(homeId);
    return index.scenes.map((scene) => this.describe(scene, index));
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
      for (const ref of view.references) dependencyIds.add(ref.id);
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
        const payload = asObject(decode(action.payload_json ?? action.payload));
        if (!payload) throw incomplete();
        if (action.type === 1 || action.type === '1') {
          if (!Number.isFinite(payload.delay_time)) throw incomplete();
          continue;
        }
        if (action.type === 2 || action.type === '2') {
          const id = wireDeviceId(payload.scene_id ?? action.scene_id);
          if (!id || index.byId.get(id)?.kind !== 'manual') throw incomplete();
          continue;
        }
        if (
          (action.type !== 0 && action.type !== '0') ||
          typeof payload.command !== 'string' ||
          !payload.command ||
          !Object.hasOwn(payload, 'value')
        )
          throw incomplete();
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
        if (did !== target.did || !/(?:^|\.)action$/.test(payload.command)) continue;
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
    const deviceIds = [...new Set(input.deviceIds ?? allowed)];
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
    const batchKeys = new Set(batches.map((batch) => JSON.stringify(batch.deviceIds)));
    if (
      input.resume &&
      (new Set(input.resume.map((batch) => JSON.stringify(batch.deviceIds))).size !==
        input.resume.length ||
        input.resume.some(
          (batch) =>
            !batchKeys.has(JSON.stringify(batch.deviceIds)) ||
            !Number.isSafeInteger(batch.cursor) ||
            batch.cursor < since ||
            batch.cursor > until,
        ))
    ) {
      throw new ConfigError(
        'App history continuation does not match the requested device batches and window',
        domain,
      );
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
    for (const { deviceIds: batch, cursor: start } of input.resume ?? batches) {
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
        if (!rows.length) break;
        const seen = new Set<string>();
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
            if (
              !gaps.some(
                (gap) =>
                  gap.reason === 'indistinguishable-records' &&
                  gap.cursor === cursor &&
                  gap.deviceIds === batch,
              )
            ) {
              gaps.push({ reason: 'indistinguishable-records', deviceIds: batch, cursor });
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
