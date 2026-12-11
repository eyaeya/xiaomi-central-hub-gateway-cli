import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  APP_SCENE_SERVICE,
  AppAutomationClient,
  NotConfirmedError,
  appCatalogue,
  appHistoryAttributor,
  appPlanPreview,
  applyAppScene,
  collectAppStudy,
  describeAppCards,
  directLanHosts,
  discoverAppGateways,
  discoverLanGateways,
  planAppStudy,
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

const sample = (name: string) =>
  JSON.parse(
    readFileSync(
      new URL(
        `../../../../../fixtures/responses/cloud-app/${name}-synthetic.json`,
        import.meta.url,
      ),
      'utf8',
    ),
  );
const did = 'device-demo';
const urn = 'urn:miot-spec-v2:device:outlet:0000A002:demo:1';
function fake() {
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
        return { device_info: [{ did, model: 'demo.switch.sample', name, spec_type: urn }] };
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
          return sample('tca');
        case 'Edit':
          simple.auto_scene_info_list.push({ scene_id: 3, name: body.name, enable: false });
          details.scene_info_list.push({ ...body, scene_id: 3 });
          return { scene_id: 3 };
        case 'SetSceneStatus':
          details.scene_info_list.find(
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
  return { api: new AppAutomationClient(transport), request, history, simple, details };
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

  it('deduplicates a saturated timestamp, preserves gaps, and rejects devices outside the home', async () => {
    const { api, history } = fake();
    const row = sample('history').history[0];
    history.mockResolvedValueOnce({ history: Array(50).fill(row) });
    history.mockResolvedValueOnce({ history: Array(50).fill(row) });
    history.mockResolvedValueOnce({ history: [] });
    const result = await api.history({ homeId: '1', since: 90, until: 101 });
    expect(result.records).toHaveLength(1);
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
});
