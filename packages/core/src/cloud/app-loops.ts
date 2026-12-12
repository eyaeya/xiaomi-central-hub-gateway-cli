// SPDX-License-Identifier: GPL-3.0-or-later
import { type AppLoopInput, AppLoopPayload } from '../schemas/cloud-app.js';
import {
  APP_LOOP_TYPE,
  type JsonObject,
  asObject,
  decodeAppAction,
  isAppLoopHead,
} from './app-actions.js';
import type { wireAppAction } from './app-cards.js';

export function wireAppLoop(
  { count, intervalMinutes }: AppLoopInput['loop'],
  cycleId: number,
  order: number,
  sourceCycleId: number,
) {
  return {
    group_id: 0,
    id: 0,
    order,
    type: APP_LOOP_TYPE,
    name: '',
    payload: '',
    payload_json: {
      cycle_id: cycleId,
      cycle_num: count,
      delay_time: 0,
      interval: intervalMinutes,
      source_cycle_id: sourceCycleId,
    },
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

export function reviewAppLoop(
  loop: AppLoopInput['loop'],
  cycleId: number,
  members: ReturnType<typeof wireAppAction>[],
) {
  const unbounded = loop.count === -1;
  return {
    cycleId,
    ...loop,
    unbounded,
    memberCount: members.length,
    members: members.map(({ name, payload_json }) => ({
      name,
      did: payload_json.did,
      deviceName: payload_json.device_name,
      delaySeconds: payload_json.delay_time,
    })),
    ...(unbounded && {
      stop: 'Stop an unbounded loop by disabling or deleting its App automation.',
    }),
  };
}
export type AppLoopReview = ReturnType<typeof reviewAppLoop>;

/** Source IDs are regenerated at preparation, so they must not change the reviewed plan. */
export function withoutAppLoopSourceIds(group: { mode: number; actions: JsonObject[] }) {
  return {
    ...group,
    actions: group.actions.map((action) => {
      const payload = asObject(action.payload_json);
      if (!isAppLoopHead(action) || !payload) return action;
      const { source_cycle_id: _sourceId, ...fields } = payload;
      return { ...action, payload_json: fields };
    }),
  };
}

const loopFields = AppLoopPayload.pick({
  cycle_id: true,
  cycle_num: true,
  interval: true,
  delay_time: true,
});
type LoopEntry = {
  kind: 'loop';
  fields: Pick<
    ReturnType<typeof AppLoopPayload.parse>,
    'cycle_id' | 'cycle_num' | 'interval' | 'delay_time'
  >;
  members: JsonObject[];
};
type ActionEntry = LoopEntry | { kind: 'action'; fields: JsonObject };

function withoutFlatOrder(action: JsonObject): JsonObject {
  // Standard device and scene action IDs may mirror their old flat position.
  const { order: _order, id, ...fields } = action;
  return action.protocol_type === 1 || action.protocol_type === '1' ? { ...fields, id } : fields;
}

export function groupAppLoopActions(actions: unknown[]): ActionEntry[] | undefined {
  const entries: ActionEntry[] = [];
  const loops = new Map<number, LoopEntry>();
  const members: { cycleId: number; action: JsonObject }[] = [];
  for (const raw of actions) {
    const action = asObject(raw);
    const payload = asObject(action?.payload_json);
    if (!action || !payload) return;
    if (isAppLoopHead(action)) {
      if (Object.hasOwn(action, 'actions') || Object.hasOwn(payload, 'actions')) return;
      const { source_cycle_id: _sourceId, ...header } = payload;
      const parsed = loopFields.safeParse(header);
      if (!parsed.success || loops.has(parsed.data.cycle_id)) return;
      const entry: LoopEntry = { kind: 'loop', fields: parsed.data, members: [] };
      loops.set(parsed.data.cycle_id, entry);
      entries.push(entry);
    } else if (Object.hasOwn(payload, 'cycle_id')) {
      const decoded = decodeAppAction(raw);
      if (decoded?.kind !== 'device' || decoded.loopMemberOf === undefined) return;
      members.push({ cycleId: decoded.loopMemberOf, action: withoutFlatOrder(action) });
    } else {
      entries.push({ kind: 'action', fields: withoutFlatOrder(action) });
    }
  }
  for (const { cycleId, action } of members) {
    const loop = loops.get(cycleId);
    if (!loop) return;
    loop.members.push(action);
  }
  return entries;
}
