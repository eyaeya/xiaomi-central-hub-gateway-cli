import { describe, expect, it, vi } from 'vitest';
import localCardsFixture from '../../../../../fixtures/responses/cloud-app/details-local-cards-synthetic.json' with {
  type: 'json',
};
import detailsFixture from '../../../../../fixtures/responses/cloud-app/details-synthetic.json' with {
  type: 'json',
};
import historyFixture from '../../../../../fixtures/responses/cloud-app/history-synthetic.json' with {
  type: 'json',
};
import listFixture from '../../../../../fixtures/responses/cloud-app/list-synthetic.json' with {
  type: 'json',
};
import speakerTtsFixture from '../../../../../fixtures/responses/cloud-app/tca-speaker-tts-synthetic.json' with {
  type: 'json',
};
import tcaFixture from '../../../../../fixtures/responses/cloud-app/tca-synthetic.json' with {
  type: 'json',
};
import vendorCardsFixture from '../../../../../fixtures/responses/cloud-app/tca-vendor-cards-synthetic.json' with {
  type: 'json',
};
import {
  APP_SCENE_SERVICE,
  AppAutomationClient,
  NotConfirmedError,
  appAutomationIdentityPreview,
  appCatalogue,
  appHistoryAttributor,
  appHomeCatalogue,
  appPlanPreview,
  applyAppAutomationIdentity,
  applyAppScene,
  collectAppStudy,
  describeAppCards,
  directLanHosts,
  discoverAppGateways,
  discoverLanGateways,
  planAppStudy,
  prepareAppAutomationEdit,
  prepareAppAutomationIdentity,
  prepareAppScene,
  readAppStudyProfile,
  renameCloudDevice,
  setAppAutomationEnabled,
} from '../../../src/index.js';
import type { HabitLearningStudyTransaction } from '../../../src/usecases/habit-learning-store.js';

import { fetchMiotSpec } from '../../../src/http-client.js';
import { prepareDailyPropertyRule } from '../../../src/resources/rules.js';
import { SessionStore } from '../../../src/session/index.js';

vi.mock('../../../src/http-client.js', () => ({ fetchMiotSpec: vi.fn() }));

const fixtures = {
  list: listFixture,
  details: detailsFixture,
  history: historyFixture,
  tca: tcaFixture,
};
const sample = (name: keyof typeof fixtures) => JSON.parse(JSON.stringify(fixtures[name]));
const did = 'device-demo';
const urn = 'urn:miot-spec-v2:device:outlet:0000A002:demo:1';
function fake(tca = sample('tca'), publishSpec = true) {
  const simple = sample('list');
  const details = sample('details');
  const log = sample('history');
  let name = '示例设备';
  const history = vi.fn(async (_body: Record<string, unknown>) => log);
  const request = vi.fn(
    async (
      path: string,
      body: Record<string, unknown>,
      _options?: { mutation?: boolean },
    ): Promise<unknown> => {
      if (path === '/v2/homeroom/gethome_merged')
        return { homelist: [{ id: 1, name: '测试家庭', uid: 1 }] };
      if (path === '/home/home_device_list')
        return {
          device_info: [
            { did, model: 'demo.switch.sample', name, ...(publishSpec && { spec_type: urn }) },
          ],
        };
      if (path === '/scene/history') return history(body);
      if (path === '/device/rename') {
        name = String(body.newName);
        return null;
      }
      switch (path.slice(APP_SCENE_SERVICE.length)) {
        case 'GetSimpleSceneList':
          return simple;
        case 'GetSceneList':
          return details;
        case 'GetSceneTCAConfigV3':
          return tca;
        case 'Edit': {
          if (String(body.scene_id) !== '0') {
            const i = details.scene_info_list.findIndex(
              (row: { scene_id: unknown }) => String(row.scene_id) === body.scene_id,
            );
            if (i < 0) throw new Error('unknown mock edit');
            details.scene_info_list[i] = structuredClone(body);
            const summary = simple.auto_scene_info_list.find(
              (row: { scene_id: unknown }) => String(row.scene_id) === body.scene_id,
            );
            summary.name = body.name;
            return { scene_id: body.scene_id };
          }
          simple.auto_scene_info_list.push({ scene_id: 3, name: body.name, enable: false });
          details.scene_info_list.push({ ...body, scene_id: 3 });
          return { scene_id: 3 };
        }
        case 'Delete':
          details.scene_info_list = details.scene_info_list.filter(
            (row: { scene_id: unknown }) => String(row.scene_id) !== body.scene_id,
          );
          simple.auto_scene_info_list = simple.auto_scene_info_list.filter(
            (row: { scene_id: unknown }) => String(row.scene_id) !== body.scene_id,
          );
          return true;
        case 'SetSceneStatus':
          details.scene_info_list.find(
            (row: { scene_id: number }) => row.scene_id === Number(body.scene_id),
          ).enable = body.enable;
          simple.auto_scene_info_list.find(
            (row: { scene_id: number }) => row.scene_id === Number(body.scene_id),
          ).enable = body.enable;
          return true;
        default:
          throw new Error('unexpected fake route');
      }
    },
  );
  const getSpec = async () => ({
    type: urn,
    description: 'test',
    services: [
      {
        iid: 2,
        type: 'urn:miot-spec-v2:service:switch:0000780C:demo:1',
        description: 'switch',
        properties: [
          {
            iid: 1,
            type: 'urn:miot-spec-v2:property:on:00000006:demo:1',
            description: 'on',
            format: 'bool',
            access: ['read', 'write', 'notify'],
          },
        ],
      },
    ],
  });
  const transport = { request, getSpec };
  return {
    api: new AppAutomationClient(transport, { mutationKey: 'synthetic-key' }),
    request,
    history,
    simple,
    details,
  };
}

function fakeWithLocalCards() {
  const f = fake();
  const rows = JSON.parse(JSON.stringify(localCardsFixture.scene_info_list));
  for (const row of rows) {
    f.simple.auto_scene_info_list.push({
      scene_id: row.scene_id,
      name: row.name,
      enable: row.enable,
    });
    f.details.scene_info_list.push(row);
  }
  return { ...f, local: rows[0], cloud: rows[1], unmatched: rows[2] };
}

function fakeCategory() {
  const f = fake();
  const rooms = [
    { id: '1001', name: '示例甲房', dids: ['lamp-a', 'curtain-a', 'other-a'] },
    { id: '1002', name: '示例乙房', dids: ['lamp-b'] },
  ];
  const device = (did: string, category: string, isOnline: boolean) => ({
    did,
    name: did,
    model: 'demo.category.sample',
    spec_type: `urn:miot-spec-v2:device:${category}:0000A001:demo:1`,
    isOnline,
  });
  const devices = [
    device('lamp-b', 'light', false),
    device('lamp-a', 'light', true),
    device('curtain-a', 'curtain', true),
    device('other-a', 'outlet', true),
  ];
  const original = f.request.getMockImplementation();
  if (!original) throw new Error('Missing fake implementation');
  f.request.mockImplementation(async (path, body, opts) => {
    if (path === '/v2/homeroom/gethome_merged')
      return { homelist: [{ id: 1, name: '测试家庭', uid: 1, roomlist: rooms }] };
    if (path === '/home/home_device_list') return { device_info: devices };
    return original(path, body, opts);
  });
  return { ...f, rooms, devices };
}

function fakeHistoryDevices(count: number) {
  const { api, history } = fake();
  const devices = Array.from({ length: count }, (_, i) => ({
    did: `device-${String(i).padStart(2, '0')}`,
    name: 'Sample',
    model: 'demo.switch.sample',
  }));
  const inventory = vi.spyOn(api.devices, 'listDevices').mockResolvedValue(devices);
  return { api, history, devices, inventory };
}

function memoryStudy() {
  let state: unknown;
  const journal: unknown[] = [];
  const readState = async <T = unknown>() => state as T | undefined;
  const tx: HabitLearningStudyTransaction = {
    readState,
    async writeState(value) {
      state = value;
    },
    async replaceJournal(rows) {
      journal.splice(0, journal.length, ...rows);
    },
    async appendJournal(rows) {
      journal.push(...rows);
      return { records: rows.length, bytes: 0 };
    },
  };
  const store = {
    readState,
    readJournal: async <T = unknown>() => journal as T[],
    withLock: async <T>(run: (tx: HabitLearningStudyTransaction) => Promise<T>) => run(tx),
  };
  return { store, journal };
}

describe('Mi Home App workflows', () => {
  it('retains direct and referenced action targets alongside known device inputs', async () => {
    const { api, details } = fake();
    const [manual, automation] = details.scene_info_list;
    const input = (did: string) => ({ src: 'device', did, key: 'prop.2.1', protocol_type: 2 });
    manual.scene_action = {
      actions: [{ type: 0, payload_json: { did: 'scene-device', command: 'action' } }],
    };
    automation.scene_trigger = { triggers: [input('trigger-device')] };
    automation.scene_condition = { conditions: [input('condition-device')] };
    automation.scene_action = {
      actions: [
        { type: 2, payload_json: { scene_id: '1' } },
        {
          type: 4,
          payload_json: {
            command: 'special_command',
            device_name: 'All',
            delay_time: 0,
            value: { command_type: 'light-close' },
          },
        },
        {
          type: 0,
          payload_json: {
            did: 'first-write',
            command: 'set_properties',
            value: [{ did: 'second-write', siid: 2, piid: 1, value: true }],
          },
        },
      ],
    };
    automation.scene_else_action = {
      actions: [{ type: 0, payload_json: { did: 'else-device', command: 'action' } }],
    };
    expect(await api.view('1', '2', 'automation')).toMatchObject({
      deviceIds: [],
      issues: ['category-scope-unresolved'],
      deviceUsage: {
        trigger: ['trigger-device'],
        condition: ['condition-device'],
        action: ['first-write', 'second-write', 'else-device'],
        sceneAction: ['scene-device'],
      },
    });
  });

  it('validates raw daily template literals without coercing them', async () => {
    const store = new SessionStore({ path: 'unused' });
    const baseUrl = 'http://gateway.test';
    vi.spyOn(store, 'read').mockResolvedValue({
      host: baseUrl,
      socketPath: 'unused',
      pid: 1,
      agentVersion: 'test',
      agentStartedAt: '2026-12-11T00:00:00.000Z',
      lastValidatedAt: '2026-12-11T00:00:00.000Z',
    });
    const device = {
      specV2Access: true,
      specV3Access: false,
      pushAvailable: true,
      online: true,
      name: '示例设备',
      model: 'demo.switch.sample',
      modelName: 'Demo',
      urn,
      roomId: '1',
      roomName: 'test',
      icon: '',
    };
    const request = vi.fn(async (method: string) =>
      method === '$ping'
        ? { host: baseUrl, agentStartedAt: '2026-12-11T00:00:00.000Z' }
        : { devList: { [did]: device } },
    );
    const deps = { baseUrl, store, ipcClient: () => ({ request, close() {} }) };
    const spec = (await fake().api.transport.getSpec(urn)) as {
      services: { properties: unknown[] }[];
    };
    spec.services[0]?.properties.push({
      iid: 2,
      type: 'urn:miot-spec-v2:property:level:00000001:demo:1',
      description: 'Level',
      format: 'uint8',
      access: ['write'],
      'value-range': [0, 100, 2],
    });
    spec.services[0]?.properties.push(
      {
        iid: 3,
        type: 'urn:miot-spec-v2:property:vendor-value:00000002:demo:1',
        description: 'Vendor',
        format: 'hex',
        access: ['write'],
      },
      {
        iid: 4,
        type: 'urn:miot-spec-v2:property:vendor-toggle:00000003:demo:1',
        description: 'Toggle',
        format: 'bool',
        access: ['write'],
        'value-list': [{ value: 1, description: 'on' }],
      },
    );
    vi.mocked(fetchMiotSpec).mockResolvedValue(spec);
    const body = (value: unknown) => ({
      id: 'templateRule',
      name: 'Test template',
      at: '22:00',
      actions: [{ did, property: 'level', siid: 2, value }],
    });
    for (const invalid of [12.5, '12oops', '12', 13]) {
      await expect(prepareDailyPropertyRule(body(invalid), deps)).rejects.toMatchObject({
        code: 'CONFIG',
      });
    }
    const valid = await prepareDailyPropertyRule(body(12), deps);
    expect(valid.nodes[1]?.props).toMatchObject({ value: 12 });
    for (const [property, value] of [
      ['vendor-value', 4],
      ['vendor-toggle', true],
    ] as const) {
      const graph = await prepareDailyPropertyRule(
        {
          ...body(value),
          actions: [{ did, property, siid: 2, value }],
        },
        deps,
      );
      expect(graph.nodes[1]?.props).toMatchObject({ value });
    }
    expect(valid.cfg.enable).toBe(false);
  });

  it('keeps uncalibrated loop integers and the same loop membership', async () => {
    const { api, local } = fakeWithLocalCards();
    const [device, loop] = local.scene_action.actions;
    Object.assign(loop.payload_json, { cycle_num: 21, interval: 1440, delay_time: 4 });
    local.scene_action.actions = [
      loop,
      { ...device, payload_json: { ...device.payload_json, cycle_id: 1 } },
    ];
    local.scene_else_action = null;
    const view = await api.view('1', local.scene_id);
    expect(view.structure.actions).toMatchObject([
      {
        kind: 'loop',
        count: 21,
        intervalMinutes: 1440,
        delaySeconds: 4,
        unverified: true,
        actions: [{ kind: 'device' }],
      },
    ]);
    expect(view.issues).toEqual([]);
    await expect(
      api.assertBridgeSignalAvailable('1', 'new-signal', { did, siid: 2, aiid: 3, eiid: 4 }),
    ).resolves.toBeUndefined();
  });

  it('correlates definitions and expands manual scenes without exposing unknown payload fields', async () => {
    const { api, details } = fake();
    const result = await api.view('1', '2', 'automation');
    expect(result).toMatchObject({
      enabled: false,
      deviceIds: [did],
      references: [{ status: 'resolved', id: '1' }],
    });
    expect(JSON.stringify(await api.view('1', '1'))).not.toContain('SYNTHETIC_SECRET');
    details.scene_info_list[0].scene_action.actions.push({
      type: 2,
      payload_json: { scene_id: '1' },
    });
    const cycle = await api.view('1', '2');
    expect(cycle.references).toContainEqual({ id: '1', status: 'cycle' });
  });

  it('groups non-contiguous loop members, decodes both branches, and resolves toggles without recursion', async () => {
    const { api, local, cloud } = fakeWithLocalCards();
    cloud.scene_action.actions = [
      cloud.scene_action.actions[0],
      {
        type: 3,
        payload_json: { scene_id: local.scene_id, enable: true, delay_time: 0 },
      },
    ];
    const view = await api.view('1', local.scene_id);
    expect(view.structure.actions).toMatchObject([
      { kind: 'device' },
      {
        kind: 'loop',
        cycleId: 1,
        count: 3,
        intervalMinutes: 7,
        actions: [
          { kind: 'device', dialect: 'vendor', command: 'toggle' },
          { kind: 'device', dialect: 'miot', delaySeconds: 4 },
        ],
      },
      { kind: 'loop', cycleId: 2, count: -1, intervalMinutes: 1439, actions: [{ kind: 'device' }] },
      {
        kind: 'category',
        commandType: 'light-open',
        roomId: '100000000001',
        subCommands: [
          { commandType: 'light-color', value: 4500 },
          { commandType: 'light-brightness', value: 50 },
        ],
      },
      { kind: 'category', commandType: 'curtain-position', value: 77 },
      { kind: 'category', commandType: 'curtain-open' },
      { kind: 'automation-toggle', sceneId: cloud.scene_id, setEnabled: true },
      { kind: 'automation-toggle', sceneId: local.scene_id, setEnabled: false },
      { kind: 'notify', title: '智能通知', desc: '示例消息' },
    ]);
    expect(view.structure.elseActions).toMatchObject([
      { kind: 'device', dialect: 'vendor' },
      { kind: 'category', commandType: 'light-close' },
    ]);
    expect(view.references).toEqual([
      { id: cloud.scene_id, status: 'resolved', name: cloud.name, operation: 'enable' },
      { id: local.scene_id, status: 'resolved', name: local.name, operation: 'disable' },
    ]);
    expect(view.issues).toEqual(['category-scope-unresolved']);
    expect(view.deviceIds).toEqual([]);
    expect((await api.view('1', cloud.scene_id)).references).toEqual([
      { id: local.scene_id, status: 'resolved', name: local.name, operation: 'enable' },
    ]);
    cloud.scene_action.actions[1].payload_json.scene_id = '1';
    expect((await api.view('1', cloud.scene_id)).references).toEqual([
      { id: '1', status: 'missing', operation: 'enable' },
    ]);
  });

  it('reports corrupt loops without adopting an orphan or interpreting nested cards', async () => {
    const { api, local } = fakeWithLocalCards();
    local.scene_action = {
      actions: [
        { type: 0, payload_json: { did, cycle_id: 9, command: 'toggle' } },
        {
          type: 101,
          payload_json: {
            cycle_id: 2,
            actions: [{ type: 101, payload_json: { cycle_id: 3 } }],
            cycle_num: 2,
            interval: 2,
            source_cycle_id: 20,
            delay_time: 0,
          },
        },
        {
          type: 101,
          payload_json: {
            cycle_id: 1,
            cycle_num: 2,
            interval: 2,
            source_cycle_id: 18,
            delay_time: 0,
          },
        },
        {
          type: 101,
          payload_json: {
            cycle_id: 1,
            cycle_num: 2,
            interval: 3,
            source_cycle_id: 19,
            delay_time: 0,
          },
        },
      ],
    };
    local.scene_else_action = null;
    const view = await api.view('1', local.scene_id);
    expect(view.issues).toEqual([
      'nested-loop-unsupported',
      'duplicate-loop-id',
      'orphan-loop-member',
      'unrecognized-action',
    ]);
    expect(view.structure.actions.map((action) => action.kind)).toEqual(Array(4).fill('unknown'));
    expect(view.deviceIds).toEqual([]);
  });

  it('classifies triggers, explicitly redacts location and identity, and retains supported semantics', async () => {
    const { api, local } = fakeWithLocalCards();
    const manual = local.scene_trigger.triggers.find(
      (input: { src: string }) => input.src === 'user',
    );
    manual.extra_json = JSON.stringify({
      device_uuid: 'SECRET_OTHER_UUID',
      uid: 'SECRET_OTHER_UID',
    });
    local.scene_trigger = JSON.stringify(local.scene_trigger);
    const view = await api.view('1', local.scene_id);
    expect(view.structure.triggers).toMatchObject([
      { source: 'device', durationSeconds: 60 },
      { source: 'device-vendor', key: 'prop.4102' },
      { source: 'perception', event: 'arrive' },
      { source: 'timer', holiday: 'statutory-workday' },
      { source: 'manual' },
      { source: 'voice', aliases: ['示例语音'] },
      {
        source: 'weather',
        weather: 'temperature',
        direction: 'rises-to',
        threshold: 25,
        redacted: ['address'],
      },
      { source: 'weather', weather: 'sunrise', holiday: 'statutory-holiday', weekdays: [2, 4] },
      { source: 'location', event: 'leave', redacted: ['location'] },
    ]);
    expect(view.structure.conditions).toMatchObject([{ source: 'device', durationSeconds: 60 }]);
    expect(view.definition).toMatchObject({
      scene_trigger: {
        triggers: expect.arrayContaining([
          { src: 'location', key: 'location.leave_fence', redacted: ['location'] },
          expect.objectContaining({ src: 'user', extra_json: { redacted: ['identity'] } }),
          expect.objectContaining({
            key: 'cloud.sunrise',
            extra_json: { offset: 0, wday: [2, 4], filter: 'cn_freeday' },
          }),
        ]),
      },
      timewindow: { extra: 'daytime', filter: 'cn_workday' },
    });
    expect(JSON.stringify(view)).not.toMatch(
      /SYNTHETIC_|SECRET_OTHER|athena\.|device_uuid|"uid"|latitude|longtitude|longitude/,
    );
  });

  it('uses stored metadata for local, cloud and inferred unmatched execution', async () => {
    const { api, local, cloud, unmatched } = fakeWithLocalCards();
    await expect(api.view('1', local.scene_id)).resolves.toMatchObject({
      execution: { location: 'local', executorDid: 'demo-hub', evidence: 'stored-metadata' },
    });
    await expect(api.view('1', cloud.scene_id)).resolves.toMatchObject({
      execution: { location: 'cloud', executorDid: null },
    });
    await expect(api.view('1', unmatched.scene_id)).resolves.toMatchObject({
      execution: { location: 'unmatched', executorDid: null },
    });
    expect((await api.view('1', '2')).execution).toBeUndefined();
  });

  it('skips known non-signal cards and still checks a virtual action in a non-contiguous loop member', async () => {
    const { api, local } = fakeWithLocalCards();
    const target = { did, siid: 2, aiid: 3, eiid: 4 };
    const signal = 'fresh-test-signal';
    await expect(api.assertBridgeSignalAvailable('1', signal, target)).resolves.toBeUndefined();
    local.scene_action.actions.push({
      type: 0,
      protocol_type: 2,
      payload_json: {
        did,
        command: 'action',
        cycle_id: 1,
        value: { siid: 2, aiid: 3, in: [{ value: signal }] },
      },
    });
    await expect(api.assertBridgeSignalAvailable('1', signal, target)).rejects.toThrow(
      /already uses/,
    );
    local.scene_action.actions.pop();
    local.scene_else_action.actions.push({ type: 87, payload_json: { delay_time: 0 } });
    await expect(api.assertBridgeSignalAvailable('1', signal, target)).rejects.toThrow(
      /definitions are incomplete/,
    );
  });

  it('includes a loop and a toggle in study configuration while keeping category scope unresolved', async () => {
    const { api, local, cloud } = fakeWithLocalCards();
    const { store } = memoryStudy();
    // The coverage rule contains categories. Give the separate cloud rule a copy of its loop and notification.
    cloud.scene_action.actions.push(
      ...local.scene_action.actions.filter(
        (action: { type: number; payload_json: { cycle_id?: number } }) =>
          action.type === 1 || action.type === 101 || action.payload_json.cycle_id !== undefined,
      ),
      { type: 3, payload_json: { scene_id: local.scene_id, enable: true, delay_time: 0 } },
    );
    const plan = await planAppStudy(api, store, {
      homeId: '1',
      since: 90,
      until: 110,
      timeZone: 'Asia/Shanghai',
      deviceIds: [did],
      excludedRoomIds: [],
      excludedDeviceIds: [],
    });
    await collectAppStudy(api, store, plan.planId, [], 110);
    expect(await readAppStudyProfile(store)).toMatchObject({
      configurationCoverage: { unresolved: 1 },
      configuredAutomations: expect.arrayContaining([
        expect.objectContaining({ name: cloud.name }),
      ]),
    });
  });

  it('retains the whole history page when a toggle has a numeric target', async () => {
    const { api } = fake();
    const result = await api.history({ homeId: '1', since: 90, until: 110 });
    expect(result.gaps).toEqual([]);
    expect(result.records.map((record) => record.time)).toEqual([100, 101, 102]);
    expect(result.records[2]).toMatchObject({
      userSceneId: '3',
      msg: [{ roundedTarget: sample('history').history[2].msg[0].target, error: 0 }],
    });
  });

  it('never treats a rounded target as a selected device even when the digits coincide', async () => {
    const { api, history } = fake();
    const { store, journal } = memoryStudy();
    const toggle = sample('history').history[2];
    const matchingDid = String(toggle.msg[0].target);
    vi.spyOn(api.devices, 'listDevices').mockResolvedValue([
      { did: matchingDid, name: '示例设备', model: 'demo.switch.sample' },
    ]);
    history.mockResolvedValue({
      history: [toggle, { ...toggle, time: 103, msg: [...toggle.msg, { target: matchingDid }] }],
    });
    const plan = await planAppStudy(api, store, {
      homeId: '1',
      since: 90,
      until: 110,
      timeZone: 'Asia/Shanghai',
      excludedDeviceIds: [],
      excludedRoomIds: [],
    });
    await collectAppStudy(api, store, plan.planId, [], 110);
    expect(journal).toMatchObject([{ entry: { time: 103, msg: [{ target: matchingDid }] } }]);
    expect(await readAppStudyProfile(store)).toMatchObject({
      coverage: 'bounded',
      gaps: [],
      observedExecutions: [{ sceneId: '3', knownDefinition: false, count: 1, first: 103 }],
    });
  });

  it('recovers every peer of a device that blanks its batch without splitting healthy batches', async () => {
    const { api, history, devices } = fakeHistoryDevices(22);
    history.mockImplementation(async (body) => {
      const ids = body.did as string[];
      if (ids.includes('device-08')) return { history: [] };
      return {
        history: ids.map((id) => ({
          homeId: '1',
          userSceneId: '2',
          time: 100,
          msg: [{ target: id }],
        })),
      };
    });
    const result = await api.history({ homeId: '1', since: 90, until: 110, maxPages: 1 });
    expect(result.gaps).toEqual([]);
    expect(result.records.map((row) => row.msg?.[0]?.target).sort()).toEqual(
      devices.map((device) => device.did).filter((id) => id !== 'device-08'),
    );
    const requests = history.mock.calls.map(([body]) => body.did as string[]);
    expect(requests).toHaveLength(22);
    expect(
      requests
        .filter((ids) => ids.length === 1)
        .flat()
        .sort(),
    ).toEqual(result.deviceIds.slice(0, 20));
  });

  it('paginates fallback devices and does not split an empty later page of a healthy batch', async () => {
    const { api, history } = fakeHistoryDevices(2);
    const page = Array.from({ length: 50 }, (_, i) => ({
      homeId: '1',
      userSceneId: '2',
      time: 200 - i,
    }));
    const options = { homeId: '1', since: 100, until: 200 };
    history.mockResolvedValueOnce({ history: page }).mockResolvedValue({ history: [] });
    expect((await api.history(options)).records).toHaveLength(50);
    expect(history).toHaveBeenCalledTimes(2);
    history.mockClear();
    history
      .mockResolvedValueOnce({ history: [] })
      .mockResolvedValueOnce({ history: page })
      .mockResolvedValueOnce({ history: [page[49], { ...page[49], time: 150 }] });
    const result = await api.history(options);
    expect(result.gaps).toEqual([]);
    expect(result.records).toHaveLength(51);
    expect(history).toHaveBeenCalledTimes(4);
    expect(history.mock.calls[2]?.[0]).toMatchObject({ did: ['device-00'], timestamp: 151 });
  });

  it('resumes both batches and single devices after inventory reordering', async () => {
    const { api, history, devices, inventory } = fakeHistoryDevices(22);
    const row = sample('history').history[0];
    history.mockImplementation(async (body) => {
      const ids = body.did as string[];
      if (ids.includes('device-00')) return { history: [] };
      if (ids.length === 1 && ids[0] !== 'device-01') return { history: [] };
      const count = body.timestamp === 200 ? 50 : 2;
      return {
        history: Array.from({ length: count }, (_, i) => ({
          ...row,
          time: Number(body.timestamp) - i,
          name: ids[0],
        })),
      };
    });
    const options = { homeId: '1', since: 90, until: 200, maxPages: 1 };
    const first = await api.history(options);
    const sorted = devices.map((device) => device.did).sort();
    expect(first.deviceIds).toEqual(sorted);
    expect(first.continuations).toEqual(
      expect.arrayContaining([
        { deviceIds: ['device-01'], cursor: 151 },
        { deviceIds: sorted.slice(20), cursor: 151 },
      ]),
    );
    inventory.mockResolvedValue([...devices].reverse());
    expect(await api.history(options)).toEqual(first);
    history.mockClear();
    const resumed = await api.history({ ...options, resume: first.continuations ?? [] });
    expect(resumed.gaps).toEqual([]);
    expect(resumed.records).toHaveLength(4);
    expect(history).toHaveBeenCalledTimes(2);
    expect(history.mock.calls.map(([body]) => body.timestamp)).toEqual([151, 151]);
    await expect(
      api.history({
        ...options,
        resume: [
          { deviceIds: sorted.slice(0, 20), cursor: 151 },
          { deviceIds: ['device-01'], cursor: 151 },
        ],
      }),
    ).rejects.toMatchObject({ code: 'CONFIG' });
    await expect(
      api.history({
        ...options,
        resume: [{ deviceIds: sorted.slice(0, 20).reverse(), cursor: 151 }],
      }),
    ).rejects.toThrow(/sorted batches/);
  });

  it('keeps study checkpoints readable when an empty batch creates more than 15 pending devices', async () => {
    const { api, history } = fakeHistoryDevices(20);
    const { store } = memoryStudy();
    const plan = await planAppStudy(api, store, {
      homeId: '1',
      since: 90,
      until: 110,
      timeZone: 'Asia/Shanghai',
      excludedDeviceIds: [],
      excludedRoomIds: [],
    });
    history.mockResolvedValueOnce({ history: [] }).mockResolvedValue({ history: null });
    const pending = await collectAppStudy(api, store, plan.planId, [], 110);
    expect(pending.gaps).toHaveLength(20);
    history.mockClear().mockResolvedValue({ history: [] });
    expect(await collectAppStudy(api, store, plan.planId, [], 110)).toMatchObject({ gaps: [] });
    expect(history).toHaveBeenCalledTimes(20);
  });

  it('deduplicates a saturated timestamp, preserves gaps, and rejects devices outside the home', async () => {
    const { api, history } = fake();
    const row = sample('history').history[0];
    history.mockResolvedValueOnce({ history: Array(50).fill(row) });
    history.mockResolvedValueOnce({ history: Array(50).fill(row) });
    history.mockResolvedValueOnce({ history: [] });
    const result = await api.history({ homeId: '1', since: 90, until: 101 });
    expect(result.records).toHaveLength(1);
    expect(
      result.gaps
        .filter((gap) => gap.reason === 'indistinguishable-records')
        .map((gap) => gap.cursor),
    ).toEqual([101, 100]);
    expect(result.gaps.map((gap) => gap.reason)).toContain('saturated-boundary-second');
    await expect(
      api.history({ homeId: '1', since: 90, until: 100, deviceIds: ['other'] }),
    ).rejects.toMatchObject({ code: 'CONFIG' });
  });

  it('keeps rounded historical IDs as diagnostic candidates rather than exact matches', async () => {
    const { api, history, simple } = fake();
    const exact = (BigInt(Number.MAX_SAFE_INTEGER) + 18n).toString();
    const rounded = String(Number(exact));
    const row = sample('history').history[0];
    simple.auto_scene_info_list.push({ scene_id: exact, name: row.name });
    history.mockResolvedValueOnce({ history: [{ ...row, userSceneId: rounded }] });
    const result = await api.history({
      homeId: '1',
      deviceIds: [did],
      since: 90,
      until: 110,
      sceneId: exact,
      sceneName: row.name,
    });
    expect(result.records).toEqual([]);
    expect(result.unmatchedCandidates).toMatchObject([{ userSceneId: rounded }]);
  });

  it('keeps collisions out of the exact log filter and shared attribution', async () => {
    const { api, history, simple } = fake();
    const left = (BigInt(Number.MAX_SAFE_INTEGER) + 1n).toString();
    const right = (BigInt(left) + 1n).toString();
    simple.auto_scene_info_list.push(
      { scene_id: left, name: 'Primary' },
      { scene_id: right, name: 'Other' },
    );
    const row = { ...sample('history').history[0], userSceneId: left, name: 'Other' };
    history.mockResolvedValueOnce({ history: [row] });
    const result = await api.history({ homeId: '1', since: 90, until: 110, sceneId: left });
    expect(result.records).toEqual([]);
    expect(result.unmatchedCandidates).toMatchObject([{ userSceneId: left }]);
    expect(appHistoryAttributor(await api.list('1'))(row)).toMatchObject({
      confirmedId: undefined,
      candidateIds: [left, right],
    });
  });

  it('distinguishes exact virtual action parameters from metadata and rejects partial definitions', async () => {
    const { api, details } = fake();
    const target = { did, siid: 2, aiid: 3, eiid: 4 };
    const signal = 'virtual-signal';
    const payload = details.scene_info_list[0].scene_action.actions[0].payload_json;
    payload.uid = signal;
    await expect(api.assertBridgeSignalAvailable('1', signal, target)).resolves.toBeUndefined();
    payload.command = 'action';
    payload.value = { did, siid: 2, aiid: 3, in: [{ piid: 1, value: signal }] };
    await expect(api.assertBridgeSignalAvailable('1', signal, target)).rejects.toThrow(
      /already uses/,
    );
    payload.did = 'another-device';
    await expect(api.assertBridgeSignalAvailable('1', signal, target)).rejects.toThrow(
      /incomplete/,
    );
    payload.did = did;

    details.scene_info_list[0].scene_action.actions.push({});
    await expect(api.assertBridgeSignalAvailable('1', 'fresh', target)).rejects.toThrow(
      /incomplete/,
    );
    details.scene_info_list[0].scene_action.actions.pop();
    details.scene_info_list.pop();
    await expect(api.assertBridgeSignalAvailable('1', 'fresh', target)).rejects.toThrow(
      /incomplete/,
    );
  });

  it('keeps an unsafe exact match as a candidate when an older same-name rule could have been deleted', () => {
    const id = (BigInt(Number.MAX_SAFE_INTEGER) + 1n).toString();
    expect(
      appHistoryAttributor([{ id, name: 'Same' }])({ userSceneId: id, name: 'Same' }),
    ).toMatchObject({ confirmedId: undefined, candidateIds: [id] });
  });

  it('resumes a fixed paginated window and never rewinds to the original head', async () => {
    const { api, history } = fake();
    const { store } = memoryStudy();
    const row = sample('history').history[0];
    const times = Array.from({ length: 530 }, (_, index) => ({ ...row, time: 900 - index }));
    history.mockImplementation(async (body) => ({
      history: times.filter((row) => row.time <= Number(body.timestamp)).slice(0, 50),
    }));
    const plan = await planAppStudy(api, store, {
      homeId: '1',
      since: 300,
      until: 900,
      timeZone: 'Asia/Shanghai',
      excludedRoomIds: [],
      excludedDeviceIds: [],
    });
    expect(await collectAppStudy(api, store, plan.planId, [], 900)).toMatchObject({
      added: 491,
      gaps: [expect.objectContaining({ reason: 'page-limit' })],
    });
    expect(await collectAppStudy(api, store, plan.planId, [], 900)).toMatchObject({
      added: 39,
      gaps: [],
    });
    expect(history.mock.calls[10]?.[0].timestamp).toBe(410);
    expect(await readAppStudyProfile(store)).toMatchObject({
      coverage: 'bounded',
      observedExecutions: [{ count: 530 }],
    });
    expect(await collectAppStudy(api, store, plan.planId, [], 900)).toMatchObject({ added: 0 });
  });

  it('does not persist excluded scene configuration or out-of-scope action details', async () => {
    const { api, simple, details, history } = fake();
    const { store, journal } = memoryStudy();
    simple.auto_scene_info_list.push({ scene_id: '3', name: 'EXCLUDED_CONFIGURATION' });
    details.scene_info_list.push({
      scene_id: '3',
      name: 'EXCLUDED_CONFIGURATION',
      scene_action: { actions: [{ payload_json: { did: 'excluded-device' }, type: 0 }] },
    });
    details.scene_info_list[1].scene_trigger = {
      triggers: [
        {
          src: 'device',
          key: 'prop.2.1',
          extra_json: { vendor: { did: 'excluded-device' } },
        },
      ],
    };
    const row = sample('history').history[0];
    history.mockResolvedValueOnce({
      history: [
        {
          ...row,
          userSceneId: '3',
          name: 'EXCLUDED_CONFIGURATION',
          msg: [
            { target: did, error: 0 },
            { target: 'excluded-device', targetDesc: 'EXCLUDED_ACTION' },
          ],
        },
      ],
    });
    const plan = await planAppStudy(api, store, {
      homeId: '1',
      since: 90,
      until: 110,
      timeZone: 'Asia/Shanghai',
      deviceIds: [did],
      excludedRoomIds: [],
      excludedDeviceIds: [],
    });
    journal.push({
      kind: 'execution',
      fingerprint: 'legacy',
      entry: {
        ...row,
        userSceneId: '3',
        name: 'EXCLUDED_CONFIGURATION',
      },
    });
    await collectAppStudy(api, store, plan.planId, [], 110);
    expect(JSON.stringify(await store.readState())).not.toContain('EXCLUDED_CONFIGURATION');
    expect(JSON.stringify(journal)).not.toMatch(/EXCLUDED_|excluded-device/);
    expect(await readAppStudyProfile(store)).toMatchObject({
      configurationCoverage: { outside: 2 },
      observedExecutions: [{ knownDefinition: false, count: 1 }],
    });
  });

  it('previews a timer, blocks a changed plan, and snapshots before one disabled write', async () => {
    const { api, request } = fake();
    const cards = describeAppCards(await appCatalogue(api, '1', did));
    const plan = await prepareAppScene(
      api,
      '1',
      'automation',
      {
        name: '新规则',
        trigger: { type: 'daily', at: '22:00' },
        actions: [{ did, cardId: cards.actions[0]?.cardId }],
      },
      '1',
    );
    expect(plan.body).toMatchObject({
      enable: false,
      scene_trigger: { triggers: [{ sc_id: 12 }] },
    });
    const snapshot = vi.fn(async () => 'private-checkpoint');
    await expect(applyAppScene(api, plan, 'wrong', snapshot)).rejects.toMatchObject({
      code: 'CONFIG',
    });
    expect(snapshot).not.toHaveBeenCalled();
    const result = await applyAppScene(api, plan, plan.planId, snapshot);
    expect(result).toMatchObject({
      sceneId: '3',
      enabled: false,
      definitionConfirmed: true,
      runtimeVerified: false,
    });
    expect(snapshot).toHaveBeenCalledOnce();
    expect(request.mock.calls.filter(([path]) => path.endsWith('/Edit'))).toHaveLength(1);
    await expect(applyAppScene(api, plan, plan.planId, snapshot)).rejects.toMatchObject({
      code: 'CONFIG',
    });
  });

  it('validates state duration for device triggers and conditions using the same limits and card capability', async () => {
    const tca = sample('tca');
    const launch = {
      src: 'device',
      key: 'prop.2.1',
      protocol_type: 2,
      value_type: 4,
      name: '持续打开',
      sc_id: 20,
      value: true,
      tr_id: 8,
    };
    tca.TCA_list.model_TCA_list[0].value.launch = [
      { ...launch, can_sustained: true },
      { ...launch, sc_id: 21, name: '瞬时打开', can_sustained: false },
    ];
    const { api } = fake(tca);
    const cards = describeAppCards(await appCatalogue(api, '1', did));
    const sustainedTrigger = cards.triggers.find((card) => card.sustained);
    const sustainedCondition = cards.conditions.find((card) => card.sustained);
    const instant = cards.triggers.find((card) => !card.sustained);
    expect(sustainedTrigger && sustainedCondition && instant).toBeTruthy();
    const action = { automationId: '2', setEnabled: true };
    const body = {
      name: '状态维持示例',
      trigger: { type: 'device', did, cardId: sustainedTrigger?.cardId, durationSeconds: 86340 },
      conditions: [{ did, cardId: sustainedCondition?.cardId, durationSeconds: 60 }],
      actions: [action],
    };
    const prepare = (input: unknown) => prepareAppScene(api, '1', 'automation', input, '1');
    expect((await prepare(body)).body).toMatchObject({
      scene_trigger: { triggers: [{ duration: 86340, value_json: true }] },
      scene_condition: { conditions: [{ duration: 60, value_json: true }] },
    });
    await expect(
      prepare({ ...body, trigger: { ...body.trigger, cardId: instant?.cardId } }),
    ).rejects.toThrow(/does not support duration/);
    for (const invalid of [0, 59, 61, 86400]) {
      await expect(
        prepare({ ...body, trigger: { ...body.trigger, durationSeconds: invalid } }),
      ).rejects.toThrow(/Invalid App rule JSON/);
      await expect(
        prepare({ ...body, conditions: [{ ...body.conditions[0], durationSeconds: invalid }] }),
      ).rejects.toThrow(/Invalid App rule JSON/);
    }
    await expect(
      prepare({ ...body, trigger: { type: 'daily', at: '07:00', durationSeconds: 60 } }),
    ).rejects.toThrow(/Invalid App rule JSON/);
  });

  it('scopes toggle targets to this home and binds identity but not definition or state', async () => {
    const { api, details, simple, request } = fake();
    const current = simple.auto_scene_info_list[0];
    current.enable = true;
    const prepare = (automationId: string) =>
      prepareAppScene(
        api,
        '1',
        'automation',
        {
          name: '开关示例',
          trigger: { type: 'daily', at: '22:00' },
          actions: [{ automationId, setEnabled: false, delaySeconds: 5 }],
        },
        '1',
      );
    await expect(prepare('1')).rejects.toThrow(/target must be an App automation/);
    await expect(prepare('absent-other-home')).rejects.toThrow(/target must be an App automation/);
    const plan = await prepare('2');
    expect(appPlanPreview(plan).automationToggles).toEqual([
      {
        id: '2',
        name: current.name,
        currentEnabled: true,
        setEnabled: false,
        branch: 'then',
        delaySeconds: 5,
        impact: 'disables-enabled-automation',
      },
    ]);
    expect(plan.body).not.toHaveProperty('local_dev');
    expect(plan.body).toMatchObject({
      type: 0,
      enable: false,
      scene_action: {
        actions: [
          {
            type: 3,
            id: 0,
            from: 0,
            name: current.name,
            payload_json: { scene_id: '2', enable: false, delay_time: 5 },
          },
        ],
      },
    });
    // A target that changes its own state remains a valid target.
    details.scene_info_list[1].scene_action.actions = [
      { type: 3, payload_json: { scene_id: '2', enable: false, delay_time: 0 } },
    ];
    current.enable = false;
    expect((await prepare('2')).planId).toBe(plan.planId);
    current.name = '已改名';
    expect((await prepare('2')).planId).not.toBe(plan.planId);
    const snapshot = vi.fn(async () => null);
    await expect(applyAppScene(api, plan, plan.planId, snapshot)).rejects.toThrow(/target changed/);
    expect(snapshot).not.toHaveBeenCalled();
    expect(request.mock.calls.some(([path]) => path.endsWith('/Edit'))).toBe(false);
  });

  it.each([
    ['caption and envelope only', {}, true],
    ['target', { scene_id: '4' }, false],
    ['desired state', { enable: true }, false],
    ['delay', { delay_time: 6 }, false],
  ] as const)(
    'compares automation toggle readback by semantics (%s)',
    async (_label, changes, confirmed) => {
      const tca = sample('tca');
      tca.TCA_list.model_TCA_list[0].value.launch = [
        {
          src: 'device',
          key: 'prop.2.1',
          protocol_type: 2,
          value_type: 4,
          name: '开着',
          sc_id: 20,
          value: true,
          tr_id: 8,
        },
      ];
      const { api, details, request } = fake(tca);
      const cards = describeAppCards(await appCatalogue(api, '1', did));
      const toggle = { automationId: '2', setEnabled: false, delaySeconds: 5 };
      const plan = await prepareAppScene(
        api,
        '1',
        'automation',
        {
          name: '开关读回示例',
          trigger: { type: 'daily', at: '22:00' },
          conditions: [{ did, cardId: cards.conditions[0]?.cardId }],
          actions: [toggle],
          elseActions: [toggle],
        },
        '1',
      );
      const original = request.getMockImplementation();
      if (!original) throw new Error('Missing fake implementation');
      request.mockImplementation(async (path, body, opts) => {
        const output = await original(path, body, opts);
        if (path.endsWith('/Edit')) {
          const row = details.scene_info_list.at(-1);
          row.scene_action.actions[0].name = '服务端改写';
          const action = row.scene_else_action.actions[0];
          row.scene_else_action.actions[0] = {
            ...action,
            type: '3',
            id: 11,
            from: 1,
            name: '服务端改写',
            payload_json: JSON.stringify({
              ...action.payload_json,
              scene_id: 2,
              extra: '[]',
              ...changes,
            }),
          };
        }
        return output;
      });
      const save = vi.fn(async () => 'snapshot');
      await expect(applyAppScene(api, plan, plan.planId, save)).resolves.toMatchObject({
        enabled: false,
        definitionConfirmed: confirmed,
        runtimeVerified: false,
      });
      expect(save).toHaveBeenCalledOnce();
      expect(appPlanPreview(plan).automationToggles).toMatchObject([
        { branch: 'then' },
        { branch: 'else' },
      ]);
    },
  );

  it('lists fixed and read-only vendor and standard cards even when vendor rows need no MIoT spec', async () => {
    const raw = structuredClone(vendorCardsFixture);
    const { api } = fake(raw);
    const supported = describeAppCards(await appCatalogue(api, '1', did));
    expect(supported.actions).toMatchObject([
      {
        dialect: 'vendor',
        parameterized: false,
        command: 'set_power',
        saId: 103,
        fixedValue: 'on',
      },
      { dialect: 'vendor', parameterized: true, command: 'set_user_scene' },
      { dialect: 'miot', parameterized: false, siid: 2, piid: 1 },
      { dialect: 'vendor', parameterized: false, fixedValue: null },
      { dialect: 'vendor', parameterized: true, command: 'mode' },
      { dialect: 'vendor', parameterized: true, command: 'custom' },
      { dialect: 'vendor', parameterized: true, command: 'missing_value' },
      { dialect: 'miot', parameterized: true, command: 'set_properties' },
      { dialect: 'miot', parameterized: true, command: 'set_properties' },
      { dialect: 'miot', parameterized: true, command: 'action' },
    ]);
    expect(supported.triggers).toMatchObject([
      { key: 'event.click', dialect: 'vendor', parameterized: false },
      { key: 'event.double_click', dialect: 'vendor', parameterized: false },
      { key: 'event.long_click_press', dialect: 'vendor', parameterized: false },
      { key: 'event.custom', dialect: 'vendor', parameterized: true },
      { key: 'prop.4102', dialect: 'vendor', parameterized: true },
    ]);
    expect(supported.conditions).toMatchObject([{ key: 'prop.4102', parameterized: true }]);
    const legacy = describeAppCards(await appCatalogue(fake(raw, false).api, '1', did));
    expect(legacy.actions.filter((card) => card.dialect === 'vendor')).toEqual(
      supported.actions.filter((card) => card.dialect === 'vendor'),
    );
    expect(legacy.triggers).toEqual(supported.triggers);
    const vendorOnly = structuredClone(raw);
    const group = vendorOnly.TCA_list.model_TCA_list[0]?.value;
    if (!group) throw new Error('Missing synthetic catalogue');
    group.action_list = group.action_list.filter((card) => card.protocol_type === 1);
    const vendorApi = fake(vendorOnly).api;
    const getSpec = vi.spyOn(vendorApi.transport, 'getSpec');
    const withoutSpecLookup = describeAppCards(await appCatalogue(vendorApi, '1', did));
    expect(withoutSpecLookup.actions).toEqual(
      legacy.actions.filter((card) => card.dialect === 'vendor'),
    );
    expect(getSpec).not.toHaveBeenCalled();
  });

  it('writes exact vendor command and event bytes, keeping original selected cards only in the private snapshot', async () => {
    const raw = structuredClone(vendorCardsFixture);
    const { api, request } = fake(raw);
    const cards = describeAppCards(await appCatalogue(api, '1', did));
    const triggerId = cards.triggers[0]?.cardId;
    const actionId = cards.actions[0]?.cardId;
    const nullId = cards.actions[3]?.cardId;
    const input = {
      name: '示例厂商动作',
      trigger: { type: 'device', did, cardId: triggerId },
      actions: [
        { did, cardId: actionId, delaySeconds: 5 },
        { did, cardId: nullId },
      ],
    };
    const plan = await prepareAppScene(api, '1', 'automation', input, '1');
    expect(plan.body).toMatchObject({
      scene_trigger: {
        triggers: [{ protocol_type: 1, sc_id: 18, key: 'event.click', value_json: '' }],
      },
      scene_action: {
        actions: [
          {
            type: 0,
            id: 103,
            sa_id: 103,
            protocol_type: 1,
            from: 1,
            payload_json: {
              did,
              command: 'set_power',
              value: 'on',
              delay_time: 5,
            },
          },
          {
            type: 0,
            id: 109,
            sa_id: 109,
            protocol_type: 1,
            payload_json: { command: 'toggle', value: null },
          },
        ],
      },
    });
    expect(appPlanPreview(plan)).not.toHaveProperty('cardEvidence');
    const snapshot = vi.fn(async () => 'snapshot');
    await expect(applyAppScene(api, plan, plan.planId, snapshot)).resolves.toMatchObject({
      enabled: false,
      definitionConfirmed: true,
    });
    const group = raw.TCA_list.model_TCA_list[0]?.value;
    expect(snapshot).toHaveBeenCalledWith(
      expect.objectContaining({
        request: expect.objectContaining({
          cardEvidence: [
            { did, cardId: actionId, rawCard: group?.action_list[0] },
            { did, cardId: nullId, rawCard: group?.action_list[3] },
            { did, cardId: triggerId, rawCard: group?.launch[0] },
          ],
        }),
      }),
    );
    expect(request.mock.calls.filter(([path]) => path.endsWith('/Edit'))).toHaveLength(1);
    const payload = group?.action_list[0]?.payload;
    if (!payload) throw new Error('Missing synthetic action');
    payload.value = 'off';
    await expect(prepareAppScene(api, '1', 'automation', input, '1')).rejects.toThrow(
      /card changed/,
    );
  });

  it('blocks caller overrides and unsupported vendor or standard parameterized cards', async () => {
    const { api, request } = fake(structuredClone(vendorCardsFixture));
    const cards = describeAppCards(await appCatalogue(api, '1', did));
    const good = { did, cardId: cards.actions[0]?.cardId };
    const timer = { type: 'daily', at: '07:00' };
    const prepare = (trigger: unknown, action: unknown) =>
      prepareAppScene(
        api,
        '1',
        'automation',
        { name: '拒绝示例', trigger, actions: [action] },
        '1',
      );
    for (const card of cards.actions.filter((item) => item.parameterized)) {
      await expect(prepare(timer, { did, cardId: card.cardId })).rejects.toThrow(/read-only/);
    }
    for (const card of cards.triggers.filter((item) => item.parameterized)) {
      await expect(prepare({ type: 'device', did, cardId: card.cardId }, good)).rejects.toThrow(
        /read-only/,
      );
    }
    await expect(prepare(timer, { ...good, value: 'off' })).rejects.toThrow(/fixed vendor/);
    await expect(prepare(timer, { ...good, inputs: [] })).rejects.toThrow(/fixed vendor/);
    await expect(
      prepare({ type: 'device', did, cardId: cards.triggers[0]?.cardId, value: 'changed' }, good),
    ).rejects.toThrow(/fixed value/);
    expect(request.mock.calls.some(([path]) => path.endsWith('/Edit'))).toBe(false);
  });

  it.each([
    { id: 92 },
    { sa_id: 92 },
    { protocol_type: 2 },
    { payload_json: { command: 'wrong' } },
    { payload_json: { value: 'off' } },
  ])('does not confirm a vendor write with mismatched stored fields (%j)', async (change) => {
    const { api, request, details } = fake(structuredClone(vendorCardsFixture));
    const cardId = describeAppCards(await appCatalogue(api, '1', did)).actions[0]?.cardId;
    const plan = await prepareAppScene(
      api,
      '1',
      'automation',
      {
        name: '厂商读回示例',
        trigger: { type: 'daily', at: '07:00' },
        actions: [{ did, cardId }],
      },
      '1',
    );
    const original = request.getMockImplementation();
    if (!original) throw new Error('Missing fake implementation');
    request.mockImplementation(async (path, body, opts) => {
      const output = await original(path, structuredClone(body), opts);
      if (path.endsWith('/Edit')) {
        const row = details.scene_info_list.at(-1);
        const [action] = row.scene_action.actions;
        const { payload_json, ...envelope } = change;
        Object.assign(action, envelope, {
          payload_json: { ...action.payload_json, ...payload_json },
        });
      }
      return output;
    });
    await expect(applyAppScene(api, plan, plan.planId, async () => null)).resolves.toMatchObject({
      enabled: false,
      definitionConfirmed: false,
    });
  });

  it('writes calibrated category envelopes and shows deterministic inferred room and household scopes', async () => {
    const { api } = fakeCategory();
    const color = { commandType: 'light-color', value: 4500 };
    const brightness = { commandType: 'light-brightness', value: 50 };
    const plan = await prepareAppScene(
      api,
      '1',
      'automation',
      {
        name: '示例品类动作',
        trigger: { type: 'daily', at: '22:00' },
        actions: [
          { category: { commandType: 'light-open', subCommands: [brightness, color] } },
          { category: { commandType: 'light-close', roomId: '1001' }, delaySeconds: 5 },
          { category: { commandType: 'curtain-position', value: 50 } },
          { category: { commandType: 'curtain-open', roomId: '1001' } },
          { category: { commandType: 'curtain-close' } },
        ],
      },
      '1',
    );
    expect(plan.body).toMatchObject({
      enable: false,
      scene_action: {
        actions: [
          {
            type: 4,
            from: 4,
            id: 0,
            name: '打开,调至色温4500K,亮度50%',
            payload_json: {
              command: 'special_command',
              device_name: '全屋照明（灯光和开关）',
              value: {
                command_type: 'light-open',
                filter_dids: [],
                sub_command_list: [
                  { sub_command_type: 'light-color', value_json: 4500, value_type: 1 },
                  { sub_command_type: 'light-brightness', value_json: 50, value_type: 1 },
                ],
              },
            },
          },
          {
            type: 4,
            name: '关闭',
            payload_json: {
              delay_time: 5,
              device_name: '示例甲房照明（灯光和开关）',
              value: {
                command_type: 'light-close',
                room_id: 1001,
                filter_dids: [],
                sub_command_list: [],
              },
            },
          },
          {
            type: 4,
            name: '调节位置至50%',
            payload_json: {
              device_name: '全屋窗帘电机',
              value: {
                command_type: 'curtain-position',
                value_json: 50,
                value_type: 1,
                sub_command_list: [],
              },
            },
          },
          {
            name: '打开',
            payload_json: { device_name: '示例甲房窗帘电机', value: { sub_command_list: [] } },
          },
          {
            name: '关闭',
            payload_json: { value: { command_type: 'curtain-close', sub_command_list: [] } },
          },
        ],
      },
    });
    const actions = appPlanPreview(plan).categoryActions;
    expect(actions?.slice(0, 3)).toMatchObject([
      {
        scope: { kind: 'home' },
        evidence: 'inferred',
        affectedDevices: [
          { did: 'lamp-a', online: true },
          { did: 'lamp-b', online: false },
        ],
      },
      {
        scope: { kind: 'room', roomId: '1001', name: '示例甲房' },
        evidence: 'inferred',
        affectedDevices: [{ did: 'lamp-a', online: true }],
      },
      {
        scope: { kind: 'home' },
        evidence: 'inferred',
        affectedDevices: [{ did: 'curtain-a', online: true }],
      },
    ]);
  });

  it.each([
    { commandType: 'air-conditioner-on' },
    { commandType: 'light-open', value: 50 },
    { commandType: 'light-close', subCommands: [{ commandType: 'light-color', value: 4500 }] },
    { commandType: 'curtain-position' },
    { commandType: 'curtain-position', value: 100.5 },
    { commandType: 'curtain-position', value: 50, subCommands: [] },
    { commandType: 'light-open', subCommands: [{ commandType: 'light-color', value: 4550 }] },
    { commandType: 'light-open', subCommands: [{ commandType: 'light-color', value: 0 }] },
    { commandType: 'light-open', subCommands: [{ commandType: 'light-color', value: -2700 }] },
    { commandType: 'light-open', subCommands: [{ commandType: 'light-brightness', value: 101 }] },
    { commandType: 'light-open', subCommands: [{ commandType: 'light-brightness', value: -1 }] },
    { commandType: 'light-open', subCommands: [{ commandType: 'unknown', value: 1 }] },
    {
      commandType: 'light-open',
      subCommands: [
        { commandType: 'light-brightness', value: 1 },
        { commandType: 'light-brightness', value: 2 },
      ],
    },
    { commandType: 'light-open', roomId: 1001 },
    { commandType: 'light-open', roomId: '9007199254740992' },
    { commandType: 'light-open', roomId: '2001' },
    { commandType: 'light-open', filter_dids: ['lamp-a'] },
  ])('rejects invalid category scope or parameters (%j)', async (category) => {
    const { api, request } = fakeCategory();
    await expect(
      prepareAppScene(
        api,
        '1',
        'automation',
        {
          name: '示例参数拒绝',
          trigger: { type: 'daily', at: '07:00' },
          actions: [{ category }],
        },
        '1',
      ),
    ).rejects.toMatchObject({ code: 'CONFIG' });
    expect(request.mock.calls.some(([path]) => path.endsWith('/Edit'))).toBe(false);
  });

  it('rejects cross-page room conflicts in both preview and prewrite checks', async () => {
    const { api, request, rooms } = fakeCategory();
    const input = {
      name: '示例品类范围',
      trigger: { type: 'daily', at: '07:00' },
      actions: [{ category: { commandType: 'light-close', roomId: '1001' } }],
    };
    const preview = () => prepareAppScene(api, '1', 'automation', input, '1');
    const plan = await preview();
    const original = request.getMockImplementation();
    if (!original) throw new Error('Missing fake implementation');
    request.mockImplementation(async (path, body, opts) => {
      if (path === '/v2/homeroom/gethome_merged')
        return {
          has_more: true,
          max_id: 'next',
          homelist: [{ id: 1, name: '测试家庭', uid: 1, roomlist: rooms }],
        };
      if (path === '/v2/homeroom/get_dev_room_page')
        return { has_more: false, info: [{ id: 1, roomlist: [{ id: 1002, dids: ['lamp-a'] }] }] };
      return original(path, body, opts);
    });
    api.devices.clearCache();
    await expect(preview()).rejects.toThrow(/conflict/i);
    expect(await api.devices.roomAssignmentsComplete()).toBe(false);
    expect(await api.devices.roomAssignmentsComplete('1', ['1002'])).toBe(false);
    expect(await api.devices.roomAssignmentsComplete('1', ['1003'])).toBe(true);
    expect(await api.devices.roomAssignmentsComplete('2', ['1001'])).toBe(true);
    const save = vi.fn(async () => 'snapshot');
    await expect(applyAppScene(api, plan, plan.planId, save)).rejects.toThrow(/conflict/i);
    expect(save).not.toHaveBeenCalled();
    expect(request.mock.calls.some(([path]) => path.endsWith('/Edit'))).toBe(false);
  });

  it('binds inferred room membership to the reviewed plan and refreshes it before submitting', async () => {
    const { api, request, rooms, devices } = fakeCategory();
    const input = {
      name: '示例品类范围',
      trigger: { type: 'daily', at: '07:00' },
      actions: [{ category: { commandType: 'light-open', roomId: '1001' } }],
    };
    const plan = await prepareAppScene(api, '1', 'automation', input, '1');
    const lamp = devices.find((device) => device.did === 'lamp-a');
    if (!lamp) throw new Error('Missing synthetic device');
    lamp.isOnline = false;
    api.devices.clearCache();
    expect((await prepareAppScene(api, '1', 'automation', input, '1')).planId).toBe(plan.planId);
    const roomA = rooms[0];
    const roomB = rooms[1];
    if (!roomA || !roomB) throw new Error('Missing synthetic rooms');
    roomA.dids.push('lamp-b');
    roomB.dids = [];
    const save = vi.fn(async () => 'snapshot');
    await expect(applyAppScene(api, plan, plan.planId, save)).rejects.toThrow(/scope changed/);
    expect(save).not.toHaveBeenCalled();
    expect(request.mock.calls.some(([path]) => path.endsWith('/Edit'))).toBe(false);
    expect((await prepareAppScene(api, '1', 'automation', input, '1')).planId).not.toBe(
      plan.planId,
    );
  });

  it('previews and reads back a category action in the else branch', async () => {
    const tca = sample('tca');
    tca.TCA_list.model_TCA_list[0].value.launch = [
      {
        src: 'device',
        key: 'prop.2.1',
        protocol_type: 2,
        value_type: 4,
        name: '开着',
        sc_id: 20,
        value: true,
        tr_id: 8,
      },
    ];
    const { api } = fake(tca);
    const cards = describeAppCards(await appCatalogue(api, '1', did));
    const plan = await prepareAppScene(
      api,
      '1',
      'automation',
      {
        name: '示例否则分支',
        trigger: { type: 'daily', at: '07:00' },
        conditions: [{ did, cardId: cards.conditions[0]?.cardId }],
        actions: [{ category: { commandType: 'light-open' } }],
        elseActions: [{ category: { commandType: 'light-close' } }],
      },
      '1',
    );
    expect(appPlanPreview(plan).categoryActions).toMatchObject([
      { commandType: 'light-open', branch: 'then', order: 1 },
      { commandType: 'light-close', branch: 'else', order: 1 },
    ]);
    const result = await applyAppScene(api, plan, plan.planId, async () => null);
    expect(result.definitionConfirmed).toBe(true);
    expect((await api.view('1', result.sceneId)).structure.elseActions).toMatchObject([
      { kind: 'category', commandType: 'light-close' },
    ]);
  });

  it.each([
    [{}, 5, true],
    [{}, 0, false],
    [{ room_id: 1001 }, 5, false],
    [{ command_type: 'curtain-open' }, 5, false],
    [{ filter_dids: ['curtain-a'] }, 5, false],
    [{ value_json: 22 }, 5, false],
    [
      {
        sub_command_list: [{ sub_command_type: 'light-brightness', value_type: 1, value_json: 50 }],
      },
      5,
      false,
    ],
  ] as const)(
    'matches category readback by command, scope and parameters (%j)',
    async (change, delay, confirmed) => {
      const { api, request, details } = fakeCategory();
      const plan = await prepareAppScene(
        api,
        '1',
        'automation',
        {
          name: '示例品类读回',
          trigger: { type: 'daily', at: '07:00' },
          actions: [{ category: { commandType: 'curtain-position', value: 50 }, delaySeconds: 5 }],
        },
        '1',
      );
      const original = request.getMockImplementation();
      if (!original) throw new Error('Missing fake implementation');
      request.mockImplementation(async (path, body, opts) => {
        const response = await original(path, structuredClone(body), opts);
        if (path.endsWith('/Edit')) {
          const [action] = details.scene_info_list.at(-1).scene_action.actions;
          action.name = '服务端标签';
          action.payload_json.device_name = '改写后的品类标签';
          action.payload_json.delay_time = delay;
          Object.assign(action.payload_json.value, change);
        }
        return response;
      });
      const save = vi.fn(async () => 'snapshot');
      await expect(applyAppScene(api, plan, plan.planId, save)).resolves.toMatchObject({
        enabled: false,
        definitionConfirmed: confirmed,
      });
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({
          request: expect.objectContaining({
            categoryActions: appPlanPreview(plan).categoryActions,
          }),
        }),
      );
    },
  );

  it('writes multiple loops with monotone source IDs and a stable reviewed plan', async () => {
    const { api } = fake();
    const cardId = describeAppCards(await appCatalogue(api, '1', did)).actions[0]?.cardId;
    const member = { did, cardId };
    const input = {
      name: '示例多循环',
      trigger: { type: 'daily', at: '07:00' },
      actions: [
        {
          loop: { count: 3, intervalMinutes: 1 },
          actions: [member, { ...member, delaySeconds: 4 }],
        },
        member,
        { loop: { count: 20, intervalMinutes: 1439 }, actions: [{ ...member, delaySeconds: 15 }] },
      ],
    };
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1700000000000);
    try {
      const first = await prepareAppScene(api, '1', 'automation', input, '1');
      expect(first.body).toMatchObject({
        scene_action: {
          actions: [
            {
              type: 101,
              order: 1,
              id: 0,
              name: '',
              payload_json: {
                cycle_id: 1,
                cycle_num: 3,
                interval: 1,
                source_cycle_id: 1700000000001,
                delay_time: 0,
              },
            },
            { type: 0, order: 2, payload_json: { cycle_id: 1, delay_time: 0 } },
            { type: 0, order: 3, payload_json: { cycle_id: 1, delay_time: 4 } },
            { type: 0, order: 4 },
            {
              type: 101,
              order: 5,
              payload_json: {
                cycle_id: 2,
                cycle_num: 20,
                interval: 1439,
                source_cycle_id: 1700000000002,
                delay_time: 0,
              },
            },
            { type: 0, order: 6, payload_json: { cycle_id: 2, delay_time: 15 } },
          ],
        },
      });
      expect(appPlanPreview(first).loopActions).toMatchObject([
        {
          cycleId: 1,
          intervalMinutes: 1,
          count: 3,
          memberCount: 2,
          unbounded: false,
          members: [
            { did, delaySeconds: 0 },
            { did, delaySeconds: 4 },
          ],
        },
        { cycleId: 2, intervalMinutes: 1439, count: 20, memberCount: 1, unbounded: false },
      ]);
      clock.mockReturnValue(1700000000160);
      const second = await prepareAppScene(api, '1', 'automation', input, '1');
      expect(second.planId).toBe(first.planId);
      expect(second.body).not.toEqual(first.body);
    } finally {
      clock.mockRestore();
    }
  });

  it('requires explicit unbounded loop permission and records it only on application', async () => {
    const { api, request } = fake();
    const cardId = describeAppCards(await appCatalogue(api, '1', did)).actions[0]?.cardId;
    const input = {
      name: '示例一直循环',
      trigger: { type: 'daily', at: '07:00' },
      actions: [{ loop: { count: -1, intervalMinutes: 1 }, actions: [{ did, cardId }] }],
    };
    await expect(prepareAppScene(api, '1', 'automation', input, '1')).rejects.toThrow(
      /--allow-unbounded-loop/,
    );
    expect(request.mock.calls.some(([path]) => path.endsWith('/Edit'))).toBe(false);
    const plan = await prepareAppScene(api, '1', 'automation', input, '1', {
      allowUnboundedLoop: true,
    });
    const preview = appPlanPreview(plan);
    expect(preview.loopActions).toMatchObject([
      { unbounded: true, stop: expect.stringContaining('disabling') },
    ]);
    expect(preview).not.toHaveProperty('unboundedLoopConfirmed');
    const save = vi.fn(async () => 'snapshot');
    await expect(applyAppScene(api, plan, plan.planId, save)).resolves.toMatchObject({
      definitionConfirmed: true,
      enabled: false,
    });
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        request: expect.objectContaining({
          unboundedLoopConfirmed: true,
          cardEvidence: [expect.objectContaining({ did, cardId })],
        }),
      }),
    );
  });

  it('rejects unsupported loop shapes before any cloud write', async () => {
    const { api, request } = fake();
    const member = { did, cardId: 'a'.repeat(24) };
    const loop = (intervalMinutes: number, count: number, actions: unknown[] = [member]) => ({
      loop: { intervalMinutes, count },
      actions,
    });
    const input = { name: '拒绝循环示例', trigger: { type: 'daily', at: '07:00' } };
    const invalid = [
      { actions: [loop(0, 1)] },
      { actions: [loop(1440, 1)] },
      { actions: [loop(1, 0)] },
      { actions: [loop(1, 21)] },
      { actions: [loop(1.5, 1)] },
      { actions: [loop(1, 1, [loop(1, 2)])] },
      { actions: [loop(1, 1, [{ category: { commandType: 'light-open' } }])] },
      { actions: [loop(1, 1, [{ automationId: '2', setEnabled: true }])] },
      { actions: [loop(1, 1, [{ sceneId: '1' }])] },
      { actions: [loop(1, 1, [{ notify: { title: '示例' } }])] },
      { actions: [{ ...loop(1, 1), delaySeconds: 1 }] },
      { actions: [loop(1, 1, [])] },
      { actions: [loop(1, 1, Array(17).fill(member))] },
      { actions: Array(16).fill(loop(1, 1, Array(16).fill(member))) },
      { actions: [member], conditions: [member], elseActions: [loop(1, 1)] },
    ];
    for (const body of invalid)
      await expect(
        prepareAppScene(api, '1', 'automation', { ...input, ...body }, '1'),
      ).rejects.toMatchObject({ code: 'CONFIG' });
    await expect(
      prepareAppScene(api, '1', 'manual', { name: input.name, actions: [loop(1, 1)] }, '1'),
    ).rejects.toThrow(/loops require an automation/);
    expect(request).not.toHaveBeenCalled();
  });

  it.each(['same', 'wrong-cycle', 'wrong-delay', 'wrong-interval', 'wrong-count'] as const)(
    'compares loop readback by membership and semantics after member reshuffling (%s)',
    async (change) => {
      const { api, request, details } = fake();
      const cardId = describeAppCards(await appCatalogue(api, '1', did)).actions[0]?.cardId;
      const member = { did, cardId };
      const plan = await prepareAppScene(
        api,
        '1',
        'automation',
        {
          name: '示例循环读回',
          trigger: { type: 'daily', at: '07:00' },
          actions: [
            {
              loop: { count: 3, intervalMinutes: 1 },
              actions: [member, { ...member, delaySeconds: 5 }],
            },
            member,
            { loop: { count: 2, intervalMinutes: 7 }, actions: [member] },
          ],
        },
        '1',
      );
      const original = request.getMockImplementation();
      if (!original) throw new Error('Missing fake implementation');
      request.mockImplementation(async (path, body, opts) => {
        const response = await original(path, structuredClone(body), opts);
        if (path.endsWith('/Edit')) {
          const group = details.scene_info_list.at(-1).scene_action;
          const [head, first, second, outside, later, last] = group.actions;
          group.actions = [head, first, outside, later, last, second];
          group.actions.forEach(
            (entry: { order: number; id: number; type: number }, index: number) => {
              entry.order = index + 1;
              if (entry.type === 0) entry.id = entry.order;
            },
          );
          head.payload_json.source_cycle_id += 90;
          if (change === 'wrong-cycle') second.payload_json.cycle_id = 2;
          if (change === 'wrong-delay') second.payload_json.delay_time = 6;
          if (change === 'wrong-interval') head.payload_json.interval = 2;
          if (change === 'wrong-count') head.payload_json.cycle_num = 4;
        }
        return response;
      });
      const result = await applyAppScene(api, plan, plan.planId, async () => null);
      expect(result.definitionConfirmed).toBe(change === 'same');
      if (change === 'same') {
        const view = await api.view('1', result.sceneId);
        expect(view.structure.actions).toMatchObject([
          { kind: 'loop', actions: [{ delaySeconds: 0 }, { delaySeconds: 5 }] },
          { kind: 'device' },
          { kind: 'loop', actions: [{ delaySeconds: 0 }] },
        ]);
      }
    },
  );

  it('keeps private home location exclusively in the weather submission and stabilizes solar plans', async () => {
    const { api, request, details } = fake();
    const original = request.getMockImplementation();
    if (!original) throw new Error('Missing fake implementation');
    const location = {
      address: 'synthetic-private-marker',
      latitude: 11.2345,
      longitude: -72.9876,
    };
    request.mockImplementation(async (path, body, opts) => {
      if (path === '/v2/homeroom/gethome_merged')
        return { homelist: [{ id: 1, uid: 1, name: '示例家庭', ...location }] };
      const out = await original(path, structuredClone(body), opts);
      if (path.endsWith('/Edit')) {
        const row = details.scene_info_list.at(-1);
        row.scene_trigger.triggers[0].name = '重新显示';
        row.scene_trigger.triggers[0].value_json = '0 7 8 * * * *';
        row.scene_action.actions[0].name = '重新显示通知';
      }
      return out;
    });
    const input = {
      name: '测试天气隐私',
      trigger: { type: 'weather', weather: { event: 'sunrise', holidayFilter: 'cn_freeday' } },
      actions: [{ notify: { text: '测试通知' }, delaySeconds: 3 }],
    };
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 0, 1, 3, 59));
    try {
      const first = await prepareAppScene(api, '1', 'automation', input, '1');
      clock.mockReturnValue(Date.UTC(2026, 0, 1, 4, 1));
      const second = await prepareAppScene(api, '1', 'automation', input, '1');
      expect(second.planId).toBe(first.planId);
      location.latitude += 10;
      const changed = await prepareAppScene(api, '1', 'automation', input, '1');
      expect(changed.planId).not.toBe(first.planId);
      await expect(applyAppScene(api, changed, first.planId, vi.fn())).rejects.toMatchObject({
        code: 'CONFIG',
      });
      location.latitude = 11.2345;
      expect(first.body.scene_trigger).not.toEqual(second.body.scene_trigger);
      expect(second.body).toMatchObject({
        scene_trigger: {
          triggers: [
            {
              src: 'cloud',
              key: 'cloud.sunrise',
              sc_id: 1,
              extra_json: {
                address: location.address,
                latitude: location.latitude,
                longtitude: location.longitude,
                offset: 0,
                filter: 'cn_freeday',
                wday: [0, 1, 2, 3, 4, 5, 6],
              },
            },
          ],
        },
        scene_action: {
          actions: [
            { type: 1, payload_json: { title: '智能通知', desc: '测试通知', delay_time: 3 } },
          ],
        },
      });
      const save = vi.fn(async () => 'snapshot');
      const result = await applyAppScene(api, second, first.planId, save);
      expect(result.definitionConfirmed).toBe(true);
      const exposed = JSON.stringify([
        await api.devices.listHomes(),
        appPlanPreview(second),
        save.mock.calls,
        result,
        await api.view('1', '3'),
      ]);
      for (const value of Object.values(location)) expect(exposed).not.toContain(String(value));
      expect(exposed).not.toMatch(/"(address|latitude|longitude|longtitude)"\s*:/);
      location.address = '   ';
      const error = await prepareAppScene(api, '1', 'automation', input, '1').catch(
        (err: unknown) => err,
      );
      expect(error).toMatchObject({
        code: 'CONFIG',
        message: 'Selected home has no usable weather location',
      });
      expect(JSON.stringify(error)).not.toContain(String(location.latitude));
      expect(JSON.stringify(error)).not.toContain(String(location.longitude));
    } finally {
      clock.mockRestore();
    }
  });

  it('reports an unconfirmed weather save when the service changes a private location', async () => {
    const { api, request, details } = fake();
    const original = request.getMockImplementation();
    if (!original) throw new Error('Missing fake implementation');
    request.mockImplementation(async (path, body, opts) => {
      if (path === '/v2/homeroom/gethome_merged')
        return {
          homelist: [
            {
              id: 1,
              uid: 1,
              name: 'Example',
              address: 'PRIVATE_MARKER',
              latitude: 1.1,
              longitude: 2.2,
            },
          ],
        };
      const out = await original(path, structuredClone(body), opts);
      if (path.endsWith('/Edit'))
        details.scene_info_list.at(-1).scene_trigger.triggers[0].extra_json.latitude = 3.3;
      return out;
    });
    const plan = await prepareAppScene(
      api,
      '1',
      'automation',
      {
        name: 'Weather test',
        trigger: { type: 'weather', weather: { event: 'sunrise' } },
        actions: [{ notify: { text: 'Example' } }],
      },
      '1',
    );
    const save = vi.fn(async () => 'snapshot');
    const error = await applyAppScene(api, plan, plan.planId, save).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'NOT_CONFIRMED' });
    expect(JSON.stringify([error, save.mock.calls, appPlanPreview(plan)])).not.toMatch(
      /PRIVATE_MARKER|latitude|longtitude/,
    );
  });

  it('previews notification, voice and calendar selections while rejecting unproved combinations', async () => {
    const { api } = fake();
    const input = { name: '测试时段', actions: [{ notify: { text: '测试通知' } }] };
    const prepare = (data: object) =>
      prepareAppScene(api, '1', 'automation', { ...input, ...data }, '1');
    const timer = { type: 'daily', at: '07:13', weekdays: [4, 2] };
    const first = await prepare({ trigger: timer, activeWindow: { preset: 'night' } });
    expect(first.definition).toMatchObject({
      scene_trigger: { triggers: [{ value_json: '0 13 7 * * 2,4 *' }] },
      timewindow: { from: '0 * * * * * *', to: '0 * * * * * *', extra: 'night' },
    });
    const voice = await prepare({
      trigger: { type: 'voice', phrase: '  验证本地排程  ' },
      activeWindow: { from: '22:00', to: '05:00', holidayFilter: 'cn_workday' },
    });
    expect(voice.voiceGuidance).toMatch(/speaking/);
    expect(voice.definition).toMatchObject({
      scene_trigger: {
        triggers: [{ src: 'voice', extra_json: { voice_alias: { alias: ['验证本地排程'] } } }],
      },
      timewindow: { from: '0 0 22 * * * *', to: '0 0 5 * * * *', filter: 'cn_workday' },
    });
    for (const activeWindow of [
      { preset: 'daytime', weekdays: [0] },
      { preset: 'daytime', holidayFilter: 'cn_workday' },
      { preset: 'daytime', from: '01:00', to: '02:00' },
      { weekdays: [2], holidayFilter: 'cn_freeday' },
    ])
      await expect(prepare({ trigger: timer, activeWindow })).rejects.toMatchObject({
        code: 'CONFIG',
      });
    await expect(
      prepare({ trigger: { ...timer, holidayFilter: 'cn_workday' } }),
    ).rejects.toMatchObject({ code: 'CONFIG' });
    await expect(prepare({ trigger: { type: 'voice', phrase: '   ' } })).rejects.toMatchObject({
      code: 'CONFIG',
    });
    await expect(prepareAppScene(api, '1', 'manual', input, '1')).rejects.toThrow(
      /notifications require/,
    );
  });

  it('uses explicit home catalogue membership and falls back for omitted devices', async () => {
    const { api, request } = fake();
    const original = request.getMockImplementation();
    if (!original) throw new Error('Missing fake implementation');
    const group = sample('tca').TCA_list.model_TCA_list[0];
    request.mockImplementation(async (path, body, opts) => {
      if (path === '/home/home_device_list')
        return {
          device_info: [
            { did, model: group.model, name: '示例甲', spec_type: urn },
            { did: 'other-demo', model: group.model, name: '示例乙', spec_type: urn },
          ],
        };
      if (path.endsWith('/GetSceneTCAConfigV3')) {
        if (body.query_type === 2)
          return { TCA_list: { model_TCA_list: [{ ...group, dids: [did] }] } };
        return { TCA_list: { model_TCA_list: [{ ...group, dids: ['other-demo'] }] } };
      }
      return original(path, body, opts);
    });
    const report = await appHomeCatalogue(api, '1');
    expect(report.catalogues).toMatchObject([
      { device: { did }, catalogueSource: 'home', actions: [{}] },
      { device: { did: 'other-demo' }, catalogueSource: 'device-fallback', actions: [{}] },
    ]);
    expect(
      request.mock.calls
        .filter(([path]) => path.endsWith('/GetSceneTCAConfigV3'))
        .map(([, body]) => body.query_type),
    ).toEqual([2, 1]);
  });

  it('rejects changing a reviewed rename into deletion before snapshot or submission', async () => {
    const { api, request } = fake();
    const change = { operation: 'rename' as const, name: '新名称' };
    const plan = await prepareAppAutomationIdentity(api, '1', '2', change);
    Object.assign(change, { operation: 'delete' });
    const save = vi.fn(async () => 'snapshot');
    plan.change.operation = 'delete';
    await expect(applyAppAutomationIdentity(api, plan, plan.planId, save)).rejects.toThrow(
      /changed/,
    );
    expect(save).not.toHaveBeenCalled();
    expect(request.mock.calls.some(([, , opts]) => opts?.mutation)).toBe(false);
  });

  it('isolates the prepared and in-flight rename from caller changes', async () => {
    const { api } = fake();
    const change = { operation: 'rename' as const, name: '新名称' };
    const plan = await prepareAppAutomationIdentity(api, '1', '2', change);
    Object.assign(change, { operation: 'delete' });
    expect(plan.change.operation).toBe('rename');
    const result = await applyAppAutomationIdentity(api, plan, plan.planId, async () => {
      plan.change.operation = 'delete';
      return 'snapshot';
    });
    expect(result).toMatchObject({ changed: true, name: '新名称' });
  });

  it.each(['scene_trigger', 'scene_action'])('blocks rename without %s', async (key) => {
    const { api, details } = fake();
    const row = details.scene_info_list[1];
    for (const value of [undefined, null, {}, { triggers: [], actions: [] }]) {
      row[key] = value;
      await expect(
        prepareAppAutomationIdentity(api, '1', '2', {
          operation: 'rename',
          name: '新名称',
        }),
      ).rejects.toThrow(/incomplete/);
    }
  });

  it('keeps the revision stable when input key order changes device discovery order', async () => {
    const { api, details } = fake();
    const row = details.scene_info_list[1];
    const extra_json = { did: 'a' };
    const value_json = { did: 'b', siid: 1, piid: 1 };
    const trigger = { src: 'device', key: 'prop.1.1' };
    const plan = () => prepareAppAutomationIdentity(api, '1', '2', { operation: 'delete' });
    row.scene_trigger = { triggers: [{ ...trigger, extra_json, value_json }] };
    const before = await plan();
    row.scene_trigger = { triggers: [{ ...trigger, value_json, extra_json }] };
    expect((await plan()).planId).toBe(before.planId);
  });

  it('ignores JSON key order in object and encoded sections but binds action order', async () => {
    const { api, details } = fake();
    const row = details.scene_info_list[1];
    const plan = () => prepareAppAutomationIdentity(api, '1', '2', { operation: 'delete' });
    row.scene_action.actions.push({ type: 1, name: '通知' });
    row.tags = { second: 2, first: 1 };
    const before = await plan();
    row.tags = { first: 1, second: 2 };
    const trigger = JSON.parse(row.scene_trigger);
    row.scene_trigger = JSON.stringify({ triggers: trigger.triggers, express: trigger.express });
    expect((await plan()).planId).toBe(before.planId);
    row.scene_action.actions.reverse();
    expect((await plan()).planId).not.toBe(before.planId);
  });

  it('rejects a retained holiday filter when an edit requests every day', async () => {
    const { api, details, request } = fake();
    const row = details.scene_info_list[1];
    row.scene_trigger = JSON.parse(row.scene_trigger);
    row.scene_trigger.triggers[0].extra_json = { filter: 'cn_workday' };
    const plan = await prepareAppAutomationEdit(
      api,
      '1',
      '2',
      {
        name: row.name,
        trigger: { type: 'daily', at: '09:00' },
        actions: [{ sceneId: '1' }],
      },
      '1',
    );
    const original = request.getMockImplementation();
    if (!original) throw new Error('Missing fake implementation');
    request.mockImplementation(async (path, body, opts) => {
      const result = await original(path, body, opts);
      if (path.endsWith('/Edit'))
        details.scene_info_list[1].scene_trigger.triggers[0].extra_json.filter = 'cn_workday';
      return result;
    });
    await expect(applyAppScene(api, plan, plan.planId, async () => null)).rejects.toBeInstanceOf(
      NotConfirmedError,
    );
    expect(request.mock.calls.filter(([path]) => path.endsWith('/Edit'))).toHaveLength(1);
  });

  it('edits the existing exact automation ID, retains enable and preserves unrelated metadata', async () => {
    const { api, request, details, simple } = fake();
    const existing = details.scene_info_list[1];
    existing.enable = true;
    simple.auto_scene_info_list[0].enable = true;
    existing.create_time = '1000';
    existing.tags = { opaque: 'keep' };
    const edit = await prepareAppAutomationEdit(
      api,
      '1',
      '2',
      {
        name: existing.name,
        trigger: { type: 'daily', at: '09:00' },
        actions: [{ sceneId: '1' }],
      },
      '1',
    );
    expect(appPlanPreview(edit)).toMatchObject({
      operation: 'edit',
      sceneId: '2',
      enabled: true,
      replacesDefinition: true,
    });
    const save = vi.fn(async () => 'snapshot');
    const result = await applyAppScene(api, edit, edit.planId, save);
    expect(result).toMatchObject({ sceneId: '2', enabled: true, definitionConfirmed: true });
    const requestBody = request.mock.calls.find(([path]) => path.endsWith('/Edit'))?.[1];
    expect(requestBody).toMatchObject({
      scene_id: '2',
      enable: true,
      create_time: '1000',
      tags: { opaque: 'keep' },
    });
    expect(requestBody).not.toHaveProperty('local_dev');
    expect(requestBody).not.toHaveProperty('type');
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: 'app.automation.edit',
        before: expect.objectContaining({ id: '2', enabled: true }),
      }),
    );
  });

  it('renames from full wire details without exposing private fields or modifying the configuration', async () => {
    const { api, request, details } = fake();
    const existing = details.scene_info_list[1];
    existing.create_time = '1000';
    existing.scene_trigger = {
      triggers: [
        {
          src: 'cloud',
          key: 'cloud.sunrise',
          value_json: '0 0 7 * * * *',
          extra_json: {
            address: 'hiddenHouseMarker',
            latitude: 10.3456,
            longtitude: 45.6789,
            offset: 0,
          },
        },
      ],
    };
    existing.scene_action = {
      actions: [
        {
          type: 0,
          protocol_type: 1,
          payload_json: { did, command: 'vendor', value: ['opaque'] },
          extra_field: 'retain',
        },
      ],
    };
    const planned = await prepareAppAutomationIdentity(api, '1', '2', {
      operation: 'rename',
      name: '新名称',
    });
    const save = vi.fn(async () => 'snapshot');
    const result = await applyAppAutomationIdentity(api, planned, planned.planId, save);
    expect(result).toMatchObject({
      sceneId: '2',
      name: '新名称',
      enabled: false,
      definitionConfirmed: true,
    });
    const body = request.mock.calls.find(([path]) => path.endsWith('/Edit'))?.[1];
    expect(body).toMatchObject({
      scene_id: '2',
      name: '新名称',
      scene_action: existing.scene_action,
      scene_trigger: existing.scene_trigger,
      create_time: '1000',
    });
    for (const output of [appAutomationIdentityPreview(planned), save.mock.calls, result])
      expect(JSON.stringify(output)).not.toMatch(/hiddenHouseMarker|10\.3456|45\.6789/);
  });

  it('binds the set of incoming references independently of list order', async () => {
    const { api, simple, details } = fake();
    for (const id of ['7', '5']) {
      const summary = { scene_id: id, name: `引用规则 ${id}`, enable: false };
      simple.auto_scene_info_list.push(summary);
      details.scene_info_list.push({
        ...summary,
        scene_action: {
          actions: [{ type: 3, payload_json: { scene_id: '2', enable: true, delay_time: 0 } }],
        },
      });
    }
    const review = () => prepareAppAutomationIdentity(api, '1', '2', { operation: 'delete' });
    const before = await review();
    expect(before.referencedBy.map((ref) => ref.id)).toEqual(['5', '7']);
    simple.auto_scene_info_list.reverse();
    expect((await review()).planId).toBe(before.planId);
    simple.auto_scene_info_list.shift();
    details.scene_info_list.pop();
    expect((await review()).planId).not.toBe(before.planId);
  });

  it('keeps incoming references visible and confirms a deletion by exact absence', async () => {
    const { api, simple, details, request } = fake();
    const exactId = '9007199254740993';
    simple.auto_scene_info_list[0].scene_id = exactId;
    details.scene_info_list[1].scene_id = exactId;
    simple.auto_scene_info_list.push({ scene_id: '4', name: '引用规则' });
    details.scene_info_list.push({
      scene_id: '4',
      name: '引用规则',
      enable: false,
      scene_action: {
        actions: [
          { type: 3, payload_json: '{"scene_id":9007199254740993,"enable":true,"delay_time":0}' },
        ],
      },
    });
    const plan = await prepareAppAutomationIdentity(api, '1', exactId, { operation: 'delete' });
    expect(appAutomationIdentityPreview(plan)).toMatchObject({
      operation: 'delete',
      sceneId: exactId,
      referencedBy: [{ id: '4', kind: 'automation' }],
    });
    const save = vi.fn(async () => 'snapshot');
    await expect(applyAppAutomationIdentity(api, plan, plan.planId, save)).resolves.toMatchObject({
      sceneId: exactId,
      deleted: true,
      status: 'readback',
    });
    expect(request.mock.calls.filter(([path]) => path.endsWith('/Delete'))).toEqual([
      [
        expect.stringMatching(/Delete$/),
        { app_version: 14, scene_id: exactId, home_id: '1', owner_uid: 1 },
        { mutation: true },
      ],
    ]);
    expect(await api.view('1', '4', 'automation')).toMatchObject({
      references: [{ id: exactId, status: 'missing' }],
    });
  });

  it('refuses to resend opaque large numbers in an existing App definition', async () => {
    const { api, request, details } = fake();
    details.scene_info_list[1].tags = { opaque: Number.MAX_SAFE_INTEGER + 2 };
    await expect(
      prepareAppAutomationIdentity(api, '1', '2', {
        operation: 'rename',
        name: 'Example replacement name',
      }),
    ).rejects.toMatchObject({ code: 'SCHEMA' });
    expect(request.mock.calls.filter(([path]) => path.endsWith('/Edit'))).toHaveLength(0);
  });

  it.each(['changed', 'added', 'removed'] as const)(
    'detects opaque metadata %s during rename',
    async (change) => {
      const { api, request, details } = fake();
      details.scene_info_list[1].tags = { initial: true };
      const plan = await prepareAppAutomationIdentity(api, '1', '2', {
        operation: 'rename',
        name: 'Example replacement name',
      });
      const original = request.getMockImplementation();
      if (!original) throw new Error('Missing fake implementation');
      request.mockImplementation(async (path, body, opts) => {
        const out = await original(path, body, opts);
        if (path.endsWith('/Edit')) {
          const row = details.scene_info_list[1];
          if (change === 'changed') row.tags.initial = false;
          if (change === 'added') row.opaqueBehavior = true;
          if (change === 'removed') Reflect.deleteProperty(row, 'tags');
        }
        return out;
      });
      await expect(
        applyAppAutomationIdentity(api, plan, plan.planId, async () => null),
      ).rejects.toMatchObject({ code: 'NOT_CONFIRMED' });
    },
  );

  it('rejects a stale mutation review before snapshots and blocks targeting a different scene type', async () => {
    const { api, details, request } = fake();
    const plan = await prepareAppAutomationIdentity(api, '1', '2', { operation: 'delete' });
    details.scene_info_list[1].update_time = '1003';
    const save = vi.fn(async () => 'snapshot');
    await expect(applyAppAutomationIdentity(api, plan, plan.planId, save)).rejects.toThrow(
      /changed/,
    );
    await expect(
      prepareAppAutomationIdentity(api, '1', '1', { operation: 'delete' }),
    ).rejects.toThrow(/not an App automation/);
    expect(save).not.toHaveBeenCalled();
    expect(request.mock.calls.some(([path]) => path.endsWith('/Delete'))).toBe(false);
  });

  it('reconciles an uncertain delete without resending the request', async () => {
    const { api, request } = fake();
    const plan = await prepareAppAutomationIdentity(api, '1', '2', { operation: 'delete' });
    const impl = request.getMockImplementation();
    if (!impl) throw new Error('Missing fake implementation');
    request.mockImplementation(async (path, body, opts) => {
      const outcome = await impl(path, body, opts);
      if (path.endsWith('/Delete')) throw new NotConfirmedError('test lost reply');
      return outcome;
    });
    await expect(
      applyAppAutomationIdentity(api, plan, plan.planId, async () => 'snapshot'),
    ).resolves.toMatchObject({ deleted: true });
    expect(request.mock.calls.filter(([path]) => path.endsWith('/Delete'))).toHaveLength(1);
  });

  it('binds same-second hidden definition changes without exposing them', async () => {
    const { api, details } = fake();
    details.scene_info_list[1].tags = { opaque: 'first-value' };
    const plan = await prepareAppAutomationIdentity(api, '1', '2', { operation: 'delete' });
    details.scene_info_list[1].tags.opaque = 'new-value';
    await expect(
      applyAppAutomationIdentity(api, plan, plan.planId, async () => null),
    ).rejects.toThrow(/changed/);
    const fresh = await prepareAppAutomationIdentity(api, '1', '2', { operation: 'delete' });
    expect(fresh.planId).not.toBe(plan.planId);
    expect(JSON.stringify(appAutomationIdentityPreview(fresh))).not.toContain('new-value');
  });

  it('rejects an existing automation when summary and full detail names disagree', async () => {
    const { api, details } = fake();
    details.scene_info_list[1].name = 'Different detail name';
    await expect(
      prepareAppAutomationIdentity(api, '1', '2', { operation: 'delete' }),
    ).rejects.toThrow(/disagree/);
  });

  it.each(['wrong-id', 'lost', 'different-creation-time'] as const)(
    'reports an uncertain in-place edit as not confirmed (%s)',
    async (problem) => {
      const { api, request, details } = fake();
      const plan = await prepareAppAutomationEdit(
        api,
        '1',
        '2',
        {
          name: details.scene_info_list[1].name,
          trigger: { type: 'daily', at: '09:00' },
          actions: [{ sceneId: '1' }],
        },
        '1',
      );
      const original = request.getMockImplementation();
      if (!original) throw new Error('Missing fake implementation');
      request.mockImplementation(async (path, body, opts) => {
        if (!path.endsWith('/Edit')) return original(path, body, opts);
        if (problem === 'lost') throw new NotConfirmedError('test lost reply without saving');
        await original(path, body, opts);
        if (problem === 'different-creation-time') {
          details.scene_info_list[1].create_time = '1005';
          return { scene_id: '2' };
        }
        return { scene_id: '4' };
      });
      await expect(
        applyAppScene(api, plan, plan.planId, async () => 'snapshot'),
      ).rejects.toMatchObject({ code: 'NOT_CONFIRMED', details: { sceneId: '2' } });
      expect(request.mock.calls.filter(([path]) => path.endsWith('/Edit'))).toHaveLength(1);
    },
  );

  it.each([false, true])(
    'does not confirm deletion while full detail still contains the target (foreign home %s)',
    async (foreignHome) => {
      const { api, request, simple, details } = fake();
      const plan = await prepareAppAutomationIdentity(api, '1', '2', { operation: 'delete' });
      const impl = request.getMockImplementation();
      if (!impl) throw new Error('Missing fake implementation');
      request.mockImplementation(async (path, body, opts) => {
        if (!path.endsWith('/Delete')) return impl(path, body, opts);
        simple.auto_scene_info_list.length = 0;
        if (foreignHome) details.scene_info_list[1].home_id = '3';
        return true;
      });
      await expect(
        applyAppAutomationIdentity(api, plan, plan.planId, async () => 'snapshot'),
      ).rejects.toMatchObject({
        code: 'NOT_CONFIRMED',
        details: { sceneId: '2', snapshot: 'snapshot' },
      });
      expect(request.mock.calls.filter(([path]) => path.endsWith('/Delete'))).toHaveLength(1);
    },
  );

  it('binds transitive manual actions to a reviewed plan and rechecks before mutation', async () => {
    const { api, request, simple, details } = fake();
    simple.manual_scene_info_list.push({ scene_id: '4', name: 'Nested' });
    const nestedAction = {
      type: 0,
      payload_json: {
        did,
        command: 'set_properties',
        value: [{ did, siid: 2, piid: 1, value: false }],
      },
    };
    details.scene_info_list.push({
      scene_id: '4',
      name: 'Nested',
      scene_action: { actions: [nestedAction] },
    });
    details.scene_info_list[0].scene_action.actions.push({
      type: 2,
      payload_json: { scene_id: '4' },
    });
    const input = {
      name: '测试引用',
      trigger: { type: 'daily', at: '22:00' },
      actions: [{ sceneId: '1' }],
    };
    const plan = await prepareAppScene(api, '1', 'automation', input, '1');
    expect(appPlanPreview(plan).referencedScenes.map((scene) => scene.id)).toEqual(['1', '4']);
    expect(JSON.stringify(appPlanPreview(plan))).not.toContain('SYNTHETIC_SECRET');
    const firstValue = nestedAction.payload_json.value[0];
    if (!firstValue) throw new Error('Missing fixture value');
    firstValue.value = true;
    const current = await prepareAppScene(api, '1', 'automation', input, '1');
    expect(current.planId).not.toBe(plan.planId);
    const save = vi.fn(async () => null);
    await expect(applyAppScene(api, plan, plan.planId, save)).rejects.toThrow(/changed/);
    expect(save).not.toHaveBeenCalled();
    expect(request.mock.calls.some(([path]) => path.endsWith('/Edit'))).toBe(false);
  });

  it('reconciles a lost create acknowledgement through a fresh definition read', async () => {
    const { api, request, details, simple } = fake();
    const plan = await prepareAppScene(
      api,
      '1',
      'automation',
      {
        name: '对账测试',
        trigger: { type: 'daily', at: '22:00' },
        actions: [{ sceneId: '1' }],
      },
      '1',
    );
    const original = request.getMockImplementation();
    if (!original) throw new Error('Missing fake implementation');
    request.mockImplementation(async (path, body, opts) => {
      if (!path.endsWith('/Edit')) return original(path, body, opts);
      simple.auto_scene_info_list.push({ scene_id: 3, name: body.name, enable: false });
      details.scene_info_list.push({ ...body, scene_id: 3 });
      throw new NotConfirmedError('synthetic timeout');
    });
    await expect(applyAppScene(api, plan, plan.planId, async () => null)).resolves.toMatchObject({
      sceneId: '3',
      definitionConfirmed: true,
    });
  });

  it('reads back App enable and device rename and snapshots the old value', async () => {
    const { api } = fake();
    const snapshot = vi.fn(async () => 'snapshot');
    await expect(setAppAutomationEnabled(api, '1', '2', true, snapshot)).resolves.toMatchObject({
      changed: true,
      enabled: true,
    });
    await expect(renameCloudDevice(api, '1', did, '新名称', snapshot)).resolves.toMatchObject({
      changed: true,
      name: '新名称',
    });
    expect(snapshot).toHaveBeenLastCalledWith(
      expect.objectContaining({ before: { name: '示例设备' } }),
    );
    await expect(renameCloudDevice(api, '1', did, '新名称', snapshot)).resolves.toMatchObject({
      changed: false,
    });
    expect(snapshot).toHaveBeenCalledTimes(2);
  });

  it('refuses to enable from a summary when the exact full definition is absent', async () => {
    const { api, request, details } = fake();
    details.scene_info_list.pop();
    const save = vi.fn(async () => null);
    await expect(setAppAutomationEnabled(api, '1', '2', true, save)).rejects.toMatchObject({
      code: 'SCHEMA',
    });
    expect(save).not.toHaveBeenCalled();
    expect(request.mock.calls.filter(([path]) => path.endsWith('/SetSceneStatus'))).toHaveLength(0);
  });

  it('returns App execution placement from the applicable readback for changes and no-ops', async () => {
    const { api, request, details } = fake();
    const row = details.scene_info_list[1];
    Object.assign(row, { type: 0, local_dev: '', create_time: '1000', update_time: '1000' });
    const original = request.getMockImplementation();
    if (!original) throw new Error('Missing fake implementation');
    request.mockImplementation(async (path, body, opts) => {
      const response = await original(path, body, opts);
      if (path.endsWith('/SetSceneStatus') && body.enable)
        Object.assign(row, { type: 1, local_dev: 'demo-hub', update_time: '1001' });
      return response;
    });
    const save = vi.fn(async () => 'snapshot');
    const setEnabled = (enabled: boolean) => setAppAutomationEnabled(api, '1', '2', enabled, save);
    const local = { location: 'local', executorDid: 'demo-hub', evidence: 'stored-metadata' };
    await expect(setEnabled(false)).resolves.toMatchObject({
      enabled: false,
      changed: false,
      snapshot: null,
      execution: { location: 'unmatched', executorDid: null, evidence: 'stored-metadata' },
    });
    await expect(setEnabled(true)).resolves.toMatchObject({
      enabled: true,
      changed: true,
      execution: local,
    });
    await expect(setEnabled(true)).resolves.toMatchObject({
      enabled: true,
      changed: false,
      snapshot: null,
      execution: local,
    });
    await expect(setEnabled(false)).resolves.toMatchObject({
      enabled: false,
      changed: true,
      execution: local,
    });
    await expect(setEnabled(false)).resolves.toMatchObject({
      enabled: false,
      changed: false,
      execution: local,
    });
    expect(save).toHaveBeenCalledTimes(2);
    const writes = request.mock.calls.filter(([path]) => path.endsWith('/SetSceneStatus'));
    expect(writes).toHaveLength(2);
    for (const [, body] of writes) {
      expect(body).not.toHaveProperty('type');
      expect(body).not.toHaveProperty('local_dev');
    }
  });

  it('keeps the current not-confirmed error when App state cannot be read after a write', async () => {
    const { api, request } = fake();
    const original = request.getMockImplementation();
    if (!original) throw new Error('Missing fake implementation');
    let submitted = false;
    request.mockImplementation(async (path, body, opts) => {
      if (submitted && path.endsWith('/GetSceneList')) throw new Error('readback unavailable');
      if (path.endsWith('/SetSceneStatus')) submitted = true;
      return original(path, body, opts);
    });
    await expect(
      setAppAutomationEnabled(api, '1', '2', true, async () => 'snapshot'),
    ).rejects.toMatchObject({ code: 'NOT_CONFIRMED', details: { snapshot: 'snapshot' } });
    expect(request.mock.calls.filter(([path]) => path.endsWith('/SetSceneStatus'))).toHaveLength(1);
  });

  it('preserves the string match of a virtual receive card when a localized alias is empty', async () => {
    const { api, request } = fake();
    api.transport.getSpec = async () => ({
      type: urn,
      description: 'virtual demo',
      services: [
        {
          iid: 4,
          type: 'urn:miot-spec-v2:service:virtual-service:00000001:demo:1',
          description: 'virtual service',
          properties: [
            {
              iid: 1,
              type: 'urn:miot-spec-v2:property:virtual-param:00000001:demo:1',
              description: 'virtual parameter',
              format: 'string',
              access: [],
            },
          ],
          events: [
            {
              iid: 1,
              type: 'urn:miot-spec-v2:event:virtual-event:00000001:demo:1',
              description: 'virtual event',
              arguments: [1],
            },
          ],
        },
      ],
    });
    const original = request.getMockImplementation();
    if (!original) throw new Error('Missing fake implementation');
    request.mockImplementation(async (path, body, options) => {
      if (!path.endsWith('/GetSceneTCAConfigV3')) return original(path, body, options);
      return {
        TCA_list: {
          model_TCA_list: [
            {
              model: 'demo.switch.sample',
              value: {
                launch: [
                  {
                    src: 'device',
                    sc_id: '2',
                    protocol_type: 2,
                    value_type: 6,
                    key: 'event.demo.switch.sample.4.1',
                    name: '虚拟事件',
                    name_when_v2: '',
                    plug_id: 'set_if_param',
                    value: {
                      sub_props: {
                        attr: [
                          { key: 'prop.demo.switch.sample.4.1', value: '默认文本', value_type: 5 },
                        ],
                      },
                    },
                  },
                ],
              },
            },
          ],
        },
        has_more: false,
        max_did: '',
      };
    });
    const cards = describeAppCards(await appCatalogue(api, '1', did));
    const card = cards.triggers.find((card) => card.virtualEvent);
    expect(card?.key).toBe('event.4.1');
    const plan = await prepareAppScene(
      api,
      '1',
      'automation',
      {
        name: 'virtual receive',
        actions: [{ sceneId: '1' }],
        trigger: { type: 'device', did, cardId: card?.cardId, value: 'exact-signal' },
      },
      '1',
    );
    expect(plan.body.scene_trigger).toMatchObject({
      triggers: [
        {
          value_type: 6,
          value_json: { sub_props: { attr: [{ value: 'exact-signal', value_type: 5 }] } },
        },
      ],
    });
  });

  it('uses only hosts on the selected direct LAN and removes its own address', () => {
    const host = (subnet: number, last: number) => [192, 168, subnet, last].join('.');
    const local = {
      address: host(0, 1),
      cidr: `${host(0, 1)}/30`,
      internal: false,
      family: 'IPv4',
      mac: '',
      netmask: [255, 255, 255, 252].join('.'),
    } as const;
    expect(directLanHosts(`${host(0, 0)}/30`, { lan: [local] })).toEqual([host(0, 2)]);
    expect(() => directLanHosts(`${host(10, 0)}/24`, { lan: [local] })).toThrow(/outside/);
  });

  it('discovers locally without a cloud client and rechecks an unverified cloud address', async () => {
    const address = (last: number) => [192, 168, 0, last].join('.');
    const network = `${address(0)}/30`;
    const interfaces = {
      lan: [
        {
          address: address(1),
          cidr: network,
          internal: false,
          family: 'IPv4' as const,
          mac: '',
          netmask: [255, 255, 255, 252].join('.'),
        },
      ],
    };
    const candidate = `http://${address(2)}:8086`;
    const page = () =>
      new Response('<head><title>米家自动化极客版</title></head>', {
        headers: { 'content-type': 'text/html', 'x-mijia-geek-version': '1.0' },
      });
    const localFetch = vi.fn<typeof fetch>(async () => page());
    const local = await discoverLanGateways(
      { cidr: network, ports: [8086] },
      localFetch,
      interfaces,
    );
    expect(local).toEqual({
      state: 'verified',
      limited: true,
      candidates: [{ baseUrl: candidate, source: 'lan', verified: true }],
    });
    const { api, request } = fake();
    const original = request.getMockImplementation();
    if (!original) throw new Error('Missing fake implementation');
    request.mockImplementation((path, body, options) =>
      path.startsWith('/home/rpc/')
        ? Promise.resolve({ url: candidate })
        : original(path, body, options),
    );
    const retry = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('pending', { status: 503 }))
      .mockImplementation(async () => page());
    expect(
      await discoverAppGateways(
        api,
        {
          homeId: '1',
          gatewayDid: did,
          lanCidr: network,
          ports: [8086],
        },
        retry,
        interfaces,
      ),
    ).toMatchObject({
      state: 'verified',
      candidates: [{ source: 'mijia-cloud', did, verified: true, verifiedByLan: true }],
    });
    expect(retry).toHaveBeenCalledTimes(2);
  });

  it('collects an independent App profile, keeps evidence separate, and resumes without duplication', async () => {
    const { api } = fake();
    const { store } = memoryStudy();
    const plan = await planAppStudy(api, store, {
      homeId: '1',
      since: 90,
      until: 110,
      timeZone: 'Asia/Shanghai',
      excludedDeviceIds: [],
      excludedRoomIds: [],
    });
    await expect(collectAppStudy(api, store, 'wrong', [], 110)).rejects.toMatchObject({
      code: 'CONFIG',
    });
    expect(
      await collectAppStudy(
        api,
        store,
        plan.planId,
        [{ sceneId: '2', time: 100, statement: '用户说明' }],
        110,
      ),
    ).toMatchObject({ added: 3 });
    expect(await collectAppStudy(api, store, plan.planId, [], 110)).toMatchObject({ added: 0 });
    expect(await readAppStudyProfile(store)).toMatchObject({
      source: 'app',
      coverage: 'bounded',
      observedExecutions: [
        { sceneId: '2', knownDefinition: true, count: 2, statusCounts: { success: 1, unknown: 1 } },
      ],
      userClarifications: [{ statement: '用户说明' }],
    });
  });

  function fakeSpeaker(groupIndex: 0 | 1) {
    const tca = structuredClone(speakerTtsFixture);
    const group = tca.TCA_list.model_TCA_list[groupIndex];
    if (!group) throw new Error('Missing speaker fixture group');
    const speakerDid = groupIndex === 0 ? 'speaker-vendor-1' : 'speaker-miot-1';
    const speakerModel = group.model;
    const speakerUrn = `urn:miot-spec-v2:device:speaker:0000A015:${speakerModel.replaceAll('.', '-')}:1`;
    const simple = structuredClone(listFixture);
    const details = structuredClone(detailsFixture);
    const request = vi.fn(async (path: string, body: Record<string, unknown>) => {
      if (path === '/v2/homeroom/gethome_merged')
        return { homelist: [{ id: 1, name: '示例家庭', uid: 1 }] };
      if (path === '/home/home_device_list')
        return {
          device_info: [
            {
              did: speakerDid,
              name: '示例音箱',
              model: speakerModel,
              spec_type: speakerUrn,
              home_id: '1',
            },
          ],
          has_more: false,
        };
      if (path === '/v2/device/device_info')
        return {
          list: [
            {
              did: speakerDid,
              name: '示例音箱',
              model: speakerModel,
              spec_type: speakerUrn,
              home_id: '1',
            },
          ],
        };
      if (!path.startsWith(APP_SCENE_SERVICE)) throw new Error(`unexpected path: ${path}`);
      switch (path.slice(APP_SCENE_SERVICE.length)) {
        case 'GetSimpleSceneList':
          return simple;
        case 'GetSceneList':
          return details;
        case 'GetSceneTCAConfigV3':
          return {
            ...tca,
            TCA_list: { model_TCA_list: [group] },
          };
        case 'Edit': {
          simple.auto_scene_info_list.push({ scene_id: 99, name: body.name, enable: false });
          details.scene_info_list.push({ ...body, scene_id: 99 });
          return { scene_id: 99 };
        }
        default:
          throw new Error(`unexpected fake route: ${path}`);
      }
    });
    const getSpec = async () => ({
      type: speakerUrn,
      description: 'speaker',
      services: [
        {
          iid: 7,
          type: 'urn:miot-spec-v2:service:intelligent-speaker:0000789B:demo:1',
          description: 'intelligent-speaker',
          properties: [
            {
              iid: 1,
              type: 'urn:miot-spec-v2:property:text-content:000000FA:demo:1',
              description: 'text-content',
              format: 'string',
              access: [],
            },
            {
              iid: 2,
              type: 'urn:miot-spec-v2:property:silent-execution:000000FB:demo:1',
              description: 'silent-execution',
              format: 'bool',
              access: [],
            },
          ],
          actions: [
            {
              iid: 3,
              type: 'urn:miot-spec-v2:action:play-text:00002841:demo:1',
              description: 'play-text',
              in: [1],
              out: [],
            },
            {
              iid: 4,
              type: 'urn:miot-spec-v2:action:execute-text-directive:00002842:demo:1',
              description: 'execute-text-directive',
              in: [1, 2],
              out: [],
            },
          ],
        },
      ],
    });
    return {
      api: new AppAutomationClient({ request, getSpec }, { mutationKey: 'synthetic-key' }),
      did: speakerDid,
      request,
    };
  }

  it('compiles and confirms verified vendor speaker TTS cards while keeping custom_directives read-only', async () => {
    const { api, did: speakerDid, request } = fakeSpeaker(0);
    const cards = describeAppCards(await appCatalogue(api, '1', speakerDid));
    expect(cards.actions).toMatchObject([
      {
        dialect: 'vendor',
        parameterized: false,
        command: 'tts',
        saId: 3202,
        inputs: [{ name: 'text', format: 'string', textLimit: 500 }],
      },
      {
        dialect: 'vendor',
        parameterized: false,
        command: 'act_player_tts',
        saId: 2395,
        inputs: [{ name: 'text', format: 'string', textLimit: 500 }],
      },
      {
        dialect: 'vendor',
        parameterized: true,
        command: 'custom_directives',
        saId: 3212,
      },
    ]);
    const ttsArray = cards.actions[0]?.cardId;
    const ttsString = cards.actions[1]?.cardId;
    const directives = cards.actions[2]?.cardId;
    if (!ttsArray || !ttsString || !directives) throw new Error('Missing vendor speaker cards');

    const plan = await prepareAppScene(
      api,
      '1',
      'automation',
      {
        name: '音箱播报示例',
        trigger: { type: 'daily', at: '08:00' },
        actions: [
          { did: speakerDid, cardId: ttsArray, inputs: ['门已开启'], delaySeconds: 10 },
          { did: speakerDid, cardId: ttsString, inputs: ['欢迎回家'] },
        ],
      },
      '1',
    );
    expect(plan.body.scene_action).toMatchObject({
      actions: [
        {
          id: 3202,
          sa_id: 3202,
          protocol_type: 1,
          payload_json: { command: 'tts', value: ['门已开启'], delay_time: 10 },
        },
        {
          id: 2395,
          sa_id: 2395,
          protocol_type: 1,
          payload_json: {
            command: 'act_player_tts',
            plug_id: 'action_tts',
            value: '欢迎回家',
            delay_time: 0,
          },
        },
      ],
    });
    expect(plan.body.scene_action.actions[0].payload_json).not.toHaveProperty('plug_id');
    const save = vi.fn(async () => 'snapshot');
    await expect(applyAppScene(api, plan, plan.planId, save)).resolves.toMatchObject({
      enabled: false,
      definitionConfirmed: true,
    });
    await expect(
      prepareAppScene(
        api,
        '1',
        'automation',
        {
          name: '拒绝自定义指令',
          trigger: { type: 'daily', at: '08:00' },
          actions: [{ did: speakerDid, cardId: directives, inputs: ['打开空调'] }],
        },
        '1',
      ),
    ).rejects.toThrow(/read-only/);
    for (const bad of [
      { did: speakerDid, cardId: ttsArray, value: '门已开启' },
      { did: speakerDid, cardId: ttsArray, inputs: [] },
      { did: speakerDid, cardId: ttsArray, inputs: ['   '] },
      { did: speakerDid, cardId: ttsArray, inputs: ['x'.repeat(501)] },
      { did: speakerDid, cardId: ttsArray, inputs: ['a', 'b'] },
    ]) {
      await expect(
        prepareAppScene(
          api,
          '1',
          'automation',
          { name: '非法播报', trigger: { type: 'daily', at: '08:00' }, actions: [bad] },
          '1',
        ),
      ).rejects.toThrow();
    }
    expect(request.mock.calls.filter(([path]) => path.endsWith('/Edit'))).toHaveLength(1);
  });

  it('compiles and confirms MIoT play-text and execute-text-directive cards with empty or placeholder templates', async () => {
    const { api, did: speakerDid } = fakeSpeaker(1);
    const cards = describeAppCards(await appCatalogue(api, '1', speakerDid));
    expect(cards.actions.every((card) => card.parameterized === false)).toBe(true);
    const [playEmpty, playPlaceholder, dirEmpty, dirPlaceholder] = cards.actions.map(
      (c) => c.cardId,
    );
    if (!playEmpty || !playPlaceholder || !dirEmpty || !dirPlaceholder)
      throw new Error('Missing MIoT speaker cards');

    const plan = await prepareAppScene(
      api,
      '1',
      'automation',
      {
        name: 'MIoT 音箱示例',
        trigger: { type: 'daily', at: '08:30' },
        actions: [
          { did: speakerDid, cardId: playEmpty, inputs: ['早上好'] },
          { did: speakerDid, cardId: playPlaceholder, inputs: ['出门提醒'] },
          { did: speakerDid, cardId: dirEmpty, inputs: ['打开客厅灯', false] },
          { did: speakerDid, cardId: dirPlaceholder, inputs: ['关掉空调', true] },
        ],
      },
      '1',
    );
    expect(
      plan.body.scene_action.actions.map((a: { payload_json: unknown }) => a.payload_json),
    ).toMatchObject([
      {
        command: 'action',
        value: { siid: 7, aiid: 3, in: [{ did: speakerDid, piid: 1, value: '早上好' }] },
      },
      {
        command: 'action',
        value: { siid: 7, aiid: 3, in: [{ did: speakerDid, piid: 1, value: '出门提醒' }] },
      },
      {
        command: 'action',
        value: {
          siid: 7,
          aiid: 4,
          in: [
            { did: speakerDid, piid: 1, value: '打开客厅灯' },
            { did: speakerDid, piid: 2, value: false },
          ],
        },
      },
      {
        command: 'action',
        value: {
          siid: 7,
          aiid: 4,
          in: [
            { did: speakerDid, piid: 1, value: '关掉空调' },
            { did: speakerDid, piid: 2, value: true },
          ],
        },
      },
    ]);
    await expect(
      applyAppScene(
        api,
        plan,
        plan.planId,
        vi.fn(async () => 'snapshot'),
      ),
    ).resolves.toMatchObject({ enabled: false, definitionConfirmed: true });
    await expect(
      prepareAppScene(
        api,
        '1',
        'automation',
        {
          name: '错误指令参数',
          trigger: { type: 'daily', at: '08:30' },
          actions: [{ did: speakerDid, cardId: dirEmpty, inputs: ['测试', 'not-bool'] }],
        },
        '1',
      ),
    ).rejects.toThrow();
  });
});
