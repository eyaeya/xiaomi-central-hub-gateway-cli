// SPDX-License-Identifier: GPL-3.0-or-later
import type { AppCategoryInput } from '../schemas/cloud-app.js';
import { ConfigError } from '../transport/errors.js';
import { APP_CATEGORY_TYPE } from './app-actions.js';
import { factualHash } from './app.js';
import type { CloudDeviceSummary } from './resources.js';

interface Room {
  id: string;
  name: string;
}

export function reviewAppCategory(
  { commandType, roomId }: Pick<AppCategoryInput, 'commandType' | 'roomId'>,
  rooms: readonly Room[],
  devices: readonly CloudDeviceSummary[],
  branch: 'then' | 'else',
  order: number,
) {
  const expectedRooms = roomId === undefined ? [] : rooms.filter((room) => room.id === roomId);
  const [room] = expectedRooms;
  if (roomId !== undefined && (!room || expectedRooms.length !== 1))
    throw new ConfigError('Category room must be an unambiguous room in the selected home', {
      domain: 'cloud',
    });
  const scope = room
    ? { kind: 'room' as const, roomId: room.id, name: room.name }
    : { kind: 'home' as const };
  const categoryType = commandType.startsWith('light-') ? 'light' : 'curtain';
  const prefix = `urn:miot-spec-v2:device:${categoryType}:`;
  const affectedDevices = devices
    .filter(
      (device) => device.spec_type?.startsWith(prefix) && (!room || device.room_id === room.id),
    )
    .map(({ did, name, isOnline, room_id }) => ({
      did,
      name,
      roomId: room_id ?? null,
      online: isOnline ?? null,
    }))
    .sort((left, right) => left.did.localeCompare(right.did));
  return { commandType, branch, order, scope, evidence: 'inferred' as const, affectedDevices };
}
export type AppCategoryReview = ReturnType<typeof reviewAppCategory>;

export function categoryScopeFingerprint(actions: readonly AppCategoryReview[]) {
  return factualHash(
    actions.map(({ affectedDevices, ...action }) => ({
      ...action,
      affectedDevices: affectedDevices.map(({ online: _online, ...device }) => device),
    })),
  );
}

export function wireAppCategory(
  category: AppCategoryInput,
  review: AppCategoryReview,
  delaySeconds: number,
) {
  const { commandType } = category;
  const scopeName = review.scope.kind === 'room' ? review.scope.name : '全屋';
  const light = commandType.startsWith('light-');
  const subCommands = commandType === 'light-open' ? (category.subCommands ?? []) : [];
  const color = subCommands.find((item) => item.commandType === 'light-color');
  const brightness = subCommands.find((item) => item.commandType === 'light-brightness');
  const labels =
    commandType === 'curtain-position'
      ? [`调节位置至${category.value}%`]
      : [commandType.endsWith('-close') ? '关闭' : '打开'];
  if (color) labels.push(`调至色温${color.value}K`);
  if (brightness) labels.push(`亮度${brightness.value}%`);
  const sub_command_list = [color, brightness].flatMap((item) =>
    item ? [{ sub_command_type: item.commandType, value_json: item.value, value_type: 1 }] : [],
  );
  return {
    group_id: 0,
    id: 0,
    order: review.order,
    type: APP_CATEGORY_TYPE,
    name: labels.join(','),
    payload: '',
    payload_json: {
      command: 'special_command',
      delay_time: delaySeconds,
      device_name: scopeName + (light ? '照明（灯光和开关）' : '窗帘电机'),
      value: {
        command_type: commandType,
        filter_dids: [],
        ...(review.scope.kind === 'room' && { room_id: Number(review.scope.roomId) }),
        sub_command_list,
        ...(commandType === 'curtain-position' && { value_json: category.value, value_type: 1 }),
      },
    },
    protocol_type: 2,
    sa_id: 0,
    from: 4,
    device_group_id: 0,
    nested_scene_info: null,
    std_sa_id: '',
    option_ids: [],
    data_ver: 0,
    need_fill: 0,
  };
}
