import { CloudPropertiesResult } from '../schemas/cloud.js';
import { EventSpec, RoomBindingAck } from '../schemas/household.js';
import {
  AuthExpiredError,
  AuthRequiredError,
  ConfigError,
  NotConfirmedError,
  SchemaError,
} from '../transport/errors.js';
import { type AppAutomationClient, factualHash } from './app.js';
import {
  type CloudClient,
  type CloudProperty,
  type CloudReadSource,
  type PropertySelector,
  assertCloudPropertyValue,
  validateFormat,
} from './resources.js';
import type { CloudSnapshotInput } from './snapshot.js';

function preserveAuth(e: unknown) {
  if (e instanceof AuthRequiredError || e instanceof AuthExpiredError) throw e;
}
export function preserveReadbackAuth(error: unknown, evidence: Record<string, unknown>) {
  if (!(error instanceof AuthRequiredError || error instanceof AuthExpiredError)) return;
  const details = {
    ...error.details,
    ...evidence,
    domain: 'cloud',
    stage: 'verify',
    attempted: true,
  };
  if (error instanceof AuthExpiredError) throw new AuthExpiredError(error.message, details);
  throw new AuthRequiredError(error.message, details);
}
export type SaveAudit = (entry: CloudSnapshotInput) => Promise<string | null>;
export function reject(message: string): never {
  throw new ConfigError(message, { domain: 'cloud' });
}
export function confirmPlan(id: string, expected: string) {
  if (id !== expected) reject('Plan changed; review another dry run');
}
export async function verifyProperty(
  api: CloudClient,
  target: { did: string; homeId?: string },
  property: PropertySelector,
  value: unknown,
  readable: boolean,
  write?: { snapshot: string | null; ack: { code: number; confirmed: boolean } },
) {
  if (!readable) return { state: 'not-readable' } as const;
  for (const delay of [0, 400, 1000]) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    try {
      const result = await api.getProperty(target, property, { source: 'device' });
      if (result.code === 0 && result.value !== undefined) {
        const matched = result.value === value;
        if (matched || delay === 1000)
          return {
            state: matched ? 'matched' : 'mismatch',
            observed: result.value,
            source: 'device',
          } as const;
      }
    } catch (error) {
      if (write)
        preserveReadbackAuth(error, {
          snapshot: write.snapshot,
          acknowledgement: { code: write.ack.code, confirmed: write.ack.confirmed },
        });
      preserveAuth(error);
      break;
    }
  }
  return { state: 'unavailable' } as const;
}

export async function roomMove(
  api: AppAutomationClient,
  homeId: string,
  did: string,
  roomId: string,
  apply?: { id: string; save: SaveAudit },
) {
  const read = async () => {
    api.devices.clearCache();
    const home = await api.home(homeId);
    if (!(await api.devices.roomAssignmentsComplete(homeId)) || !home.roomlist)
      reject('Room assignments incomplete');
    const target = home.roomlist.filter((r) => r.id === roomId);
    if (roomId && (roomId === home.id || target.length !== 1))
      reject('Choose one room in the selected home');
    const d = await api.devices.resolveDevice({ homeId, did });
    const rooms = home.roomlist.filter((r) => r.dids?.includes(did));
    if (
      !did ||
      d.did !== did ||
      d.home_id !== homeId ||
      rooms.length > 1 ||
      (d.room_id ?? '') !== (rooms[0]?.id ?? '')
    )
      reject('Device room identity conflict');
    return {
      homeId,
      did,
      model: d.model,
      name: d.name,
      fromRoomId: d.room_id ?? '',
      roomId,
      owner: home.uid,
    };
  };
  const { owner, ...plan } = await read();
  const planId = factualHash([owner, plan]);
  const changed = plan.fromRoomId !== roomId;
  if (!apply)
    return {
      ...plan,
      changed,
      planId,
      status: 'preview',
      warning: 'Check both rooms for room-wide actions and voice control',
    };
  confirmPlan(planId, apply.id);
  if (!changed) return { ...plan, changed, status: 'readback' };
  const snapshot = await apply.save({
    operation: 'device.move',
    target: { homeId, did },
    before: { roomId: plan.fromRoomId },
    request: { roomId },
  });
  let acknowledged = false;
  try {
    const ack = await api.transport.request(
      '/homeroom/bind_device_to_room',
      { id: roomId || homeId, did, home_owner: owner },
      { mutation: true },
    );
    acknowledged = RoomBindingAck.safeParse(ack).success;
  } catch (e) {
    if (!(e instanceof NotConfirmedError)) throw e;
  }
  for (const delay of [0, 800, 1600]) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    try {
      const after = await read();
      if (after.owner === owner && after.fromRoomId === roomId && after.model === plan.model)
        return { ...plan, changed, snapshot, acknowledged, status: 'readback' };
    } catch (e) {
      preserveReadbackAuth(e, { snapshot, acknowledged });
    }
  }
  throw new NotConfirmedError('Room change unconfirmed; inspect the device before retrying', {
    domain: 'cloud',
    snapshot,
  });
}

// Only unambiguous service/property pairs get a shorthand. Do not infer outlet power from a device name.
const roles: Record<string, string[]> = {
  light: ['light.on'],
  brightness: ['light.brightness'],
  kelvin: ['light.color-temperature'],
  curtain: ['curtain.target-position'],
  position: ['curtain.current-position'],
  fan: ['fan.on'],
  speed: ['fan.fan-level'],
  swing: ['fan.horizontal-swing'],
  ac: ['air-conditioner.on'],
  temperature: ['air-conditioner.target-temperature'],
  mode: ['air-conditioner.mode'],
  outlet: ['outlet.on'],
  switch: ['switch.on'],
  purifier: ['air-purifier.on'],
  volume: ['speaker.volume'],
  filter: ['filter.filter-life-level'],
  filterHours: ['filter.filter-left-time'],
  acSpeed: ['air-conditioner.fan-level', 'fan-control.fan-level'],
  laundry: ['airer.motor-control'],
  heater: ['water-heater.target-temperature'],
  water: ['kettle.temperature', 'water-heater.temperature'],
  lightMode: ['light.mode'],
  color: ['light.color'],
  purifierMode: ['air-purifier.mode'],
  routerDownload: ['router.download-speed'],
  routerUpload: ['router.upload-speed'],
  humidity: ['environment.relative-humidity', 'temperature-humidity-sensor.relative-humidity'],
  ambient: ['environment.temperature', 'temperature-humidity-sensor.temperature'],
  co2: ['environment.co2-density'],
  pm25: ['environment.pm2.5-density'],
  power: ['electric-power.power', 'power-consumption.electric-power'],
  energy: ['power-consumption.power-consumption'],
};
function roleOf(p: CloudProperty) {
  return Object.keys(roles).find((key) => roles[key]?.includes(`${p.serviceName}.${p.name}`));
}
export async function semanticDevice(api: AppAutomationClient, homeId: string, did: string) {
  const spec = await api.devices.deviceSpec({ homeId, did });
  if (spec.device.home_id !== homeId || spec.device.did !== did)
    reject('Device outside selected home');
  const raw = EventSpec.safeParse(await api.transport.getSpec(spec.specType));
  return {
    device: spec.device,
    events: raw.success
      ? raw.data.services.flatMap((s) =>
          (s.events ?? []).map((e) => ({
            key: `${s.iid}.${e.iid}`,
            type: e.type,
            description: e.description,
          })),
        )
      : null,
    properties: spec.properties.map((p) => ({
      ...p,
      role: roleOf(p),
      selector: `${p.siid}.${p.piid}`,
    })),
  };
}
export async function prepareControl(
  api: AppAutomationClient,
  homeId: string,
  did: string,
  role: string,
  value: unknown,
) {
  const spec = await api.devices.deviceSpec({ homeId, did });
  const device = spec.device;
  if (device.home_id !== homeId || device.did !== did) reject('Device identity changed');
  const properties = spec.properties.map((p) => ({
    ...p,
    role: roleOf(p),
    selector: `${p.siid}.${p.piid}`,
  }));
  const matches = properties.filter((p) => p.role === role || p.selector === role);
  const p = matches[0];
  if (!p || matches.length !== 1 || !p.access.includes('write') || !p.access.includes('read'))
    reject('Select one readable/writable role or SIID.PIID from capabilities');
  assertCloudPropertyValue(p, value);
  const previous = await api.devices.getProperty(
    { homeId, did },
    { siid: p.siid, piid: p.piid },
    { source: 'device' },
  );
  if (previous.code !== 0 || previous.value === undefined)
    reject('No confirmed device read; write blocked');
  const plan = {
    homeId,
    did,
    name: device.name,
    model: device.model,
    property: p,
    value,
    before: previous.value,
  };
  return { ...plan, planId: factualHash(plan) };
}

export async function runControls(
  api: AppAutomationClient,
  plans: Awaited<ReturnType<typeof prepareControl>>[],
  save: SaveAudit,
) {
  const results = [];
  const completedSteps: { index: number; snapshot: string | null }[] = [];
  for (const [index, plan] of plans.entries()) {
    const { homeId, did, property: p, value } = plan;
    const target = { homeId, did };
    const prop = { siid: p.siid, piid: p.piid };
    let stage: 'read' | 'snapshot' | 'write' | 'verify' = 'read';
    let snapshot: string | null = null;
    try {
      const observed = await api.devices.getProperty(target, prop, { source: 'device' });
      const before = observed.value;
      const prior = plans
        .slice(0, index)
        .reverse()
        .find((q) => q.property.selector === p.selector && q.did === did);
      if (
        observed.code !== 0 ||
        before === undefined ||
        before !== (prior ? prior.value : plan.before)
      )
        throw new NotConfirmedError('Device state drifted; sequence stopped');
      stage = 'snapshot';
      snapshot = await save({
        operation: 'device.control',
        target,
        before,
        request: { ...prop, value },
      });
      stage = 'write';
      const ack = await api.devices.setProperty(target, prop, value);
      stage = 'verify';
      const verification = await verifyProperty(api.devices, target, prop, value, true);
      results.push({ ack, verification, snapshot });
      if (verification.state !== 'matched') break;
      completedSteps.push({ index, snapshot });
    } catch (e) {
      const details = {
        domain: 'cloud',
        index,
        stage,
        snapshot,
        completed: completedSteps.length,
        completedSteps,
        attempted: stage === 'write' || stage === 'verify',
        remaining: plans.length - index - 1,
      };
      if (e instanceof AuthRequiredError)
        throw new AuthRequiredError(e.message, { ...e.details, ...details });
      if (e instanceof AuthExpiredError)
        throw new AuthExpiredError(e.message, { ...e.details, ...details });
      throw new NotConfirmedError(
        e instanceof NotConfirmedError
          ? e.message
          : 'Control sequence stopped; inspect completed steps before retrying',
        details,
      );
    }
  }
  return {
    results,
    skipped: plans.length - results.length,
    verified:
      results.length === plans.length && results.every((x) => x.verification.state === 'matched'),
  };
}

export async function householdSnapshot(
  api: AppAutomationClient,
  homeId: string,
  filter: { dids?: string[]; roomId?: string; properties?: string[]; source: CloudReadSource },
) {
  const { dids, properties, roomId, source } = filter;
  if (!['auto', 'device', 'cache'].includes(source)) reject('Invalid source');
  if (roomId !== undefined && !(await api.devices.roomAssignmentsComplete(homeId)))
    reject('Room assignments incomplete');
  const selected = (await api.devices.listDevices(homeId))
    .filter(
      (d) =>
        d.home_id === homeId &&
        (!dids || dids.includes(d.did)) &&
        (roomId === undefined || (d.room_id ?? '') === roomId),
    )
    .sort((a, b) => a.did.localeCompare(b.did));
  if (
    !selected.length ||
    selected.length > 300 ||
    dids?.some((id) => !selected.some((d) => d.did === id))
  )
    reject('Select 1–300 devices in this scope');
  const start = Date.now();
  const gaps: { did: string; reason: string }[] = [];
  const reads: { did: string; p: CloudProperty }[] = [];
  for (const d of selected) {
    try {
      const spec = await api.devices.deviceSpec({ homeId, did: d.did });
      const readable = spec.properties.filter(
        (p) =>
          p.access.includes('read') &&
          (properties
            ? properties.some((key) =>
                [`${p.serviceName}.${p.name}`, `${p.siid}.${p.piid}`, roleOf(p)].includes(key),
              )
            : p.format !== 'string'),
      );
      if (!readable.length) gaps.push({ did: d.did, reason: 'no-matching-property' });
      for (const p of readable) reads.push({ did: d.did, p });
    } catch (e) {
      preserveAuth(e);
      gaps.push({ did: d.did, reason: 'spec-unavailable' });
    }
    if (reads.length > 4000) reject('Narrow selection to at most 4000 properties');
  }
  const records = [];
  for (let i = 0; i < reads.length; i += 20) {
    const batch = reads.slice(i, i + 20);
    const params = batch.map(({ did, p }) => ({ did, siid: p.siid, piid: p.piid }));
    const rows = await api.transport
      .request('/miotspec/prop/get', {
        params,
        datasource: source === 'device' ? 2 : source === 'cache' ? 3 : 1,
      })
      .catch((e) => {
        preserveAuth(e);
        return null;
      });
    const parsed = CloudPropertiesResult.max(20).safeParse(rows);
    for (const { did, p } of batch) {
      const matches = parsed.success
        ? parsed.data.filter((r) => r.did === did && r.siid === p.siid && r.piid === p.piid)
        : [];
      const row = matches[0];
      if (!row || matches.length !== 1 || row.code !== 0 || row.value === undefined) {
        gaps.push({ did, reason: `unconfirmed:${p.siid}.${p.piid}` });
        continue;
      }
      try {
        validateFormat(p, row.value);
      } catch {
        throw new SchemaError('Unexpected batch property format', { domain: 'cloud' });
      }
      records.push({
        ...row,
        property: `${p.serviceName}.${p.name}`,
        role: roleOf(p),
        unit: p.unit,
      });
    }
  }
  return {
    homeId,
    unmatched: properties?.filter(
      (key) =>
        !reads.some(({ p }) =>
          [`${p.serviceName}.${p.name}`, `${p.siid}.${p.piid}`, roleOf(p)].includes(key),
        ),
    ),
    sourcePolicy: source,
    startedAt: start,
    finishedAt: Date.now(),
    devices: selected.map(({ did, name, room, isOnline }) => ({ did, name, room, isOnline })),
    records,
    gaps,
  };
}
