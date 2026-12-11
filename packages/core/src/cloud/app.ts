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
  issues: string[];
  references: {
    id: string;
    status: 'resolved' | 'missing' | 'cycle' | 'limit';
    name?: string;
    deviceIds?: string[];
  }[];
}

type AppHistoryRow = ReturnType<typeof AppHistoryEntry.parse>;
export type AppHistoryRecord = AppHistoryRow & { fingerprint: string };
/** Legacy history may round the ID before it reaches xgg. Name + numeric
 * projection is a diagnostic lead, never a join to a rule definition. */
export function isPossibleAppHistoryMatch(
  record: Pick<AppHistoryRecord, 'userSceneId' | 'name'>,
  scene: { id: string; name: string },
): boolean {
  const projection = Number(scene.id);
  return (
    record.userSceneId !== scene.id &&
    record.name === scene.name &&
    /^[0-9]+$/.test(scene.id) &&
    /^[0-9]+$/.test(record.userSceneId) &&
    Number.isFinite(projection) &&
    !Number.isSafeInteger(projection) &&
    Number(record.userSceneId) === projection
  );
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
        } else {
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

  async history(input: {
    homeId: string;
    deviceIds?: string[];
    since: number;
    until: number;
    maxPages?: number;
    sceneId?: string;
    sceneName?: string;
  }): Promise<AppHistoryResult> {
    const { homeId, since, until, sceneId, sceneName, maxPages = 10 } = input;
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
    const gaps: AppHistoryGap[] = [];
    const records = new Map<string, AppHistoryRecord>();
    const limit = 50;
    let retainedBytes = 0;
    let allocationLimit = false;
    for (let offset = 0; offset < deviceIds.length; offset += APP_HISTORY_DEVICES) {
      const batch = deviceIds.slice(offset, offset + APP_HISTORY_DEVICES);
      let cursor = until;
      if (allocationLimit) {
        gaps.push({ reason: 'history-size-limit', deviceIds: batch, cursor });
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
          break;
        }
        if (!rows.length) break;
        const seen = new Set<string>();
        if (rows.some((record) => record.time > cursor)) {
          gaps.push({ reason: 'timestamp-outside-page', deviceIds: batch, cursor });
        }
        for (const record of rows) {
          if (
            record.homeId !== homeId ||
            record.time < since ||
            record.time > cursor ||
            (sceneId !== undefined &&
              record.userSceneId !== sceneId &&
              (sceneName === undefined ||
                !isPossibleAppHistoryMatch(record, { id: sceneId, name: sceneName })))
          )
            continue;
          const fingerprint = factualHash(record);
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
            break;
          }
          records.set(fingerprint, { ...record, fingerprint });
        }
        if (allocationLimit) break;
        const oldest = Math.min(...rows.map((record) => record.time));
        if (rows.length < limit || oldest < since) break;
        if (page === maxPages) {
          gaps.push({ reason: 'page-limit', deviceIds: batch, cursor: oldest });
        } else if (oldest >= cursor) {
          gaps.push({ reason: 'saturated-boundary-second', deviceIds: batch, cursor });
          if (cursor === since) break;
          cursor--;
        } else {
          cursor = oldest;
        }
      }
    }
    const chronological = [...records.values()].sort((a, b) => a.time - b.time);
    const candidates =
      sceneId === undefined ? [] : chronological.filter((record) => record.userSceneId !== sceneId);
    return {
      homeId,
      deviceIds,
      since,
      until,
      records:
        sceneId === undefined
          ? chronological
          : chronological.filter((record) => record.userSceneId === sceneId),
      ...(candidates.length && { unmatchedCandidates: candidates }),
      gaps,
    };
  }
}
