import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  appAutomationToggleFields,
  appCategoryFields,
  asObject,
  decodeAppAction,
  describeAppTrigger,
} from '../../src/cloud/app-actions.js';
import { groupAppLoopActions } from '../../src/cloud/app-loops.js';
import {
  AppHistory,
  AppRenameAck,
  AppSceneAck,
  AppSceneDeleteAck,
  AppSceneDetails,
  AppSceneInput,
  AppSceneList,
  AppSceneStatusAck,
  AppSceneWriteDetails,
  AppTca,
  AppTcaVendorAction,
  AppTcaVendorInput,
} from '../../src/schemas/cloud-app.js';

const fixtures = new URL('../../../../fixtures/responses/cloud-app/', import.meta.url);
const contracts = {
  list: AppSceneList,
  details: AppSceneDetails,
  'details-phase-seven': AppSceneDetails,
  'details-category-write': AppSceneDetails,
  'details-local-cards': AppSceneDetails,
  'details-loop-write': AppSceneDetails,
  'details-sustained-toggle': AppSceneDetails,
  history: AppHistory,
  tca: AppTca,
  'tca-speaker-tts': AppTca,
  'tca-vendor-cards': AppTca,
  edit: AppSceneAck,
  delete: AppSceneDeleteAck,
  'details-mutation': AppSceneWriteDetails,
  status: AppSceneStatusAck,
  rename: AppRenameAck,
};
describe('Mi Home App synthetic response contracts', () => {
  it('registers every App response fixture', () => {
    expect(readdirSync(fixtures).sort()).toEqual(
      Object.keys(contracts)
        .map((name) => `${name}-synthetic.json`)
        .sort(),
    );
  });
  it.each(Object.entries(contracts))('parses %s through its response schema', (name, schema) => {
    const raw = JSON.parse(readFileSync(new URL(`${name}-synthetic.json`, fixtures), 'utf8'));
    expect(schema.safeParse(raw).success).toBe(true);
  });
  it('preserves the editable wire envelope without adding opaque fields to the public schema', () => {
    const raw = JSON.parse(
      readFileSync(new URL('details-mutation-synthetic.json', fixtures), 'utf8'),
    );
    const [original] = AppSceneWriteDetails.parse(raw);
    const [projected] = AppSceneDetails.parse(raw);
    expect(original).toMatchObject({
      scene_id: '9000000000000000072',
      tags: { legacy: 'retain' },
      create_time: '1000',
    });
    expect(projected).not.toHaveProperty('tags');
  });
  it('reads the phase 7 notification and already redacted trigger fixture', () => {
    const raw = JSON.parse(
      readFileSync(new URL('details-phase-seven-synthetic.json', fixtures), 'utf8'),
    );
    const [row] = AppSceneDetails.parse(raw);
    const triggers = asObject(row?.scene_trigger)?.triggers as unknown[];
    expect(triggers.map(describeAppTrigger)).toMatchObject([
      { source: 'voice', aliases: ['验证本地排程'] },
      { source: 'weather', holiday: 'statutory-holiday', weekdays: [0, 1, 2, 3, 4, 5, 6] },
    ]);
    const actions = asObject(row?.scene_action)?.actions as unknown[];
    expect(decodeAppAction(actions[0])?.summary).toMatchObject({
      kind: 'notify',
      title: '智能通知',
      desc: '示例提醒',
      delaySeconds: 0,
    });
  });
  it('keeps the two calibrated category parameter carriers distinct on scene readback', () => {
    const raw = JSON.parse(
      readFileSync(new URL('details-category-write-synthetic.json', fixtures), 'utf8'),
    );
    const [row] = AppSceneDetails.parse(raw);
    const category = (section: unknown) =>
      appCategoryFields((asObject(section)?.actions as unknown[])[0]);
    expect(category(row?.scene_action)).toEqual({
      delay_time: 0,
      command_type: 'light-open',
      room_id: '1001',
      filter_dids: [],
      value_json: undefined,
      value_type: undefined,
      sub_command_list: [
        { sub_command_type: 'light-color', value_json: 4500, value_type: 1 },
        { sub_command_type: 'light-brightness', value_json: 50, value_type: 1 },
      ],
    });
    expect(category(row?.scene_else_action)).toEqual({
      delay_time: 0,
      command_type: 'curtain-position',
      room_id: undefined,
      filter_dids: [],
      sub_command_list: [],
      value_json: 50,
      value_type: 1,
    });
  });
  it('keeps an event execution when the cloud omits the top-level status', () => {
    const raw = JSON.parse(readFileSync(new URL('history-synthetic.json', fixtures), 'utf8'));
    const parsed = AppHistory.parse(raw);
    expect(parsed.history[1]).toMatchObject({
      status: 'unknown',
      from: 'event',
      msg: [{ error: 0 }],
    });
  });
  it('separates rounded targets from string identifiers and missing targets', () => {
    const raw = JSON.parse(readFileSync(new URL('history-synthetic.json', fixtures), 'utf8'));
    const toggle = raw.history[2];
    const value = toggle.msg[0].target;
    expect(Number.isSafeInteger(value)).toBe(false);
    toggle.msg.push({ target: String(value) }, { target: '' }, {});
    const { history } = AppHistory.parse(raw);
    expect(history[2]?.msg).toEqual([
      { roundedTarget: value, targetDesc: '示例目标自动化', methodDesc: '开启自动化', error: 0 },
      { target: String(value) },
      { target: '' },
      {},
    ]);
    expect(history[2]?.msg?.[0]).not.toHaveProperty('target');
  });
  it('decodes the raw local card payloads in both branches of GetSceneList', () => {
    const raw = JSON.parse(
      readFileSync(new URL('details-local-cards-synthetic.json', fixtures), 'utf8'),
    );
    const [row] = AppSceneDetails.parse(raw);
    const decode = (section: unknown) =>
      (asObject(section)?.actions as unknown[]).map((action) => decodeAppAction(action)?.kind);
    expect(decode(row?.scene_action)).toEqual([
      'device',
      'loop',
      'device',
      'loop',
      'device',
      'category',
      'category',
      'category',
      'automation-toggle',
      'automation-toggle',
      'notify',
      'device',
    ]);
    expect(decode(row?.scene_else_action)).toEqual(['device', 'category']);
  });
  it('groups members of both cycles by wire identity when an earlier member is appended', () => {
    const raw = JSON.parse(
      readFileSync(new URL('details-loop-write-synthetic.json', fixtures), 'utf8'),
    );
    const [row] = AppSceneDetails.parse(raw);
    const actions = asObject(row?.scene_action)?.actions as unknown[];
    expect(groupAppLoopActions(actions)).toMatchObject([
      {
        kind: 'loop',
        fields: { cycle_id: 1, interval: 1, cycle_num: 3 },
        members: [
          { payload_json: { delay_time: 0 } },
          { protocol_type: 1, payload_json: { delay_time: 4, value: null } },
        ],
      },
      {
        kind: 'loop',
        fields: { cycle_id: 2, interval: 7, cycle_num: -1 },
        members: [{ payload_json: { delay_time: 15 } }],
      },
    ]);
  });
  it('limits each device history response to the documented page size', () => {
    const { history } = JSON.parse(
      readFileSync(new URL('history-synthetic.json', fixtures), 'utf8'),
    );
    expect(AppHistory.safeParse({ history: Array(51).fill(history[0]) }).success).toBe(false);
  });
  it('accepts the stage 2 action and duration contract across both App action branches', () => {
    const raw = JSON.parse(
      readFileSync(new URL('details-sustained-toggle-synthetic.json', fixtures), 'utf8'),
    );
    const [row] = AppSceneDetails.parse(raw);
    const [trigger] = asObject(row?.scene_trigger)?.triggers as Record<string, unknown>[];
    const [condition] = asObject(row?.scene_condition)?.conditions as Record<string, unknown>[];
    const decodeToggle = (group: unknown) =>
      appAutomationToggleFields((asObject(group)?.actions as unknown[])[0]);
    const enable = decodeToggle(row?.scene_action);
    const disable = decodeToggle(row?.scene_else_action);
    expect(enable).toEqual({ scene_id: '9000000000000000032', enable: true, delay_time: 0 });
    expect(disable).toEqual({ scene_id: enable?.scene_id, enable: false, delay_time: 5 });
    const card = { did: 'device-demo', cardId: 'd'.repeat(24) };
    expect(
      AppSceneInput.safeParse({
        name: row?.name,
        trigger: { ...card, type: 'device', durationSeconds: trigger?.duration },
        conditions: [{ ...card, durationSeconds: condition?.duration }],
        actions: [
          {
            automationId: enable?.scene_id,
            setEnabled: enable?.enable,
            delaySeconds: enable?.delay_time,
          },
        ],
        elseActions: [
          {
            automationId: disable?.scene_id,
            setEnabled: disable?.enable,
            delaySeconds: disable?.delay_time,
          },
        ],
      }).success,
    ).toBe(true);
  });
  it('validates fixed and unmodeled vendor catalogue wire shapes', () => {
    const raw = JSON.parse(
      readFileSync(new URL('tca-vendor-cards-synthetic.json', fixtures), 'utf8'),
    );
    const list = AppTca.parse(raw).TCA_list.model_TCA_list[0]?.value;
    expect(AppTcaVendorAction.parse(list?.action_list?.[0])).toMatchObject({
      protocol_type: 1,
      sa_id: 103,
      payload: { command: 'demo.switch.sample.set_power', value: 'on' },
    });
    expect(AppTcaVendorAction.parse(list?.action_list?.[3]).payload.value).toBeNull();
    expect(AppTcaVendorAction.safeParse(list?.action_list?.[2]).success).toBe(false);
    expect(AppTcaVendorInput.parse(list?.launch?.[0])).toMatchObject({
      key: 'event.demo.switch.sample.click',
      protocol_type: 1,
      sc_id: 18,
      value_type: 5,
      value: '',
    });
    expect(AppTcaVendorInput.parse(list?.launch?.at(-1))).toMatchObject({
      key: 'prop.demo.switch.sample.4102',
      value_type: 99,
    });
  });
  it('validates vendor and MIoT speaker TTS and directive catalogue shapes', () => {
    const raw = JSON.parse(
      readFileSync(new URL('tca-speaker-tts-synthetic.json', fixtures), 'utf8'),
    );
    const groups = AppTca.parse(raw).TCA_list.model_TCA_list;
    const vendorActions = groups[0]?.value?.action_list ?? [];
    const miotActions = groups[1]?.value?.action_list ?? [];
    expect(AppTcaVendorAction.parse(vendorActions[0])).toMatchObject({
      sa_id: 3202,
      payload: { command: 'demo.speaker.vendor.tts', value: null },
    });
    expect(AppTcaVendorAction.parse(vendorActions[1])).toMatchObject({
      sa_id: 2395,
      payload: { command: 'demo.speaker.vendor.act_player_tts', value: 'action_tts' },
    });
    expect(AppTcaVendorAction.parse(vendorActions[2])).toMatchObject({
      sa_id: 3212,
      payload: { command: 'demo.speaker.vendor.custom_directives' },
    });
    expect(vendorActions.map((row) => asObject(asObject(row)?.payload)?.plug_id)).toEqual([
      'action_tts',
      'action_tts',
      'action_custom_directives',
    ]);
    expect(miotActions).toHaveLength(4);
  });
});
