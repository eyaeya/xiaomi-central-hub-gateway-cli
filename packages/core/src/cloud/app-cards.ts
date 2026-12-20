// SPDX-License-Identifier: GPL-3.0-or-later
// Mi Home TCA protocol reference: ZZX-Cui/zzx-mijia-app-cli (GPL-3.0-or-later).
import { AppTca, AppTcaVendorAction, AppTcaVendorInput } from '../schemas/cloud-app.js';
import { ConfigError, SchemaError, XggError } from '../transport/errors.js';
import {
  APP_SCENE_SERVICE,
  type AppAutomationClient,
  type JsonObject,
  appParse,
  asObject,
  factualHash,
} from './app.js';
import { type CloudDeviceSpec, type CloudProperty, assertCloudPropertyValue } from './resources.js';

type Scalar = string | number | boolean;
type Range = [number, number, number];
type Address = { siid: number; piid: number } | { siid: number; aiid: number };
interface ValueField {
  property: CloudProperty;
  fixed?: Scalar;
  textLimit?: number;
}
interface ActionCardIdentity {
  name: string;
  saId: number;
}
interface MiotActionCard extends ActionCardIdentity {
  dialect?: never;
  parameterized?: never;
  address: Address;
  property?: CloudProperty;
  value?: Scalar;
  range?: Range;
  fields?: ValueField[];
  virtual?: true;
}
type VendorActionCard =
  | (ActionCardIdentity & {
      dialect: 'vendor';
      command: string;
      value: Scalar | null;
      parameterized?: never;
    })
  | (ActionCardIdentity & {
      dialect: 'vendor';
      command: string;
      textEncoding: 'array' | 'string';
      textLimit: number;
      plugId?: 'action_tts';
      parameterized?: never;
    });
type Dialect = 'miot' | 'vendor';
type ActionCard =
  | MiotActionCard
  | VendorActionCard
  | (ActionCardIdentity & { dialect: Dialect; command: string; parameterized: true });

interface InputCard {
  name: string;
  key: string;
  scId: number;
  protocol: number;
  valueType: number;
  operation: number;
  version: number;
  value?: unknown;
  range?: Range;
  operator?: '>' | '<' | '=' | 'in';
  optionIds?: { kid: number; vid: number }[];
  sustained?: boolean;
  property?: CloudProperty;
  virtualKey?: string;
  parameterized?: true;
}

const domain = { domain: 'cloud' } as const;
function invalid(message: string): never {
  throw new ConfigError(message, domain);
}
const isScalar = (value: unknown): value is Scalar =>
  typeof value === 'boolean' ||
  typeof value === 'string' ||
  (typeof value === 'number' && Number.isFinite(value));
const iid = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
function numericId(value: unknown): number {
  return typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value))
    ? Number(value)
    : Number.NaN;
}
const truthyFlag = (value: unknown) => value === true || value === 1;
const nameOf = (value: unknown) =>
  typeof value === 'string' && value.trim() && value.length <= 256 ? value : undefined;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function hasExtraParameters(row: JsonObject, allowPlugId = false): boolean {
  const keys = allowPlugId
    ? ['attr', 'attr_new', 'extra']
    : ['plug_id', 'attr', 'attr_new', 'extra'];
  return (
    keys.some((key) => row[key] != null && row[key] !== '') ||
    truthyFlag(row.need_fill) ||
    row.need_fill === '1'
  );
}

function hasParameters(row: JsonObject): boolean {
  return hasExtraParameters(row, false);
}

function hasValidValue(property: CloudProperty, value: unknown): value is Scalar {
  if (!isScalar(value)) return false;
  try {
    assertCloudPropertyValue(property, value);
    return true;
  } catch {
    return false;
  }
}

function readRange(params: JsonObject | undefined): Range | undefined {
  const min = params?.min_val;
  const max = params?.max_val;
  const step = params?.interval;
  if (
    typeof min === 'number' &&
    typeof max === 'number' &&
    typeof step === 'number' &&
    [min, max, step].every(Number.isFinite) &&
    min <= max &&
    step >= 0
  )
    return [min, max, step];
}

function applies(card: JsonObject, device: CloudDeviceSpec['device']): boolean {
  if (card.model && card.model !== device.model) return false;
  if ([card.black_dids, card.white_dids].some((ids) => ids != null && !Array.isArray(ids)))
    return false;
  return (
    !list(card.black_dids).some((id) => String(id) === device.did) &&
    (!list(card.white_dids).length || list(card.white_dids).some((id) => String(id) === device.did))
  );
}

function actionCard(card: JsonObject, spec: CloudDeviceSpec): ActionCard | undefined {
  const payload = asObject(card.payload);
  const name = nameOf(card.name);
  const saId = numericId(card.sa_id);
  const protocol = numericId(card.protocol_type);
  if (
    !payload ||
    !name ||
    !iid(saId) ||
    numericId(card.type) !== 0 ||
    (protocol !== 1 && protocol !== 2) ||
    typeof payload.command !== 'string'
  )
    return;
  const prefix = `${spec.device.model}.`;
  const command = payload.command.startsWith(prefix)
    ? payload.command.slice(prefix.length)
    : payload.command;
  if (protocol === 1) {
    const parsed = AppTcaVendorAction.safeParse(card);
    if (
      !parsed.success ||
      !payload.command.startsWith(prefix) ||
      !/^[A-Za-z_][\w-]*$/.test(command)
    )
      return;
    const base = { name, saId, command, dialect: 'vendor' as const };
    const { value } = parsed.data.payload;
    if (!hasParameters(card) && !hasParameters(payload) && (value === null || isScalar(value)))
      return { ...base, value };
    if (
      !hasParameters(card) &&
      !hasExtraParameters(payload, true) &&
      payload.plug_id === 'action_tts'
    ) {
      if (command === 'tts' && value === null)
        return { ...base, textEncoding: 'array', textLimit: 500 };
      if (
        (command === 'tts' || command === 'act_player_tts') &&
        typeof value === 'string' &&
        value.length > 0
      )
        return { ...base, textEncoding: 'string', textLimit: 500, plugId: 'action_tts' };
    }
    return { ...base, parameterized: true };
  }
  const standard = miotActionCard(card, spec, payload, command, { name, saId });
  if (standard) return standard;
  if (
    (command === 'action' || command === 'set_properties') &&
    (hasParameters(card) ||
      hasParameters(payload) ||
      (command === 'set_properties' && list(payload.value).length > 1))
  )
    return { name, saId, command, dialect: 'miot', parameterized: true };
}

function miotActionCard(
  card: JsonObject,
  spec: CloudDeviceSpec,
  payload: JsonObject,
  command: string,
  { name, saId }: ActionCardIdentity,
): MiotActionCard | undefined {
  if (hasParameters(card) || payload.attr_new != null) return;
  if (command === 'action' && !hasExtraParameters(payload, true)) {
    const slot = asObject(payload.value);
    const action = spec.actions.find((a) => a.siid === slot?.siid && a.aiid === slot?.aiid);
    const input = list(slot?.in);
    const specInfo = asObject(card.spec_info);
    if (
      !action ||
      (specInfo?.pea_name && specInfo.pea_name !== action.name) ||
      (specInfo?.service_name && specInfo.service_name !== action.serviceName)
    )
      return;
    const virtual =
      payload.plug_id === 'set_then_param' &&
      action.name === 'emit-virtual-event' &&
      action.serviceName === 'virtual-service' &&
      action.inputs.length === 1 &&
      action.inputs[0]?.format === 'string';
    const tts =
      (payload.plug_id === 'SceneTTS' || payload.plug_id === 'action_tts') &&
      action.name === 'play-text' &&
      action.inputs.length === 1 &&
      action.inputs[0]?.format === 'string';
    const directive =
      (payload.plug_id === 'action_custom_directives' ||
        payload.plug_id === 'act_custom_directives') &&
      action.name === 'execute-text-directive' &&
      action.inputs.length >= 1 &&
      action.inputs.length <= 2 &&
      action.inputs[0]?.format === 'string' &&
      (action.inputs.length === 1 || action.inputs[1]?.format === 'bool');
    if (payload.plug_id && !virtual && !tts && !directive) return;
    const templateEmpty = (tts || directive) && input.length === 0;
    if (!templateEmpty && input.length !== action.inputs.length) return;
    const fields: ValueField[] = [];
    for (const [index, property] of action.inputs.entries()) {
      const ref = templateEmpty ? undefined : asObject(input[index]);
      if (!templateEmpty && ref?.piid !== property.piid) return;
      if (
        !payload.plug_id &&
        ref?.value != null &&
        !(property.format === 'string' && ref.value === '')
      ) {
        if (!hasValidValue(property, ref.value)) return;
        fields.push({ property, fixed: ref.value });
      } else {
        fields.push({
          property,
          ...((virtual || tts || directive) && property.format === 'string' && { textLimit: 500 }),
        });
      }
    }
    return {
      name,
      saId,
      address: { siid: action.siid, aiid: action.aiid },
      fields,
      ...(virtual && { virtual: true }),
    };
  }
  if (
    command !== 'set_properties' ||
    payload.plug_id ||
    (payload.extra != null && payload.extra !== '') ||
    truthyFlag(payload.need_fill) ||
    payload.need_fill === '1' ||
    list(payload.value).length !== 1
  )
    return;
  const slot = asObject(list(payload.value)[0]);
  const property = spec.properties.find(
    (p) => p.siid === slot?.siid && p.piid === slot?.piid && p.access.includes('write'),
  );
  if (!property) return;
  const address = { siid: property.siid, piid: property.piid };
  if (payload.attr == null && hasValidValue(property, slot?.value))
    return { name, saId, address, property, value: slot.value };
  const attr = asObject(payload.attr);
  const params = asObject(attr?.params);
  const range = readRange(params);
  if (attr?.attr_id === 2001 && params?.json_val_tag === 'equal' && range)
    return { name, saId, address, property, range };
}

function templateAttributes(value: unknown): JsonObject[] {
  const attrs = list(asObject(asObject(value)?.sub_props)?.attr);
  return attrs.flatMap((item) => {
    const obj = asObject(item);
    return obj &&
      typeof obj.key === 'string' &&
      isScalar(obj.value) &&
      Number.isSafeInteger(obj.value_type)
      ? [{ key: obj.key, value: obj.value, value_type: obj.value_type }]
      : [];
  });
}

function inputCards(
  card: JsonObject,
  spec: CloudDeviceSpec,
  events: Set<string>,
  condition: boolean,
): InputCard[] {
  const scId = numericId(card.sc_id);
  const protocol = numericId(card.protocol_type);
  const valueType = numericId(card.value_type);
  if (
    card.src !== 'device' ||
    !iid(scId) ||
    (protocol !== 1 && protocol !== 2) ||
    !Number.isSafeInteger(valueType) ||
    typeof card.key !== 'string'
  )
    return [];
  const kind = card.key.startsWith('event.') ? 'event' : 'prop';
  const prefix = `${kind}.${spec.device.model}.`;
  const key = card.key.startsWith(prefix) ? `${kind}.${card.key.slice(prefix.length)}` : card.key;
  const isEvent = kind === 'event';
  const sustained = truthyFlag(card.can_sustained);
  if (condition) {
    if (
      isEvent ||
      [101, 103, 104, 108].includes(numericId(card.tr_id)) ||
      !(
        numericId(card.tr_id) > 0 ||
        card.name_if ||
        card.name_if_v2 ||
        sustained ||
        truthyFlag(card.is_condition_only) ||
        truthyFlag(card.only_condition)
      )
    )
      return [];
  } else if (
    truthyFlag(card.is_condition_only) ||
    truthyFlag(card.only_condition) ||
    card.is_trigger === false
  ) {
    return [];
  }
  const preferredName = condition
    ? (nameOf(card.name_if_v2) ?? nameOf(card.name_if))
    : (nameOf(card.name_when_v2) ?? nameOf(card.name_when));
  const name = preferredName ?? nameOf(card.name);
  if (!name) return [];
  const operation = numericId(card.value_operation ?? 0);
  const version = numericId(card.data_ver ?? 0);
  if (!Number.isSafeInteger(operation) || !Number.isSafeInteger(version)) return [];
  const base = { name, key, scId, protocol, valueType, operation, version, sustained };
  if (protocol === 1) {
    const parsed = AppTcaVendorInput.safeParse(card);
    if (!parsed.success || !/^(?:event\.[A-Za-z_][\w-]*|prop\.[\w-]+)$/.test(key)) return [];
    return isEvent &&
      parsed.data.value_type === 5 &&
      parsed.data.value === '' &&
      !hasParameters(card)
      ? [{ ...base, sustained: false, value: '' }]
      : [{ ...base, parameterized: true }];
  }
  const match = /^(prop|event)\.([1-9]\d*)\.([1-9]\d*)$/.exec(key);
  if (!match) return [];
  const property = spec.properties.find(
    (p) => p.siid === Number(match[2]) && p.piid === Number(match[3]),
  );
  const verifiedTarget = condition
    ? property?.access.some((access) => access === 'read' || access === 'notify')
    : isEvent
      ? events.has(key)
      : property?.access.includes('notify');
  const standard = verifiedTarget
    ? miotInputCards(
        card,
        spec,
        { ...base, ...(!isEvent && property && { property }) },
        isEvent,
        condition,
      )
    : [];
  return standard.length || !hasParameters(card) ? standard : [{ ...base, parameterized: true }];
}

function miotInputCards(
  card: JsonObject,
  spec: CloudDeviceSpec,
  base: InputCard,
  isEvent: boolean,
  condition: boolean,
): InputCard[] {
  const { key, property, valueType } = base;
  const attrs = templateAttributes(card.value);
  if (
    !condition &&
    isEvent &&
    card.plug_id === 'set_if_param' &&
    valueType === 6 &&
    attrs.length === 1
  ) {
    const first = attrs[0];
    if (
      first &&
      first.value_type === 5 &&
      typeof first.value === 'string' &&
      typeof first.key === 'string' &&
      /^prop\.(?:[a-zA-Z0-9_.-]+\.)?\d+\.\d+$/.test(first.key)
    ) {
      const paramId = Number(first.key.split('.').at(-1));
      if (
        spec.properties.some(
          (p) =>
            p.siid === Number(key.split('.')[1]) && p.piid === paramId && p.format === 'string',
        )
      ) {
        return [{ ...base, virtualKey: first.key }];
      }
    }
    return [];
  }
  const attr = asObject(card.attr_new) ?? asObject(card.attr);
  const params = asObject(attr?.params);
  const range = readRange(params);
  if (range && attr) {
    const choices = params?.opt_list ?? attr.opt_list;
    const kid = numericId(attr.attr_id);
    if (Array.isArray(choices) && iid(kid)) {
      return choices.flatMap((value) => {
        const item = asObject(value);
        const operator = item?.opt;
        const vid = numericId(item?.id);
        if (
          (operator === '<' ||
            operator === '>' ||
            operator === '=' ||
            (condition && operator === 'in')) &&
          Number.isSafeInteger(vid)
        ) {
          return [{ ...base, range, operator, optionIds: [{ kid, vid }] }];
        }
        return [];
      });
    }
    const operator =
      params?.json_val_tag === 'equal'
        ? '='
        : params?.json_val_tag === 'min'
          ? '<'
          : params?.json_val_tag === 'max'
            ? '>'
            : undefined;
    return operator ? [{ ...base, range, operator }] : [];
  }
  const raw = asObject(card.value);
  if (
    condition &&
    card.plug_id &&
    property &&
    typeof raw?.min === 'number' &&
    typeof raw.max === 'number' &&
    raw.min <= raw.max &&
    Number.isFinite(raw.min) &&
    Number.isFinite(raw.max)
  ) {
    return [{ ...base, range: [raw.min, raw.max, property.valueRange?.[2] ?? 0], operator: 'in' }];
  }
  if (truthyFlag(card.need_fill) || card.plug_id) return [];
  if (!condition && isEvent && valueType === 5 && (card.value == null || isScalar(card.value)))
    return [{ ...base, value: card.value ?? '' }];
  if (!condition && isEvent && valueType === 6 && attrs.length)
    return [{ ...base, value: { sub_props: { attr: attrs } } }];
  if (
    valueType === 3 &&
    typeof raw?.min === 'number' &&
    typeof raw.max === 'number' &&
    Number.isFinite(raw.min) &&
    Number.isFinite(raw.max) &&
    raw.min <= raw.max
  ) {
    return [{ ...base, value: { min: raw.min, max: raw.max } }];
  }
  if ([1, 2, 4, 5].includes(valueType) && property && hasValidValue(property, card.value))
    return [{ ...base, value: card.value }];
  return [];
}

export interface AppCatalogue {
  device: CloudDeviceSpec['device'];
  actions: Map<string, ActionCard>;
  triggers: Map<string, InputCard>;
  conditions: Map<string, InputCard>;
  rawCards: Map<string, JsonObject>;
}

function eventAddresses(raw: unknown): Set<string> {
  const events = new Set<string>();
  for (const serviceRaw of list(asObject(raw)?.services)) {
    const service = asObject(serviceRaw);
    if (!iid(service?.iid)) continue;
    for (const eventRaw of list(service?.events)) {
      const event = asObject(eventRaw);
      if (iid(event?.iid)) events.add(`event.${service?.iid}.${event?.iid}`);
    }
  }
  return events;
}

export async function appCatalogue(
  client: AppAutomationClient,
  homeId: string,
  did: string,
): Promise<AppCatalogue> {
  const [home, device] = await Promise.all([
    client.home(homeId),
    client.devices.resolveDevice({ homeId, did }),
  ]);
  if (device.home_id !== homeId || device.did !== did)
    invalid('App card device must belong to this home');
  return compileAppCatalogue(client, homeId, device, tcaGroups(client, home, did));
}

type TcaGroup = ReturnType<typeof AppTca.parse>['TCA_list']['model_TCA_list'][number];

async function* tcaGroups(
  client: AppAutomationClient,
  home: { id: string; uid: number },
  did?: string,
) {
  const seen = new Set<string>();
  let cursor: JsonObject = {};
  for (let page = 0; page < 25; page++) {
    const reply = appParse(
      AppTca,
      await client.transport.request(`${APP_SCENE_SERVICE}GetSceneTCAConfigV3`, {
        app_version: 13,
        query_type: did ? 1 : 2,
        with_spec: 1,
        limit: 20,
        status_filter: 1,
        home_data_list: [{ home_id: home.id, owner_uid: home.uid, did: did ? [did] : [] }],
        ...cursor,
      }),
      'scene cards',
    );
    yield* reply.TCA_list.model_TCA_list;
    if (!reply.has_more) return;
    const key = factualHash([reply.max_home_id, reply.max_did]);
    if ((!reply.max_home_id && !reply.max_did) || seen.has(key)) break;
    seen.add(key);
    cursor = { max_home_id: reply.max_home_id, max_did: reply.max_did };
  }
  throw new SchemaError('Mi Home App card pagination did not complete', domain);
}

export async function appHomeCatalogue(client: AppAutomationClient, homeId: string) {
  const home = await client.home(homeId);
  const devices = await client.devices.listDevices(homeId);
  const index = new Map<string, TcaGroup[]>();
  let bulkFallback = false;
  try {
    for await (const group of tcaGroups(client, home)) {
      for (const entry of group.dids ?? []) {
        const did = typeof entry === 'string' ? entry : entry.did;
        const groups = index.get(did) ?? [];
        groups.push(group);
        index.set(did, groups);
      }
    }
  } catch (error) {
    if (
      !(error instanceof XggError) ||
      error.code === 'AUTH_REQUIRED' ||
      error.code === 'AUTH_EXPIRED'
    )
      throw error;
    index.clear();
    bulkFallback = true;
  }
  const catalogues = [];
  for (const device of devices) {
    const groups = index.get(device.did)?.filter((group) => group.model === device.model);
    const source = groups?.length ? 'home' : 'device-fallback';
    const catalogue = groups?.length
      ? await compileAppCatalogue(client, homeId, device, groups)
      : await appCatalogue(client, homeId, device.did);
    catalogues.push({ ...describeAppCards(catalogue), catalogueSource: source });
  }
  return { homeId, bulkFallback, catalogues };
}

async function compileAppCatalogue(
  client: AppAutomationClient,
  homeId: string,
  device: CloudDeviceSpec['device'],
  groups: AsyncIterable<TcaGroup> | TcaGroup[],
): Promise<AppCatalogue> {
  const did = device.did;
  let spec: CloudDeviceSpec = { specType: '', properties: [], actions: [], device };
  let events = new Set<string>();
  const result: AppCatalogue = {
    device,
    actions: new Map(),
    triggers: new Map(),
    conditions: new Map(),
    rawCards: new Map(),
  };
  const remember = <T>(
    rows: Map<string, T>,
    kind: 'action' | 'trigger' | 'condition',
    parsed: T,
    raw: JsonObject,
  ) => {
    const id = factualHash([kind, homeId, did, parsed]).slice(0, 24);
    rows.set(id, parsed);
    result.rawCards.set(id, raw);
  };
  for await (const group of groups) {
    if (
      group.model !== spec.device.model ||
      (group.dids && !group.dids.some((d) => (typeof d === 'string' ? d : d.did) === did))
    )
      continue;
    const applicable = (rows: unknown[] | null | undefined) =>
      (rows ?? []).flatMap((raw) => {
        const card = asObject(raw);
        return card && applies(card, device) ? [card] : [];
      });
    const actions = applicable(group.value?.action_list);
    const inputs = applicable(group.value?.launch);
    if (
      !spec.specType &&
      device.spec_type &&
      [...actions, ...inputs].some((card) => numericId(card.protocol_type) === 2)
    ) {
      spec = { ...(await client.devices.specByType(device.spec_type)), device };
      events = eventAddresses(await client.transport.getSpec(spec.specType));
    }
    for (const card of actions) {
      const action = actionCard(card, spec);
      if (action) remember(result.actions, 'action', action, card);
    }
    for (const card of inputs) {
      for (const trigger of inputCards(card, spec, events, false)) {
        remember(result.triggers, 'trigger', trigger, card);
      }
      for (const condition of inputCards(card, spec, events, true)) {
        remember(result.conditions, 'condition', condition, card);
      }
    }
  }
  return result;
}

export function describeAppCards(catalogue: AppCatalogue) {
  const { device, actions, triggers, conditions } = catalogue;
  const inputs = (rows: Map<string, InputCard>) =>
    [...rows].map(([cardId, c]) => ({
      cardId,
      name: c.name,
      key: c.key,
      dialect: c.protocol === 1 ? ('vendor' as const) : ('miot' as const),
      parameterized: c.parameterized === true,
      ...(c.range && { range: c.range, operator: c.operator }),
      ...(c.sustained && { sustained: true }),
      ...(c.virtualKey && { virtualEvent: true, valueFormat: 'string' }),
      ...(!c.parameterized && !c.range && !c.virtualKey && { fixed: true }),
    }));
  return {
    device,
    actions: [...actions].map(([cardId, c]) => ({
      cardId,
      name: c.name,
      dialect: c.dialect ?? 'miot',
      parameterized: c.parameterized === true,
      ...('command' in c && { command: c.command, saId: c.saId }),
      ...('address' in c && c.address),
      ...('range' in c && c.range && { range: c.range }),
      ...('value' in c && c.value !== undefined && { fixedValue: c.value }),
      ...('virtual' in c && c.virtual && { virtualEvent: true }),
      ...('textEncoding' in c && {
        inputs: [{ name: 'text', format: 'string' as const, textLimit: c.textLimit }],
      }),
      ...('fields' in c &&
        c.fields?.length && {
          inputs: c.fields.map(({ property, fixed, textLimit }) => ({
            property,
            fixed,
            textLimit,
          })),
        }),
    })),
    triggers: inputs(triggers),
    conditions: inputs(conditions),
  };
}

function checkRange(value: unknown, [min, max, step]: Range): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < min ||
    value > max ||
    (step > 0 && Math.abs((value - min) / step - Math.round((value - min) / step)) > 1e-7)
  ) {
    invalid('Value is outside the selected App card range or step');
  }
  return value;
}

export function wireAppAction(
  catalogue: AppCatalogue,
  ref: {
    cardId: string;
    value?: Scalar | undefined;
    inputs?: Scalar[] | undefined;
    delaySeconds?: number | undefined;
  },
  order: number,
  uid: string,
) {
  const card = catalogue.actions.get(ref.cardId);
  if (!card) invalid('App action card changed or is unavailable; reload cards');
  if (card.parameterized) invalid('This parameterized App action card is read-only');
  const { device } = catalogue;
  let value: unknown;
  let command: string;
  if (card.dialect === 'vendor') {
    command = card.command;
    if ('textEncoding' in card) {
      if (ref.value !== undefined) invalid('Use inputs for an App action card');
      const inputs = ref.inputs ?? [];
      if (inputs.length !== 1) invalid('Inputs do not match the App action card');
      const text = inputs[0];
      if (typeof text !== 'string' || !text.trim() || text.length > card.textLimit)
        invalid('App text parameter is empty or too long');
      value = card.textEncoding === 'array' ? [text] : text;
    } else {
      if (ref.value !== undefined || ref.inputs !== undefined)
        invalid('A fixed vendor App action card does not accept value or inputs');
      value = card.value;
    }
  } else if ('aiid' in card.address) {
    command = 'action';
    if (ref.value !== undefined) invalid('Use inputs for an App action card');
    const fields = card.fields ?? [];
    const inputs = ref.inputs ?? [];
    if (inputs.length !== fields.filter((field) => field.fixed === undefined).length)
      invalid('Inputs do not match the App action card');
    let index = 0;
    const args = fields.map(({ property, fixed, textLimit }) => {
      const value = fixed ?? inputs[index++];
      assertCloudPropertyValue(property, value);
      if (textLimit && (typeof value !== 'string' || !value.trim() || value.length > textLimit))
        invalid('App text parameter is empty or too long');
      return { did: device.did, piid: property.piid, ...(card.virtual && { siid: 0 }), value };
    });
    value = { did: device.did, ...card.address, in: args };
  } else {
    command = 'set_properties';
    if (ref.inputs !== undefined || (!card.range && ref.value !== undefined))
      invalid('This property card does not accept the supplied input');
    const selected = card.range ? checkRange(ref.value, card.range) : card.value;
    if (!card.property) invalid('App property card has no verified property');
    assertCloudPropertyValue(card.property, selected);
    value = [{ did: device.did, ...card.address, value: selected }];
  }
  const vendor = card.dialect === 'vendor';
  return {
    group_id: 0,
    id: vendor ? card.saId : order,
    order,
    type: 0,
    name: card.name,
    payload: '',
    payload_json: {
      command,
      delay_time: ref.delaySeconds ?? 0,
      device_name: device.name,
      did: device.did,
      model: device.model,
      ...(!vendor && { uid }),
      ...(card.dialect === 'vendor' && 'plugId' in card && card.plugId && { plug_id: card.plugId }),
      value,
    },
    protocol_type: vendor ? 1 : 2,
    sa_id: card.saId,
    from: 1,
    device_group_id: 0,
    nested_scene_info: null,
    std_sa_id: '',
    option_ids: [],
    data_ver: 0,
    need_fill: 0,
  };
}

export function wireAppInput(
  catalogue: AppCatalogue,
  ref: {
    cardId: string;
    value?: Scalar | [number, number] | undefined;
    durationSeconds?: number | undefined;
  },
  order: number,
  condition: boolean,
) {
  const card = (condition ? catalogue.conditions : catalogue.triggers).get(ref.cardId);
  if (!card) invalid('App input card changed or is unavailable; reload cards');
  if (card.parameterized) invalid('This parameterized App input card is read-only');
  const duration = ref.durationSeconds ?? 0;
  if (duration > 0 && !card.sustained) invalid('This card does not support duration');
  let value = card.value;
  let valueType = card.valueType;
  if (card.virtualKey) {
    if (typeof ref.value !== 'string' || !ref.value.trim() || ref.value.length > 500)
      invalid('Virtual event cards require a nonempty exact text signal');
    value = { sub_props: { attr: [{ key: card.virtualKey, value: ref.value, value_type: 5 }] } };
  } else if (card.range && card.operator === 'in') {
    if (!Array.isArray(ref.value) || ref.value[0] > ref.value[1])
      invalid('App interval requires ordered bounds');
    value = {
      min: checkRange(ref.value[0], card.range),
      max: checkRange(ref.value[1], card.range),
    };
    valueType = 3;
  } else if (card.range) {
    const number = checkRange(ref.value, card.range);
    if (card.property) assertCloudPropertyValue(card.property, number);
    value =
      card.operator === '='
        ? number
        : card.operator === '>'
          ? { min: number, max: card.range[1] }
          : { min: card.range[0], max: number };
    valueType = typeof value === 'number' ? (Number.isInteger(value) ? 1 : 2) : 3;
  } else if (ref.value !== undefined) {
    invalid('App card has a fixed value');
  }
  const { device } = catalogue;
  return {
    id: 0,
    order,
    src: 'device',
    key: card.key,
    extra: '',
    value: '',
    name: card.name,
    value_type: valueType,
    extra_json: { did: device.did, model: device.model, device_name: device.name },
    value_json: value,
    protocol_type: card.protocol,
    sc_id: card.scId,
    from: 1,
    value_operation: card.operation,
    std_sc_id: '',
    duration,
    option_ids: card.optionIds ?? [],
    data_ver: card.version,
    ...(condition && { need_fill: 0 }),
  };
}
