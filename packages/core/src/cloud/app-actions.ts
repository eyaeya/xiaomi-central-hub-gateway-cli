// SPDX-License-Identifier: GPL-3.0-or-later
import {
  APP_CATEGORY_COMMANDS,
  APP_CATEGORY_SUB_COMMANDS,
  AppAutomationTogglePayload,
  AppCategoryPayload,
  AppLoopMember,
  AppLoopPayload,
} from '../schemas/cloud-app.js';
import { APP_SCENE_INTEGER_IDS, parseCloudJson } from './crypto.js';

export type JsonObject = Record<string, unknown>;

export function asObject(value: unknown): JsonObject | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonObject)
    : undefined;
}

export function decodeSection(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trimStart();
  if (trimmed === 'null' || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    if (value.length > 128 * 1024) throw new Error('section too large');
    return parseCloudJson(value, APP_SCENE_INTEGER_IDS);
  }
  return value;
}

export function wireDeviceId(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value;
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value);
}

const string = (value: unknown) => (typeof value === 'string' ? value : undefined);
const number = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const categoryCommands = new Set<string>(APP_CATEGORY_COMMANDS);
const categorySubCommands = new Set<string>(APP_CATEGORY_SUB_COMMANDS);
export const APP_CATEGORY_TYPE = 4;
export const APP_AUTOMATION_TOGGLE_TYPE = 3;
export const APP_LOOP_TYPE = 101;
export const APP_NOTIFY_TYPE = 1;

export function isAppLoopHead(raw: unknown): boolean {
  const type = asObject(raw)?.type;
  return type === APP_LOOP_TYPE || type === String(APP_LOOP_TYPE);
}

// The service may normalize the action envelope and caption independently of the toggle.
export function appAutomationToggleFields(raw: unknown) {
  const action = asObject(raw);
  if (
    action?.type !== APP_AUTOMATION_TOGGLE_TYPE &&
    action?.type !== String(APP_AUTOMATION_TOGGLE_TYPE)
  )
    return;
  const payload = asObject(action.payload_json);
  const parsed = AppAutomationTogglePayload.safeParse({
    scene_id: payload?.scene_id,
    enable: payload?.enable,
    delay_time: payload?.delay_time,
  });
  return parsed.success ? parsed.data : undefined;
}

export function appCategoryFields(raw: unknown) {
  const action = asObject(raw);
  if (action?.type !== APP_CATEGORY_TYPE && action?.type !== String(APP_CATEGORY_TYPE)) return;
  const payload = asObject(action.payload_json);
  if (payload?.command !== 'special_command') return;
  const parsed = AppCategoryPayload.shape.value.safeParse(payload.value);
  if (!parsed.success) return;
  const value = parsed.data;
  return {
    delay_time: number(payload.delay_time),
    command_type: value.command_type,
    room_id: value.room_id,
    filter_dids: value.filter_dids ?? [],
    sub_command_list: value.sub_command_list ?? [],
    value_json: value.value_json,
    value_type: value.value_type,
  };
}

export function decodeAppAction(raw: unknown, issues?: Set<string>) {
  const action = asObject(raw);
  if (!action) return;
  const payload = asObject(decodeSection(action.payload_json ?? action.payload));
  if (!payload) return;
  const wireType = action.type;
  const kindId =
    typeof wireType === 'number' || typeof wireType === 'string' ? String(wireType) : '';
  const name = string(action.name);
  const delaySeconds = number(payload.delay_time);
  const member = AppLoopMember.safeParse({ cycle_id: payload.cycle_id });
  const loopMemberOf = member.success ? member.data.cycle_id : undefined;
  switch (kindId) {
    case '0': {
      const outerDid = wireDeviceId(payload.did);
      const value = decodeSection(payload.value);
      const nestedDid = wireDeviceId(asObject(value)?.did);
      const writtenDids =
        payload.command === 'set_properties' && Array.isArray(value)
          ? value.slice(0, 256).flatMap((entry) => {
              const write = asObject(entry);
              const did = wireDeviceId(write?.did);
              return did && Number.isSafeInteger(write?.siid) && Number.isSafeInteger(write?.piid)
                ? [did]
                : [];
            })
          : [];
      if (Array.isArray(value) && value.length > 256) issues?.add('device-action-target-limit');
      const did = outerDid ?? nestedDid ?? writtenDids[0];
      if (!did || (Object.hasOwn(payload, 'cycle_id') && loopMemberOf === undefined)) return;
      const targetDids = [...new Set([did, ...writtenDids])];
      const protocol = action.protocol_type;
      const dialect =
        protocol === 1 || protocol === '1'
          ? ('vendor' as const)
          : protocol === 2 || protocol === '2'
            ? ('miot' as const)
            : undefined;
      return {
        kind: 'device' as const,
        summary: {
          kind: 'device' as const,
          did,
          ...(targetDids.length > 1 && { targetDids }),
          command: string(payload.command),
          dialect,
          delaySeconds,
          name,
        },
        payload,
        loopMemberOf,
      };
    }
    case String(APP_NOTIFY_TYPE):
      if (delaySeconds === undefined) return;
      return {
        kind: 'notify' as const,
        summary: {
          kind: 'notify' as const,
          title: string(payload.title),
          desc: string(payload.desc),
          delaySeconds,
        },
        loopMemberOf,
      };
    case '2': {
      const sceneId = wireDeviceId(payload.scene_id ?? action.scene_id);
      if (!sceneId) return;
      return {
        kind: 'manual-scene' as const,
        summary: { kind: 'manual-scene' as const, sceneId, name, delaySeconds },
        loopMemberOf,
      };
    }
    case String(APP_AUTOMATION_TOGGLE_TYPE): {
      const parsed = AppAutomationTogglePayload.safeParse(payload);
      if (!parsed.success) return;
      return {
        kind: 'automation-toggle' as const,
        summary: {
          kind: 'automation-toggle' as const,
          sceneId: parsed.data.scene_id,
          setEnabled: parsed.data.enable,
          name,
          delaySeconds,
        },
        loopMemberOf,
      };
    }
    case String(APP_CATEGORY_TYPE): {
      const parsed = AppCategoryPayload.safeParse(payload);
      if (!parsed.success) return;
      const value = parsed.data.value;
      const subCommands = value.sub_command_list?.map((item) => ({
        commandType: item.sub_command_type,
        value: item.value_json,
        valueType: item.value_type,
        ...(!categorySubCommands.has(item.sub_command_type) && { unverified: true }),
      }));
      return {
        kind: 'category' as const,
        summary: {
          kind: 'category' as const,
          commandType: value.command_type,
          roomId: value.room_id,
          filterDids: value.filter_dids,
          subCommands,
          value: value.value_json,
          valueType: value.value_type,
          delaySeconds,
          ...(!categoryCommands.has(value.command_type) && { unverified: true }),
        },
        loopMemberOf,
      };
    }
    case String(APP_LOOP_TYPE): {
      if (Object.hasOwn(action, 'actions') || Object.hasOwn(payload, 'actions')) {
        issues?.add('nested-loop-unsupported');
        return;
      }
      const parsed = AppLoopPayload.safeParse(payload);
      if (!parsed.success) return;
      const { cycle_id, cycle_num, interval, delay_time } = parsed.data;
      const unverified =
        (cycle_num !== -1 && (cycle_num < 1 || cycle_num > 20)) ||
        interval < 1 ||
        interval > 1439 ||
        delay_time !== 0;
      return {
        kind: 'loop' as const,
        summary: {
          kind: 'loop' as const,
          cycleId: cycle_id,
          count: cycle_num,
          intervalMinutes: interval,
          ...(delay_time !== 0 && { delaySeconds: delay_time }),
          ...(unverified && { unverified: true }),
        },
      };
    }
  }
}

type DecodedAction = NonNullable<ReturnType<typeof decodeAppAction>>;
type ActionSummary = DecodedAction['summary'];
type LoopSummary = Extract<ActionSummary, { kind: 'loop' }>;
type DeviceSummary = Extract<ActionSummary, { kind: 'device' }>;
export type AppStructuredAction =
  | Exclude<ActionSummary, LoopSummary>
  | (LoopSummary & { actions: DeviceSummary[] })
  | { kind: 'unknown'; wireType?: string | number };

export function describeAppActions(raw: unknown, issues: Set<string>): AppStructuredAction[] {
  const entries = list(asObject(raw)?.actions).map((action) => {
    try {
      return { action, decoded: decodeAppAction(action, issues) };
    } catch {
      return { action, decoded: undefined };
    }
  });
  const loops = new Map<number, DeviceSummary[]>();
  const duplicates = new Set<number>();
  for (const { decoded } of entries) {
    if (decoded?.kind !== 'loop') continue;
    const id = decoded.summary.cycleId;
    if (loops.has(id)) duplicates.add(id);
    else loops.set(id, []);
  }
  if (duplicates.size) issues.add('duplicate-loop-id');
  return entries.flatMap(({ action, decoded }): AppStructuredAction[] => {
    const type = asObject(action)?.type;
    const wireType = string(type) ?? number(type);
    const unknown = {
      kind: 'unknown' as const,
      ...(wireType !== undefined && { wireType }),
    };
    if (!decoded) {
      issues.add('unrecognized-action');
      return [unknown];
    }
    if (decoded.kind === 'loop') {
      const id = decoded.summary.cycleId;
      return duplicates.has(id)
        ? [unknown]
        : [{ ...decoded.summary, actions: loops.get(id) ?? [] }];
    }
    const parent = decoded.loopMemberOf;
    if (parent === undefined) return [decoded.summary];
    const members = loops.get(parent);
    if (!members || duplicates.has(parent)) issues.add('orphan-loop-member');
    else if (decoded.kind !== 'device') issues.add('unsupported-loop-member');
    else {
      members.push(decoded.summary);
      return [];
    }
    return [unknown];
  });
}

const locationKeys = [
  'src',
  'key',
  'type',
  'order',
  'from',
  'sc_id',
  'protocol_type',
  'value_type',
] as const;

function deviceSource(input: JsonObject, key: string) {
  const extra = asObject(decodeSection(input.extra_json));
  if (
    input.protocol_type === 3 ||
    input.protocol_type === '3' ||
    extra?.type === 'perception' ||
    string(extra?.did)?.startsWith('athena.')
  )
    return 'perception';
  return input.protocol_type === 1 ||
    input.protocol_type === '1' ||
    !/^(?:event|prop)\.(?:.*\.)?\d+\.\d+$/.test(key)
    ? 'device-vendor'
    : 'device';
}

interface DecodedTrigger {
  source:
    | ReturnType<typeof deviceSource>
    | 'timer'
    | 'manual'
    | 'voice'
    | 'weather'
    | 'location'
    | 'unknown';
  definition: JsonObject;
  redacted?: string[];
}

export function decodeAppTrigger(raw: unknown): DecodedTrigger | undefined {
  const input = asObject(raw);
  if (!input) return;
  const key = string(input.key) ?? '';
  switch (input.src) {
    case 'device':
      return { source: deviceSource(input, key), definition: input };
    case 'timer':
      return { source: 'timer' as const, definition: input };
    case 'user':
      return { source: 'manual' as const, definition: input };
    case 'voice':
      return { source: 'voice' as const, definition: input };
    case 'cloud': {
      const extra = asObject(decodeSection(input.extra_json));
      const value = asObject(decodeSection(input.value_json));
      return {
        source: 'weather' as const,
        definition: {
          ...input,
          extra: undefined,
          device_name: undefined,
          value: undefined,
          ...(value && { value_json: { min: number(value.min), max: number(value.max) } }),
          extra_json: {
            offset: number(extra?.offset),
            wday: Array.isArray(extra?.wday)
              ? extra.wday
                  .slice(0, 7)
                  .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
              : undefined,
            filter: string(extra?.filter),
          },
        },
        redacted: ['address'],
      };
    }
    case 'location':
      return {
        source: 'location' as const,
        definition: {
          ...Object.fromEntries(locationKeys.map((field) => [field, input[field]])),
        },
        redacted: ['location'],
      };
    default:
      return { source: 'unknown' as const, definition: input };
  }
}

function holidayFilter(value: unknown) {
  switch (value) {
    case 'cn_workday':
      return 'statutory-workday';
    case 'cn_freeday':
      return 'statutory-holiday';
    default:
      return undefined;
  }
}

export function describeAppTrigger(raw: unknown) {
  const decoded = decodeAppTrigger(raw);
  if (!decoded) return { source: 'unknown' as const };
  const { source, definition } = decoded;
  const key = string(definition.key);
  const extra = asObject(definition.extra_json);
  const filter = string(extra?.filter);
  switch (source) {
    case 'voice':
      return {
        source,
        key,
        aliases: list(asObject(extra?.voice_alias)?.alias).flatMap((text) =>
          typeof text === 'string' ? [text] : [],
        ),
      };
    case 'weather': {
      const value = asObject(definition.value_json);
      const min = number(value?.min);
      const max = number(value?.max);
      return {
        source,
        key,
        weather: key?.replace(/^cloud\./, ''),
        direction:
          min !== undefined && max === undefined
            ? 'rises-to'
            : max !== undefined && min === undefined
              ? 'falls-to'
              : undefined,
        threshold: min ?? max,
        weekdays: Array.isArray(extra?.wday) ? extra.wday : undefined,
        filter,
        holiday: holidayFilter(filter),
        redacted: ['address'],
      };
    }
    case 'location': {
      const event =
        key === 'location.enter_fence'
          ? 'enter'
          : key === 'location.leave_fence'
            ? 'leave'
            : undefined;
      return { source, event, redacted: ['location'], ...(!event && { key, unverified: true }) };
    }
    case 'timer':
      return {
        source,
        key,
        cron: string(definition.value_json ?? definition.value),
        filter,
        holiday: holidayFilter(filter),
      };
    case 'perception': {
      const event = key === 'event.2.1.1' ? 'arrive' : key === 'event.2.2.1' ? 'leave' : undefined;
      return { source, key, event, redacted: ['account'], ...(!event && { unverified: true }) };
    }
    default:
      return { source, key, durationSeconds: number(definition.duration) };
  }
}
