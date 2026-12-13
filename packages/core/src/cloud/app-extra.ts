// SPDX-License-Identifier: GPL-3.0-or-later
import {
  type AppTriggerInput,
  AppWeatherHomeList,
  AppWeatherLocation,
} from '../schemas/cloud-app.js';
import { ConfigError } from '../transport/errors.js';
import { APP_NOTIFY_TYPE, asObject } from './app-actions.js';
import { type AppAutomationClient, appParse } from './app.js';
import { CLOUD_HOME_LIST_PATH, CLOUD_HOME_LIST_REQUEST } from './resources.js';

type ExtraTrigger = Exclude<AppTriggerInput, { type: 'device' }>;
type Location = ReturnType<typeof AppWeatherLocation.parse>;
const domain = { domain: 'cloud' } as const;
const allDays = [0, 1, 2, 3, 4, 5, 6];
const weekdayList = (days: number[] = allDays) => [...new Set(days)].sort();

export function appCron(clock: string, days = '*') {
  const [hour, minute] = clock.split(':').map(Number);
  return [0, minute, hour, '*', '*', days, '*'].join(' ');
}

export async function readAppWeatherLocation(client: AppAutomationClient, homeId: string) {
  const homes = appParse(
    AppWeatherHomeList,
    await client.transport.request(CLOUD_HOME_LIST_PATH, CLOUD_HOME_LIST_REQUEST),
    'weather home identity',
  ).homelist.filter((row) => row.id === homeId);
  const parsed = AppWeatherLocation.safeParse(homes.length === 1 ? homes[0] : undefined);
  if (!parsed.success)
    throw new ConfigError('Selected home has no usable weather location', domain);
  return parsed.data;
}

export function wireAppNotification(text: string, delaySeconds: number, order: number) {
  return {
    group_id: 0,
    id: 0,
    order,
    type: APP_NOTIFY_TYPE,
    name: `发送 “${text}”`,
    payload: '',
    payload_json: { delay_time: delaySeconds, title: '智能通知', desc: text },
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

export function appNotificationFields(raw: unknown) {
  const action = asObject(raw);
  if (action?.type !== APP_NOTIFY_TYPE && action?.type !== String(APP_NOTIFY_TYPE)) return;
  const payload = asObject(action.payload_json);
  if (!payload) return;
  const { title, desc, delay_time } = payload;
  return { title, desc, delay_time };
}

const metrics = {
  temperature: { label: '温度', unit: '℃', up: 5, down: 6 },
  humidity: { label: '湿度', unit: '%', up: 3, down: 4 },
  aqi: { label: 'PM2.5浓度', unit: 'μg/m³', up: 7, down: 8 },
};

function solarClock(timeZone: string) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(Date.now()));
}

export function wireAppDirectTrigger(
  ref: ExtraTrigger | undefined,
  timeZone: string,
  order: number,
  location?: Location,
) {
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
  if (!ref)
    return {
      ...base,
      src: 'user',
      key: 'user.click',
      sc_id: 1,
      extra_json: { voice_alias: { alias: [], use_title: 1 } },
      value_json: null,
    };
  if (ref.type === 'daily')
    return {
      ...base,
      src: 'timer',
      key: 'timer.crontab',
      sc_id: 12,
      extra_json: { time_zone: timeZone, ...(ref.holidayFilter && { filter: ref.holidayFilter }) },
      value_json: appCron(ref.at, ref.weekdays ? weekdayList(ref.weekdays).join(',') : '*'),
    };
  if (ref.type === 'voice')
    return {
      ...base,
      src: 'voice',
      key: 'voice.xiaoai',
      sc_id: 1,
      name: `家中小爱识别到：${ref.phrase}`,
      extra_json: { voice_alias: { alias: [ref.phrase], use_title: 1 } },
      value_json: null,
    };
  if (!location) throw new ConfigError('Selected home has no usable weather location', domain);
  const weather = ref.weather;
  const extra = {
    address: location.address,
    latitude: location.latitude,
    longtitude: location.longitude,
    offset: 0,
  };
  const cloud = { ...base, src: 'cloud', key: `cloud.${weather.event}` };
  if ('direction' in weather) {
    const metric = metrics[weather.event];
    const rises = weather.direction === 'rises-to';
    return {
      ...cloud,
      value_type: 3,
      sc_id: rises ? metric.up : metric.down,
      name: `室外${metric.label}${rises ? '升高到' : '降低到'}${weather.threshold}${metric.unit}`,
      extra_json: extra,
      value_json: rises ? { min: weather.threshold } : { max: weather.threshold },
    };
  }
  const sunrise = weather.event === 'sunrise';
  const wday = weekdayList(weather.weekdays);
  const repetition =
    weather.holidayFilter === 'cn_workday'
      ? '法定工作日'
      : weather.holidayFilter === 'cn_freeday'
        ? '法定节假日'
        : weather.weekdays
          ? wday.map((day) => `周${'日一二三四五六'[day]}`).join('、')
          : '每天';
  return {
    ...cloud,
    sc_id: sunrise ? 1 : 2,
    name: `${sunrise ? '日出' : '日落'}时 ${repetition}`,
    extra_json: { ...extra, wday, ...(weather.holidayFilter && { filter: weather.holidayFilter }) },
    value_json: appCron(solarClock(timeZone)),
  };
}

// Accepts the already redacted scene projection, never the raw submission.
export function normalizeAppTriggerGroup(raw: unknown) {
  const group = asObject(raw);
  if (!group || !Array.isArray(group.triggers)) return raw;
  return {
    ...group,
    triggers: group.triggers.map((item: unknown) => {
      const trigger = asObject(item);
      // An omitted calendar restriction must also be absent on readback.
      const extra = asObject(trigger?.extra_json);
      const filter = extra?.filter ?? '';
      if (trigger?.src === 'timer')
        return { ...trigger, extra_json: { ...extra, filter, wday: extra?.wday ?? [] } };
      if (trigger?.src !== 'voice' && trigger?.src !== 'cloud') return item;
      const { name: _name, ...semantic } = trigger;
      if (trigger.key === 'cloud.sunrise' || trigger.key === 'cloud.sunset') {
        semantic.value_json = undefined;
        semantic.extra_json = { ...extra, filter };
      }
      return semantic;
    }),
  };
}
