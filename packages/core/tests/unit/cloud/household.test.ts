import { expect, it, vi } from 'vitest';
import samples from '../../../../../fixtures/responses/household/synthetic.json' with {
  type: 'json',
};
import * as catalogues from '../../../src/cloud/app-cards.js';
import {
  AppAutomationClient,
  type AppCatalogue,
  AuthRequiredError,
  behaviorKey,
  cameraEvents,
  cameraLabels,
  duplicateScenes,
  householdSnapshot,
  jpeg,
  localFrame,
  migrateDevice,
  musicMessage,
  partialScene,
  prepareControl,
  querySeries,
  replaceReferences,
  restoreSections,
  roomMove,
  runControls,
  sceneOperation,
  verifyProperty,
} from '../../../src/index.js';
import { AppPatch, MusicStatus } from '../../../src/schemas/household.js';

const device = {
  home_id: 'home',
  did: 'lamp',
  name: 'desk',
  model: 'example.light.demo',
  isOnline: true,
};
const property = {
  serviceName: 'light',
  name: 'on',
  siid: 2,
  piid: 1,
  format: 'bool',
  description: 'switch',
  access: ['read', 'write'],
};
function fake() {
  const transport = { request: vi.fn(), getSpec: vi.fn() };
  const api = new AppAutomationClient(transport, { mutationKey: 'test' });
  vi.spyOn(api.devices, 'resolveDevice').mockResolvedValue(device);
  vi.spyOn(api.devices, 'deviceSpec').mockResolvedValue({
    device,
    properties: [property],
    actions: [],
    specType: 'demo',
  });
  vi.spyOn(api.devices, 'listDevices').mockResolvedValue([device]);
  return { api, transport };
}
const save = async () => null;
function first<T>(items: T[]): T {
  if (!items[0]) throw Error('Missing sample');
  return items[0];
}
const scene = first(samples.scene);
const action = first(scene.scene_action.actions);
it('retains manual writes that return to the original state and skips delayed writes', async () => {
  const { api } = fake();
  let value = false;
  const off = structuredClone(action);
  first(off.payload_json.value).value = false;
  const delayed = structuredClone(action);
  delayed.payload_json.delay_time = 4;
  const wire = { ...scene, scene_action: { actions: [action, delayed, off] } };
  vi.spyOn(api, 'automationForMutation').mockResolvedValue({ wire, revision: 'same' } as never);
  vi.spyOn(api.devices, 'getProperty').mockImplementation(async () => ({
    did: 'lamp',
    siid: 2,
    piid: 1,
    value,
    code: 0,
    confirmed: true,
    status: 'ok',
  }));
  const write = vi.spyOn(api.devices, 'setProperty').mockImplementation(async (_t, _p, v) => {
    value = Boolean(v);
    return { did: 'lamp', siid: 2, piid: 1, code: 0, confirmed: true, status: 'ok' };
  });
  const plan = await partialScene(api, 'home', '14', 'lamp');
  if (!('planId' in plan)) throw Error();
  expect(plan.skipped).toEqual([1]);
  await expect(partialScene(api, 'home', '14', 'lamp', { id: 'other', save })).rejects.toThrow();
  expect(write).not.toHaveBeenCalled();
  await partialScene(api, 'home', '14', 'lamp', { id: plan.planId, save });
  expect(write.mock.calls.map((c) => c[2])).toEqual([true, false]);
  expect(value).toBe(false);
  await expect(partialScene(api, 'home', '14', 'group.demo')).rejects.toThrow();
});
it('rejects invalid mixed patches, room and action indices', () => {
  for (const p of [
    {},
    { settings: { roomIds: ['other'] } },
    { actionEdits: [{ op: 'remove', index: -1 }] },
    { trigger: { type: 'daily', at: '30:00' } },
    { actions: [{ notify: { text: 'hello' } }], actionEdits: [{ op: 'remove', index: 0 }] },
  ])
    expect(AppPatch.safeParse(p).success).toBe(false);
});
it('compares behavior, not display names, but retains ordering and delay', () => {
  const changed = structuredClone(scene);
  changed.name = 'new';
  expect(behaviorKey(changed)).toBe(behaviorKey(scene));
  first(changed.scene_action.actions).payload_json.delay_time = 20;
  expect(behaviorKey(changed)).not.toBe(behaviorKey(scene));
  const toggle = (extra: string) => ({
    ...scene,
    scene_action: {
      actions: [{ type: 3, payload_json: { enable: true, delay_time: 0, scene_id: '19', extra } }],
    },
  });
  expect(behaviorKey(toggle('a'))).toBe(behaviorKey(toggle('b')));
});
it('keeps opaque JSON wire fields during unrelated changes', () => {
  const raw = { scene_action: { actions: [{ type: 91, payload_json: '{ "x": 1 }' }] } };
  expect(
    restoreSections(raw, { scene_action: { actions: [{ type: 91, payload_json: { x: 1 } }] } })
      .scene_action,
  ).toEqual(raw.scene_action);
});
it('blocks mismatched replacement cards and any already present destination', () => {
  const target = { ...device, did: 'other' };
  const card = { saId: 7, address: { siid: 2, piid: 1 }, value: false, property };
  const cat = { device: target, actions: new Map([['a', card]]) } as unknown as AppCatalogue;
  expect(() => replaceReferences(scene, 'lamp', cat)).toThrow();
  card.value = true;
  expect(replaceReferences(scene, 'lamp', cat).count).toBe(1);
  expect(() =>
    replaceReferences(
      { ...scene, scene_condition: { conditions: [{ did: 'other' }] } },
      'lamp',
      cat,
    ),
  ).toThrow();
});
it('replaces vendor speaker TTS cards (array and string encodings) when catalogue matches', () => {
  const speakerTarget = { ...device, did: 'speaker-new', name: 'New Speaker', model: 'demo.sp' };
  const arrayCard = {
    name: '播放指定文字',
    saId: 3202,
    dialect: 'vendor' as const,
    command: 'tts',
    textEncoding: 'array' as const,
    textLimit: 500,
  };
  const stringCard = {
    name: '播放指定文字',
    saId: 2395,
    dialect: 'vendor' as const,
    command: 'act_player_tts',
    textEncoding: 'string' as const,
    textLimit: 500,
    plugId: 'action_tts' as const,
  };
  const cat = {
    device: speakerTarget,
    actions: new Map([
      ['arr', arrayCard],
      ['str', stringCard],
    ]),
    triggers: new Map(),
    conditions: new Map(),
    rawCards: new Map(),
  } as unknown as AppCatalogue;
  const vendorScene = {
    scene_action: {
      actions: [
        {
          type: 0,
          sa_id: 3202,
          protocol_type: 1,
          payload_json: {
            did: 'speaker-old',
            model: 'demo.sp',
            command: 'tts',
            value: ['门已开启'],
          },
        },
        {
          type: 0,
          sa_id: 2395,
          protocol_type: 1,
          payload_json: {
            did: 'speaker-old',
            model: 'demo.sp',
            command: 'act_player_tts',
            plug_id: 'action_tts',
            value: '欢迎回家',
          },
        },
      ],
    },
  };
  const replaced = replaceReferences(vendorScene, 'speaker-old', cat);
  expect(replaced.count).toBe(2);
  expect(replaced.output.scene_action).toMatchObject({
    actions: [
      { payload_json: { did: 'speaker-new', command: 'tts', value: ['门已开启'] } },
      {
        payload_json: {
          did: 'speaker-new',
          command: 'act_player_tts',
          plug_id: 'action_tts',
          value: '欢迎回家',
        },
      },
    ],
  });
});
it('does not send a stale move or skip scope validation', async () => {
  const { api, transport } = fake();
  vi.spyOn(api, 'home').mockResolvedValue({
    id: 'home',
    name: 'sample',
    uid: 12,
    roomlist: [{ id: '11', name: 'test', dids: [] }],
  });
  vi.spyOn(api.devices, 'roomAssignmentsComplete').mockResolvedValue(true);
  await expect(roomMove(api, 'home', 'lamp', '11', { id: 'old', save })).rejects.toThrow();
  await expect(roomMove(api, 'home', 'lamp', 'invalid')).rejects.toThrow();
  expect(transport.request).not.toHaveBeenCalled();
});
it('preserves cloud authorization failures and rejects duplicated batch results', async () => {
  const { api, transport } = fake();
  transport.request.mockRejectedValueOnce(new AuthRequiredError('login'));
  await expect(householdSnapshot(api, 'home', { source: 'device' })).rejects.toThrow('login');
  const row = { did: 'lamp', siid: 2, piid: 1, code: 0, value: true };
  transport.request.mockResolvedValue([row, row]);
  expect((await householdSnapshot(api, 'home', { source: 'device' })).records).toHaveLength(0);
});
it('reads a property after writing without using cached evidence', async () => {
  const { api } = fake();
  const get = vi.spyOn(api.devices, 'getProperty').mockResolvedValue({
    did: 'lamp',
    siid: 2,
    piid: 1,
    code: 0,
    value: false,
    confirmed: true,
    status: 'ok',
  });
  const args = [api.devices, { did: 'lamp' }, { property: 'on' }, false] as const;
  expect((await verifyProperty(...args, false)).state).toBe('not-readable');
  expect(get).not.toHaveBeenCalled();
  expect((await verifyProperty(...args, true)).state).toBe('matched');
  expect(get.mock.calls[0]?.[2]).toEqual({ source: 'device' });
});
it('queries inclusive statistical bounds across 300-row pages and does not total watts', async () => {
  const { api } = fake();
  const stat = vi
    .spyOn(api.devices, 'statistics')
    .mockResolvedValueOnce(
      Array.from({ length: 300 }, (_, i) => ({ value: '[10]', time: 400 - i })),
    )
    .mockResolvedValueOnce([{ value: '[11]', time: 100 }]);
  const r = await querySeries(
    api,
    'home',
    [{ did: 'lamp', type: 'stat_day_v3', key: 'load_power', unit: 'W' }],
    100,
    400,
  );
  expect(stat.mock.calls.map((c) => c[0].time_end)).toEqual([401, 101]);
  expect(r.series[0]?.count).toBe(301);
  expect(r.series[0]?.statistics).not.toHaveProperty('observedUsage');
});
it('checks history identity, distinguishes resets and missing readings', async () => {
  const { api, transport } = fake();
  transport.request.mockResolvedValue(
    [3, 2].map((n, i) => ({
      did: 'lamp',
      type: 'prop',
      time: i + 10,
      key: '2.1',
      value: JSON.stringify([n]),
    })),
  );
  const q = { did: 'lamp', key: '2.1', type: 'prop', measure: 'counter', unit: 'kWh' };
  const r = await querySeries(api, 'home', [q], 10, 12);
  expect(transport.request.mock.calls[0]?.[1]).toMatchObject({ time_start: 9, time_end: 12 });
  expect(r.series[0]?.gaps).toContain('negative-or-reset');
  expect(r.series[0]?.statistics).not.toHaveProperty('observedUsage');
  const empty = await querySeries(api, 'home', [{ ...q, key: 'other' }], 10, 12);
  expect(empty.series[0]?.count).toBe(0);
  expect(empty.series[0]?.gaps).toContain('out-of-scope');
});
it('does not mistake a short camera page or a repeated file for a single event', async () => {
  const { api } = fake();
  vi.mocked(api.devices.resolveDevice).mockResolvedValue({ ...device, model: 'demo.camera.model' });
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        ...samples.camera,
        data: { ...samples.camera.data, nextTime: 10000, isContinue: true },
      }),
    )
    .mockResolvedValueOnce(
      Response.json({ code: 0, data: { nextTime: 0, isContinue: false, thirdPartPlayUnits: [] } }),
    );
  const result = await cameraEvents(
    api,
    {
      fetch,
      store: {
        read: async () => ({
          ua: 'demo',
          userId: 'user',
          cUserId: 'example',
          serviceToken: 'session-demo',
          ssecurity: Buffer.alloc(16).toString('base64'),
        }),
        write: vi.fn(),
        remove: vi.fn(),
      },
    },
    'home',
    'lamp',
    1,
    14,
    2,
  );
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(result.events).toHaveLength(2);
  expect(result.timeline).toMatchObject([
    { firstObservedMs: 10100, lastObservedMs: 13200, eventEndMs: null, count: 2 },
  ]);
  expect(JSON.stringify(result)).not.toContain('imgStoreId');
  expect(cameraLabels('BabyCry:Siren:Other')).toEqual(['哭声', '警笛声', 'Other']);
});
it('rejects malformed frames and nonlocal source input', async () => {
  expect(jpeg(Buffer.from([255, 216, 0, 255, 217]))).toBe(false);
  await expect(localFrame('https://other.invalid', {})).rejects.toThrow();
});
it('retains the protocol spelling and masks unsafe queue values', () => {
  expect(musicMessage('seek', '12').method).toBe('player_set_positon');
  expect(() => musicMessage('volume', '101')).toThrow();
  expect(() => musicMessage('url', 'file:///private')).toThrow();
  expect(
    MusicStatus.parse({
      status: 0,
      track_list: ['https://invalid/token', Number.MAX_SAFE_INTEGER + 1, 'valid'],
    }).track_list,
  ).toEqual(['unavailable', 'unavailable', 'valid']);
});
it('moves mixed encodings with their cards instead of reusing old indexes', async () => {
  const { api, transport } = fake();
  const wire = {
    ...scene,
    scene_action: {
      actions: [
        { type: 91, order: 1, payload_json: '{ "x": 1 }' },
        { type: 1, order: 2, payload_json: { title: 'message', delay_time: 0 } },
      ],
    },
  };
  vi.spyOn(api, 'home').mockResolvedValue({ id: 'home', uid: 1, name: 'home' });
  vi.spyOn(api, 'list').mockResolvedValue([]);
  const current = {
    wire,
    scene: { name: 'sample' },
    enabled: false,
    revision: 'same',
    referencedBy: [],
  };
  vi.spyOn(api, 'automationForMutation').mockImplementation(async () => current as never);
  transport.request.mockImplementation(async (_path, body) => {
    current.wire = body;
    return { scene_id: '14' };
  });
  const patch = { actionEdits: [{ op: 'move', index: 0, to: 1 }] };
  const plan = await sceneOperation(api, 'home', 'manual', '14', '1', 'patch', patch);
  if (!('planId' in plan)) throw Error();
  await sceneOperation(api, 'home', 'manual', '14', '1', 'patch', patch, { id: plan.planId, save });
  expect(current.wire.scene_action.actions.map((a) => a.payload_json)).toEqual([
    { title: 'message', delay_time: 0 },
    '{ "x": 1 }',
  ]);
});
it('reports no artificial page limit on a complete statistical page', async () => {
  const { api } = fake();
  vi.spyOn(api.devices, 'statistics').mockResolvedValue(
    Array.from({ length: 300 }, (_, i) => ({ time: i + 1, value: '[2]' })),
  );
  const data = await querySeries(
    api,
    'home',
    [{ did: 'lamp', key: 'usage', type: 'stat_day_v3', measure: 'interval', unit: 'Wh' }],
    1,
    300,
  );
  expect(data.series[0]).toMatchObject({
    count: 300,
    gaps: [],
    statistics: { observedUsage: 600 },
  });
});
it('normalizes synthetic loop timestamps without adding unknown payload keys', () => {
  const loop = (stamp: number) => ({
    ...scene,
    scene_action: {
      actions: [
        {
          type: 101,
          payload_json: {
            cycle_id: 1,
            cycle_num: 3,
            delay_time: 0,
            interval: 1,
            source_cycle_id: stamp,
          },
        },
        { ...action, payload_json: { ...action.payload_json, cycle_id: 1 } },
      ],
    },
  });
  expect(behaviorKey(loop(1))).toBe(behaviorKey(loop(2)));
});
it('keeps explicit null when clearing a previously populated section', () => {
  expect(
    JSON.stringify(restoreSections({ scene_else_action: undefined }, { scene_else_action: null })),
  ).toBe('{"scene_else_action":null}');
});

it.each([1, undefined, 3])(
  'skips non-MIoT or missing protocol %s in run-device',
  async (protocol_type) => {
    const { api } = fake();
    const wire = { ...scene, scene_action: { actions: [{ ...action, protocol_type }] } };
    vi.spyOn(api, 'automationForMutation').mockResolvedValue({ wire, revision: 'same' } as never);
    vi.spyOn(api.devices, 'getProperty').mockResolvedValue({
      did: 'lamp',
      siid: 2,
      piid: 1,
      code: 0,
      value: false,
      confirmed: true,
      status: 'ok',
    });
    expect(await partialScene(api, 'home', '14', 'lamp')).toMatchObject({
      controls: [],
      skipped: [0],
    });
  },
);
it.each(['scene_trigger', 'scene_condition'])(
  'ignores device presentation but not identity in %s',
  (section) => {
    const group = section === 'scene_trigger' ? 'triggers' : 'conditions';
    const rule = (device_name: string, did = 'sensor', value_json = 21) => ({
      ...scene,
      [section]: {
        [group]: [
          {
            src: 'device',
            key: 'prop.2.1',
            extra_json: { did, model: 'test', device_name },
            value_json,
          },
        ],
      },
    });
    expect(behaviorKey(rule('old'))).toBe(behaviorKey(rule('new')));
    expect(behaviorKey(rule('old'))).not.toBe(behaviorKey(rule('old', 'other')));
    expect(behaviorKey(rule('old'))).not.toBe(behaviorKey(rule('old', 'sensor', 22)));
  },
);
it.each(['read', 'snapshot', 'write', 'auth'])(
  'retains completed steps when the next %s fails',
  async (stage) => {
    const { api } = fake();
    let value = false;
    let readsAfterWrite = 0;
    vi.spyOn(api.devices, 'getProperty').mockImplementation(async () => {
      if (value) readsAfterWrite++;
      if (readsAfterWrite === 2 && stage === 'read') throw Error('read failed');
      if (readsAfterWrite === 2 && stage === 'auth')
        throw new AuthRequiredError('login', { domain: 'cloud' });
      return { did: 'lamp', siid: 2, piid: 1, value, code: 0, confirmed: true, status: 'ok' };
    });
    const write = vi.spyOn(api.devices, 'setProperty').mockImplementation(async (_t, _p, v) => {
      if (value && stage === 'write') throw Error('lost acknowledgement');
      value = Boolean(v);
      return { did: 'lamp', siid: 2, piid: 1, code: 0, confirmed: true, status: 'ok' };
    });
    const plans = await Promise.all(
      [true, false].map((v) => prepareControl(api, 'home', 'lamp', 'light', v)),
    );
    await expect(
      runControls(api, plans, async () => {
        if (value && stage === 'snapshot') throw Error('save failed');
        return value ? 'second' : 'first';
      }),
    ).rejects.toMatchObject({
      ...(stage === 'auth' && { code: 'AUTH_REQUIRED' }),
      details: {
        domain: 'cloud',
        completed: 1,
        completedSteps: [{ index: 0, snapshot: 'first' }],
        index: 1,
        stage: stage === 'auth' ? 'read' : stage,
        attempted: stage === 'write',
        snapshot: stage === 'write' ? 'second' : null,
      },
    });
    expect(write).toHaveBeenCalledTimes(stage === 'write' ? 2 : 1);
  },
);
it.each([true, false])(
  'confirms manual migration with saved edit_from present: %s',
  async (echo) => {
    const { api, transport } = fake();
    const next = { ...device, did: 'other' };
    const mock = vi.spyOn(catalogues, 'appCatalogue').mockResolvedValue({
      device: next,
      actions: new Map([['a', { saId: 7, address: { siid: 2, piid: 1 }, value: true, property }]]),
    } as unknown as AppCatalogue);
    try {
      const summary = { kind: 'manual' as const, homeId: 'home', id: '14', name: scene.name };
      vi.spyOn(api, 'home').mockResolvedValue({ id: 'home', uid: 1, name: 'sample' });
      vi.spyOn(api, 'compareScenes').mockImplementation(async (_h, fn) => fn(summary, scene));
      const current = { wire: scene, scene: summary, revision: 'rev', enabled: false };
      vi.spyOn(api, 'automationForMutation').mockImplementation(
        async () => ({ ...current }) as never,
      );
      transport.request.mockImplementation(async (_path, body) => {
        const { edit_from: _edit, ...rest } = body;
        current.wire = echo ? body : rest;
        return { scene_id: '14' };
      });
      const args = [api, 'home', 'lamp', 'other', undefined, undefined] as const;
      const preview = await migrateDevice(...args);
      if (!('planId' in preview)) throw Error();
      expect(preview.blockers).toEqual([]);
      await expect(migrateDevice(...args, { id: preview.planId, save })).resolves.toMatchObject({
        status: 'readback',
        completed: [{ id: '14' }],
      });
    } finally {
      mock.mockRestore();
    }
  },
);

it('compares trigger express aliases only for duplicate detection; preserves condition mode', async () => {
  const { api } = fake();
  const rule = (express: number, mode: number) => ({
    ...scene,
    scene_trigger: {
      express,
      triggers: [{ src: 'timer', key: 'timer.crontab', value_json: '0 30 7 * * * *' }],
    },
    scene_condition: { express: mode, conditions: [{ src: 'device', key: 'prop.2.1' }] },
  });
  vi.spyOn(api, 'compareScenes').mockImplementation(async (_home, check) => {
    for (const mode of [0, 1])
      check(
        { id: String(mode), name: scene.name, homeId: 'home', kind: 'automation' },
        rule(0, mode),
      );
  });
  const result = await duplicateScenes(api, 'home', 'automation', { ...rule(1, 0), name: 'other' });
  expect(result.duplicates.map((r) => r.id)).toEqual(['0']);
  expect(behaviorKey(rule(0, 0))).not.toBe(behaviorKey(rule(1, 0)));
});
it('stops on authentication loss after room reassignment and preserves the checkpoint', async () => {
  const { api, transport } = fake();
  const home = {
    id: 'home',
    name: 'test',
    uid: 2,
    roomlist: [{ id: '11', name: 'room', dids: [] }],
  };
  const load = vi.spyOn(api, 'home').mockResolvedValue(home);
  vi.spyOn(api.devices, 'roomAssignmentsComplete').mockResolvedValue(true);
  const p = await roomMove(api, 'home', 'lamp', '11');
  if (!('planId' in p)) throw Error('Expected room preview');
  transport.request.mockImplementation(async () => {
    load.mockRejectedValue(new AuthRequiredError('login', { domain: 'cloud' }));
    return '';
  });
  await expect(
    roomMove(api, 'home', 'lamp', '11', { id: p.planId, save: async () => 'backup' }),
  ).rejects.toMatchObject({
    code: 'AUTH_REQUIRED',
    details: { stage: 'verify', domain: 'cloud', attempted: true, snapshot: 'backup' },
  });
  expect(load).toHaveBeenCalledTimes(3);
});
it.each(['delete', 'patch'] as const)(
  'preserves authorization and write status for scene %s',
  async (verb) => {
    const { api, transport } = fake();
    const load = vi.spyOn(api, 'automationForMutation').mockResolvedValue({
      wire: scene,
      scene: { name: scene.name },
      enabled: false,
      referencedBy: [],
      revision: 'test',
    } as never);
    vi.spyOn(api, 'list').mockResolvedValue([]);
    vi.spyOn(api, 'home').mockResolvedValue({ id: 'home', name: 'test', uid: 1 });
    transport.request.mockImplementation(async () => {
      load.mockRejectedValue(new AuthRequiredError('login', { domain: 'cloud' }));
      return verb === 'delete' ? true : { scene_id: '14' };
    });
    const args = [api, 'home', 'manual', '14', '1', verb, { name: 'another' }] as const;
    const p = await sceneOperation(...args);
    if (!('planId' in p)) throw Error();
    await expect(
      sceneOperation(...args, { id: p.planId, save: async () => 'checkpoint' }),
    ).rejects.toMatchObject({
      code: 'AUTH_REQUIRED',
      details: { domain: 'cloud', stage: 'verify', attempted: true, snapshot: 'checkpoint' },
    });
  },
);
