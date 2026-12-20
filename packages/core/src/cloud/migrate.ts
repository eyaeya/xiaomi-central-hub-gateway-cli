import { isDeepStrictEqual } from 'node:util';
import {
  type ResourceDeps,
  type RuleView,
  getRule,
  listDevices,
  listRules,
  upsertGraph,
  viewRule,
} from '../resources/index.js';
import { withResourceMutationWorkflow } from '../resources/mutation-workflow.js';
import { AuthExpiredError, AuthRequiredError, NotConfirmedError } from '../transport/errors.js';
import { decodeSection } from './app-actions.js';
import { type AppCatalogue, appCatalogue, wireAppAction, wireAppInput } from './app-cards.js';
import { assertRenameDefinition, submitAppEdit, updatedAppAutomationBody } from './app-write.js';
import {
  type AppAutomationClient,
  type JsonObject,
  asObject,
  canonicalAppValue,
  factualHash,
} from './app.js';
import { type SaveAudit, confirmPlan, reject } from './household.js';
import { restoreSections, sameSceneMetadata } from './scene-ops.js';

const keys = [
  'scene_action',
  'scene_else_action',
  'scene_trigger',
  'scene_condition',
  'timewindow',
];
function sections(w: JsonObject) {
  return Object.fromEntries(
    keys.map((k) => [k, canonicalAppValue(decodeSection(w[k] || null), true)]),
  );
}
function hasRef(value: unknown, did: string): boolean {
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value).some(
    ([key, v]) => (key === 'did' && String(v) === did) || hasRef(v, did),
  );
}
function change(object: JsonObject, device: AppCatalogue['device']) {
  object.did = device.did;
  if (Object.hasOwn(object, 'device_name')) object.device_name = device.name;
  if (Object.hasOwn(object, 'model')) object.model = device.model;
}
export function replaceReferences(wire: JsonObject, old: string, catalogue: AppCatalogue) {
  const output = sections(wire);
  const { device } = catalogue;
  if (hasRef(output, device.did)) reject('Destination already present in rule');
  let count = 0;
  for (const [key, field] of [
    ['scene_action', 'actions'],
    ['scene_else_action', 'actions'],
    ['scene_trigger', 'triggers'],
    ['scene_condition', 'conditions'],
  ] as const) {
    const rows = asObject(output[key])?.[field];
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      const card = asObject(row);
      if (!card || !hasRef(card, old)) continue;
      if (field === 'actions') {
        const payload = asObject(card.payload_json);
        if (
          card.type !== 0 ||
          !payload ||
          payload.did !== old ||
          payload.model !== device.model ||
          card.device_group_id ||
          card.group_id
        )
          reject('Unsupported grouped or indirect device card');
        const supported = [...catalogue.actions].some(([cardId, c]) => {
          if (
            c.parameterized ||
            c.saId !== card.sa_id ||
            (c.dialect === 'vendor' ? 1 : 2) !== card.protocol_type
          )
            return false;
          const test = structuredClone(payload);
          if (c.dialect !== 'vendor') {
            const args = asObject(Array.isArray(test.value) ? test.value[0] : test.value);
            if (!args || args.did !== old) return false;
            change(args, device);
            if (Array.isArray(args.in))
              for (const item of args.in) {
                if (item.did !== old) return false;
                change(item, device);
              }
          }
          const v = asObject(Array.isArray(test.value) ? test.value[0] : test.value);
          try {
            const selected =
              c.dialect === 'vendor'
                ? 'textEncoding' in c
                  ? {
                      inputs:
                        c.textEncoding === 'array'
                          ? Array.isArray(test.value) &&
                            test.value.length === 1 &&
                            typeof test.value[0] === 'string'
                            ? [test.value[0]]
                            : undefined
                          : typeof test.value === 'string'
                            ? [test.value]
                            : undefined,
                    }
                  : {}
                : c.range
                  ? { value: v?.value as number }
                  : c.fields
                    ? {
                        inputs: c.fields.flatMap((f, i) =>
                          f.fixed === undefined
                            ? [Array.isArray(v?.in) ? v.in[i]?.value : undefined]
                            : [],
                        ),
                      }
                    : {};
            const built = wireAppAction(catalogue, { cardId, ...selected }, 1, '').payload_json;
            return (
              built.command === test.command &&
              isDeepStrictEqual(built.value, test.value) &&
              (!(c.dialect === 'vendor' && 'plugId' in c && c.plugId) ||
                built.plug_id === test.plug_id ||
                test.plug_id === undefined)
            );
          } catch {
            return false;
          }
        });
        if (!supported) reject('No matching action in replacement catalogue');
        change(payload, device);
        if (card.protocol_type === 2) {
          const value = asObject(Array.isArray(payload.value) ? payload.value[0] : payload.value);
          if (!value) reject('Missing property write');
          change(value, device);
          if (Array.isArray(value.in))
            for (const input of value.in) {
              const arg = asObject(input);
              if (arg?.did === old) change(arg, device);
            }
        }
      } else {
        const extra = asObject(card.extra_json);
        const cards = field === 'triggers' ? catalogue.triggers : catalogue.conditions;
        if (
          !extra ||
          extra.did !== old ||
          extra.model !== device.model ||
          ![...cards].some(([cardId, c]) => {
            if (
              c.parameterized ||
              c.key !== card.key ||
              c.scId !== card.sc_id ||
              c.operation !== card.value_operation ||
              c.protocol !== card.protocol_type
            )
              return false;
            const val = asObject(card.value_json);
            const value = c.range
              ? c.operator === '>'
                ? val?.min
                : c.operator === '<'
                  ? val?.max
                  : c.operator === 'in'
                    ? [val?.min, val?.max]
                    : card.value_json
              : undefined;
            if (
              card.duration != null &&
              (!Number.isSafeInteger(card.duration) ||
                Number(card.duration) < 0 ||
                Number(card.duration) % 60 !== 0)
            )
              return false;
            try {
              const built = wireAppInput(
                catalogue,
                {
                  cardId,
                  value: value as number | undefined,
                  durationSeconds: Number(card.duration ?? 0),
                },
                1,
                field === 'conditions',
              );
              return (
                isDeepStrictEqual(built.value_json, card.value_json) &&
                isDeepStrictEqual(built.option_ids, card.option_ids ?? []) &&
                built.value_type === card.value_type
              );
            } catch {
              return false;
            }
          })
        )
          reject('Incompatible input card');
        change(extra, device);
      }
      count++;
    }
  }
  if (!count || hasRef(output, old)) reject('Unresolved references');
  return { output, count };
}
type Hub = { id: string; deps: ResourceDeps; backup: () => Promise<string | null> };
type Step = {
  source: 'app' | 'gateway';
  id: string;
  name: string;
  enabled: boolean;
  count: number;
  revision: string;
  run: (save: SaveAudit) => Promise<string | null>;
};
export async function migrateDevice(
  api: AppAutomationClient,
  homeId: string,
  old: string,
  next: string,
  only: string[] | undefined,
  hub?: Hub,
  apply?: { id: string; save: SaveAudit },
) {
  if (
    !old ||
    old.startsWith('group.') ||
    next.startsWith('group.') ||
    old === next ||
    only?.some((x) => !x.trim())
  )
    reject('Choose distinct devices and a valid scope');
  const inventory = await api.devices.listDevices(homeId);
  const before = inventory.find((d) => d.did === old && d.home_id === homeId);
  const catalogue = await appCatalogue(api, homeId, next);
  const device = catalogue.device;
  if (
    !device.isOnline ||
    !device.model ||
    device.groupMembers ||
    (before && (before.model !== device.model || before.spec_type !== device.spec_type))
  )
    reject('Replacement must be online with the same model and spec');
  let lastSnapshot: string | null = null;
  let sent = false;
  const steps: Step[] = [];
  const blockers: string[] = [];
  const groups = inventory.filter((d) => d.groupMembers?.includes(old)).map((d) => d.did);
  const targets = [];
  const candidates: { id: string; kind: 'manual' | 'automation' }[] = [];
  await api.compareScenes(homeId, (scene, wire) => {
    if (only && !only.includes(scene.id)) return;
    try {
      if (!wire) throw Error();
      const def = sections(wire);
      if (hasRef(def, next) && hasRef(def, old)) throw Error();
      if (!hasRef(def, old)) return;
      if (scene.kind === 'voice') throw Error();
      candidates.push({ id: scene.id, kind: scene.kind });
    } catch {
      blockers.push(scene.id);
    }
  });
  if (candidates.length > 100) reject('Choose up to 100 affected rules per run');
  const home = await api.home(homeId);
  for (const { id, kind } of candidates) {
    try {
      const current = await api.automationForMutation(homeId, id, false, kind);
      if (!current) throw Error();
      assertRenameDefinition(current.wire);
      const { output, count } = replaceReferences(current.wire, old, catalogue);
      const body = updatedAppAutomationBody(current.wire, home, id, current.enabled, output);
      if (kind === 'manual')
        Object.assign(body, { app_version: 19, edit_from: 1, value_format: 1 });
      steps.push({
        source: 'app',
        id,
        name: current.scene.name,
        enabled: current.enabled,
        count,
        revision: current.revision,
        run: async (save) => {
          const again = await api.automationForMutation(homeId, id, false, kind);
          if (again?.revision !== current.revision) reject('Concurrent App change');
          const snapshot = await save({
            operation: 'device.migrate',
            target: { homeId, id },
            request: { old, next },
            before: current.scene,
          });
          lastSnapshot = snapshot;
          sent = true;
          await submitAppEdit(api, restoreSections(current.wire, body), id, {
            domain: 'cloud',
            snapshot,
          });
          const saved = await api.automationForMutation(homeId, id, false, kind);
          if (
            !saved ||
            saved.scene.name !== current.scene.name ||
            saved.enabled !== current.enabled ||
            saved.createTime !== current.createTime ||
            !sameSceneMetadata(kind, body, saved.wire) ||
            !isDeepStrictEqual(output, sections(saved.wire))
          )
            reject('Migration readback mismatch');
          return snapshot;
        },
      });
    } catch (e) {
      if (e instanceof AuthRequiredError || e instanceof AuthExpiredError) throw e;
      blockers.push(id);
    }
  }
  if (hub) {
    const gatewayDevices = await listDevices(hub.deps);
    const target = gatewayDevices[next];
    const rules = (await listRules(hub.deps)).filter((r) => !only || only.includes(r.id));
    if (rules.length > 300) reject('Choose up to 300 gateway rules');
    for (const cfg of rules) {
      const graph: RuleView = { ...(await getRule(cfg.id, hub.deps)), cfg };
      if (graph.id !== cfg.id) reject('Inconsistent rule identity');
      if (!hasRef(graph.nodes, old)) continue;
      const nodes = structuredClone(graph.nodes);
      let count = 0;
      for (const n of nodes) {
        const props = asObject(n.props);
        if (
          !props ||
          props.did !== old ||
          ![
            'deviceInput',
            'deviceOutput',
            'deviceGet',
            'deviceInputSetVar',
            'deviceGetSetVar',
          ].includes(n.type)
        )
          continue;
        if (
          !target ||
          !target.online ||
          !(target.specV2Access || target.specV3Access) ||
          target.model !== device.model ||
          !target.urn ||
          target.urn !== asObject(n.cfg)?.urn
        )
          continue;
        props.did = next;
        count++;
      }
      if (!count || hasRef(nodes, old) || hasRef(graph.nodes, next)) {
        blockers.push(cfg.id);
        continue;
      }
      steps.push({
        source: 'gateway',
        id: cfg.id,
        name: cfg.userData.name,
        enabled: cfg.enable,
        count,
        revision: factualHash(graph),
        run: async () =>
          withResourceMutationWorkflow(hub.deps, 'device.migrate', async () => {
            const snapshot = await hub.backup();
            lastSnapshot = snapshot;
            if (!isDeepStrictEqual(await viewRule(cfg.id, hub.deps), graph))
              reject('Concurrent graph change');
            sent = true;
            await upsertGraph({ ...graph, nodes }, hub.deps, {
              validate: true,
              beforeWrite: async () => {
                if (!isDeepStrictEqual(await viewRule(cfg.id, hub.deps), graph))
                  reject('Concurrent graph change');
              },
            });
            const saved = await viewRule(cfg.id, hub.deps);
            if (!isDeepStrictEqual(saved.nodes, nodes) || saved.cfg.enable !== cfg.enable)
              reject('Graph readback mismatch');
            return snapshot;
          }),
      });
    }
  }
  steps.sort((a, b) => a.id.localeCompare(b.id));
  for (const { run: _run, ...target } of steps) targets.push(target);
  if (only)
    for (const id of only)
      if (!targets.some((t) => t.id === id) && !blockers.includes(id)) blockers.push(id);
  const plan = {
    homeId,
    old,
    next,
    oldModel: before?.model,
    newModel: device.model,
    newName: device.name,
    gateway: hub?.id ?? 'not-queried',
    targets,
    blockers: blockers.sort(),
    groups: groups.sort(),
    excluded: 'room categories and device groups',
  };
  const planId = factualHash(plan);
  if (!apply) return { ...plan, planId, status: 'preview' };
  confirmPlan(planId, apply.id);
  if (!steps.length || blockers.length || (groups.length && !only))
    reject('Resolve blockers or explicitly select supported direct references');
  const completed = [];
  for (const step of steps) {
    lastSnapshot = null;
    sent = false;
    try {
      const snapshot = await step.run(apply.save);
      completed.push({ id: step.id, source: step.source, snapshot });
    } catch (e) {
      const details = {
        completed,
        source: step.source,
        inspect: step.id,
        snapshot: lastSnapshot,
        attempted: sent,
        remaining: steps.slice(completed.length + 1).map((s) => s.id),
      };
      if (e instanceof AuthExpiredError)
        throw new AuthExpiredError(e.message, { ...e.details, ...details });
      if (e instanceof AuthRequiredError)
        throw new AuthRequiredError(e.message, { ...e.details, ...details });
      throw new NotConfirmedError(
        'Migration stopped. Inspect current ID before previewing recovery.',
        details,
      );
    }
  }
  return { ...plan, status: 'readback', completed };
}
