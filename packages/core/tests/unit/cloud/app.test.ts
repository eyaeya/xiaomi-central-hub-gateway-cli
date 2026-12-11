import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  APP_SCENE_SERVICE,
  AppAutomationClient,
  NotConfirmedError,
  appCatalogue,
  applyAppScene,
  collectAppStudy,
  describeAppCards,
  directLanHosts,
  planAppStudy,
  prepareAppScene,
  readAppStudyProfile,
  renameCloudDevice,
  setAppAutomationEnabled,
} from '../../../src/index.js';
import type { HabitLearningStudyTransaction } from '../../../src/usecases/habit-learning-store.js';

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
  const history = vi.fn(async () => log);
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
      if (path === '/scene/history') return history();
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

describe('Mi Home App workflows', () => {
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
    const { api, history } = fake();
    const exact = (BigInt(Number.MAX_SAFE_INTEGER) + 18n).toString();
    const rounded = String(Number(exact));
    const row = sample('history').history[0];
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

  it('collects an independent App profile, keeps evidence separate, and resumes without duplication', async () => {
    const { api } = fake();
    let state: unknown;
    const journal: unknown[] = [];
    const readState = async <T = unknown>() => state as T | undefined;
    const tx: HabitLearningStudyTransaction = {
      readState,
      async writeState(value) {
        state = value;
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
