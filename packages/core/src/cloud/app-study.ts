// SPDX-License-Identifier: GPL-3.0-or-later
import { z } from 'zod';
import { AppHistoryEntry, AppId } from '../schemas/cloud-app.js';
import { ConfigError } from '../transport/errors.js';
import type { HabitLearningStudyStore } from '../usecases/habit-learning-store.js';
import { type AppAutomationClient, appHistoryAttributor, asObject, factualHash } from './app.js';

type AppStudyStore = Pick<HabitLearningStudyStore, 'readState' | 'readJournal' | 'withLock'>;

const epoch = z.number().int().nonnegative();
const planShape = z.object({
  source: z.literal('app'),
  homeId: AppId,
  since: epoch,
  until: epoch,
  timeZone: z.string().min(1).max(80),
  deviceIds: z.array(AppId).max(300),
  excludedDeviceIds: z.array(AppId).max(300),
  excludedRoomIds: z.array(AppId).max(300),
});
const planSchema = planShape.extend({ planId: z.string().regex(/^[a-f0-9]{64}$/) });
type StudyPlan = z.output<typeof planSchema>;

const gapSchema = z.object({
  reason: z.string().max(128),
  deviceIds: z.array(AppId).max(300),
  cursor: epoch,
  code: z.string().optional(),
});
const configEntry = z.object({
  id: AppId,
  name: z.string().max(1024),
  kind: z.enum(['automation', 'manual', 'voice']),
  enabled: z.boolean().optional(),
  schedules: z.array(z.string().max(256)).max(64),
  definitionPartial: z.boolean(),
});
const pendingScan = z.object({
  since: epoch,
  until: epoch,
  batches: z
    .array(z.object({ deviceIds: z.array(AppId).min(1).max(20), cursor: epoch }))
    .min(1)
    .max(15),
});
const checkpoint = z.object({
  schemaVersion: z.literal(1),
  plan: planSchema,
  scannedThrough: epoch.optional(),
  config: z.array(configEntry).max(6000).optional(),
  configScope: z.object({ outside: epoch, unresolved: epoch }).optional(),
  pending: pendingScan.optional(),
  gaps: z.array(gapSchema).max(2000),
});
const clarification = z
  .object({
    time: epoch,
    sceneId: AppId.optional(),
    statement: z.string().trim().min(1).max(500),
  })
  .strict();
const clarifications = z.array(clarification).max(128);
const logRecord = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('execution'),
    fingerprint: z.string(),
    entry: AppHistoryEntry,
    attributionVerified: z.boolean().optional(),
    candidateSceneIds: z.array(AppId).max(6000).optional(),
  }),
  z.object({
    kind: z.literal('user-clarification'),
    fingerprint: z.string(),
    entry: clarification,
  }),
]);

async function stateFor(store: AppStudyStore) {
  const raw = await store.readState();
  const parsed = checkpoint.safeParse(raw);
  if (!parsed.success) throw new ConfigError('No valid App study checkpoint in this directory');
  const { planId, ...fields } = parsed.data.plan;
  if (factualHash(fields) !== planId)
    throw new ConfigError('App study checkpoint plan identity does not match');
  return parsed.data;
}

export async function planAppStudy(
  api: AppAutomationClient,
  store: AppStudyStore,
  input: Omit<StudyPlan, 'source' | 'planId' | 'deviceIds'> & { deviceIds?: string[] },
) {
  if (input.until < input.since || input.until - input.since > 31 * 86400) {
    throw new ConfigError('App study window must be ordered and at most 31 days');
  }
  try {
    new Intl.DateTimeFormat('en', { timeZone: input.timeZone });
  } catch {
    throw new ConfigError('Invalid IANA time zone');
  }
  const devices = await api.devices.listDevices(input.homeId);
  const selected = new Set(input.deviceIds);
  const excludedDeviceIds = [...new Set(input.excludedDeviceIds)].sort();
  const excludedRoomIds = [...new Set(input.excludedRoomIds)].sort();
  const available = new Set(devices.map((device) => device.did));
  if ([...selected, ...excludedDeviceIds].some((did) => !available.has(did))) {
    throw new ConfigError('Selected and excluded device IDs must belong to the study home');
  }
  const excludedDevices = new Set(excludedDeviceIds);
  const excludedRooms = new Set(excludedRoomIds);
  const scope = devices.filter(
    (device) =>
      (!selected.size || selected.has(device.did)) &&
      !excludedDevices.has(device.did) &&
      (!excludedRooms.size || (device.room_id !== undefined && !excludedRooms.has(device.room_id))),
  );
  const parsed = planShape.safeParse({
    source: 'app',
    homeId: input.homeId,
    since: input.since,
    until: input.until,
    timeZone: input.timeZone,
    deviceIds: scope.map((device) => device.did).sort(),
    excludedDeviceIds,
    excludedRoomIds,
  });
  if (!parsed.success || !scope.length)
    throw new ConfigError('Select between 1 and 300 eligible App study devices');
  const plan = { ...parsed.data, planId: factualHash(parsed.data) };
  await store.withLock(async (transaction) => {
    if ((await transaction.readState()) !== undefined) {
      throw new ConfigError(
        'App study directory already has a plan; choose another directory to change scope',
      );
    }
    await transaction.writeState({ schemaVersion: 1, plan, gaps: [] });
  });
  return plan;
}

export async function collectAppStudy(
  api: AppAutomationClient,
  store: AppStudyStore,
  confirmedPlanId: string,
  rawClarifications: unknown = [],
  now = Math.floor(Date.now() / 1000),
) {
  const notes = clarifications.safeParse(rawClarifications);
  if (!notes.success) throw new ConfigError('Invalid App study clarifications');
  return store.withLock(async (transaction) => {
    const state = await stateFor(store);
    const { plan } = state;
    if (plan.planId !== confirmedPlanId)
      throw new ConfigError('Review this App study and provide its exact plan ID');
    const through = Math.min(plan.until, now);
    if (through < plan.since)
      throw new ConfigError('App study has not reached its observation window');
    if (notes.data.some((note) => note.time < plan.since || note.time > through)) {
      throw new ConfigError('Clarification times must be inside the observed study window');
    }
    const pending = state.pending;
    const first =
      pending?.since ?? (state.configScope ? (state.scannedThrough ?? plan.since) : plan.since);
    const last = pending?.until ?? through;
    if (last > through)
      throw new ConfigError('App study observation clock moved before its checkpoint');
    const devices = new Set(plan.deviceIds);
    const [result, scenes] = await Promise.all([
      api.history({
        homeId: plan.homeId,
        deviceIds: plan.deviceIds,
        since: first,
        until: last,
        ...(pending && { resume: pending.batches }),
      }),
      api.views(plan.homeId),
    ]);
    const configScope = { outside: 0, unresolved: 0 };
    const config = scenes.flatMap((scene) => {
      if (scene.issues.length || scene.references.some((ref) => ref.status !== 'resolved')) {
        configScope.unresolved++;
        return [];
      }
      if (!scene.deviceIds.length) {
        configScope.unresolved++;
        return [];
      }
      if ([...scene.deviceIds, ...scene.referencedDeviceIds].some((did) => !devices.has(did))) {
        configScope.outside++;
        return [];
      }
      const triggers = asObject(scene.definition.scene_trigger)?.triggers;
      const schedules = Array.isArray(triggers)
        ? triggers
            .flatMap((raw) => {
              const trigger = asObject(raw);
              return trigger?.src === 'timer' && typeof trigger.value_json === 'string'
                ? [trigger.value_json]
                : [];
            })
            .slice(0, 64)
        : [];
      return [
        {
          id: scene.id,
          name: scene.name,
          kind: scene.kind,
          enabled: scene.enabled,
          schedules,
          definitionPartial: false,
        },
      ];
    });
    if (!z.array(configEntry).max(6000).safeParse(config).success)
      throw new ConfigError('Unsupported App study configuration');
    const existing = (await store.readJournal()).map((raw) => logRecord.parse(raw));
    const retained = existing.filter(
      (row) => row.kind === 'user-clarification' || row.attributionVerified !== undefined,
    );
    const fingerprints = new Set(retained.map((row) => row.fingerprint));
    const attribute = appHistoryAttributor(scenes);
    const allowedScenes = new Set(config.map((scene) => scene.id));
    const incoming = [
      ...result.records.flatMap(({ fingerprint, ...entry }) => {
        const { confirmedId, candidateIds } = attribute(entry);
        const attributionVerified = confirmedId !== undefined && allowedScenes.has(confirmedId);
        const scopedActions =
          entry.msg?.filter((action) => action.target && devices.has(action.target)) ?? [];
        if (!attributionVerified && !scopedActions.length) return [];
        // A selected device appearing in a mixed run does not authorize its other actions or name.
        const { name, msg: _originalActions, ...metadata } = entry;
        return [
          {
            kind: 'execution' as const,
            fingerprint,
            attributionVerified,
            candidateSceneIds: candidateIds.filter((id) => allowedScenes.has(id)),
            entry: {
              ...metadata,
              ...(attributionVerified && name !== undefined && { name }),
              msg: scopedActions,
            },
          },
        ];
      }),
      ...notes.data.map((entry) => ({
        kind: 'user-clarification' as const,
        fingerprint: factualHash(['clarification', entry]),
        entry,
      })),
    ];
    const newRecords = incoming.filter((record) => {
      if (fingerprints.has(record.fingerprint)) return false;
      fingerprints.add(record.fingerprint);
      return true;
    });
    if (retained.length !== existing.length) {
      // Older versions wrote unscoped entries. Drop them atomically under the study lock.
      await transaction.replaceJournal([...retained, ...newRecords]);
    } else {
      await transaction.appendJournal(newRecords);
    }
    const retainedGaps = new Map(
      [...(state.configScope ? state.gaps : []), ...result.gaps]
        .filter((gap) => !['page-limit', 'history-size-limit', 'page-failed'].includes(gap.reason))
        .map((gap) => [JSON.stringify(gap), gap]),
    );
    const gaps = [
      ...retainedGaps.values(),
      ...result.gaps.filter((gap) =>
        ['page-limit', 'history-size-limit', 'page-failed'].includes(gap.reason),
      ),
    ].slice(-2000);
    const next = result.continuations?.length
      ? { since: first, until: last, batches: result.continuations }
      : undefined;
    await transaction.writeState({
      schemaVersion: 1,
      plan,
      scannedThrough: last,
      config,
      configScope,
      gaps,
      ...(next && { pending: next }),
    });
    return {
      source: 'app',
      planId: plan.planId,
      scannedThrough: last,
      added: newRecords.length,
      gaps,
    };
  });
}

export async function readAppStudyProfile(store: AppStudyStore) {
  return store.withLock(async () => {
    const state = await stateFor(store);
    const unique = new Map(
      (await store.readJournal()).map((raw) => {
        const row = logRecord.parse(raw);
        return [row.fingerprint, row];
      }),
    );
    const config = state.configScope ? (state.config ?? []) : [];
    const attribute = appHistoryAttributor(config);
    const allowedScenes = new Set(config.map((scene) => scene.id));
    const devices = new Set(state.plan.deviceIds);
    const observed = new Map<
      string,
      {
        sceneId: string;
        knownDefinition: boolean;
        possibleDefinitionIds?: string[];
        count: number;
        first: number;
        last: number;
        statusCounts: Record<string, number>;
      }
    >();
    const userClarifications: z.output<typeof clarification>[] = [];
    for (const record of unique.values()) {
      if (record.kind === 'user-clarification') {
        userClarifications.push(record.entry);
        continue;
      }
      if (record.attributionVerified === undefined) continue;
      const { userSceneId: sceneId, homeId, time, status } = record.entry;
      if (
        homeId !== state.plan.homeId ||
        time < state.plan.since ||
        time > (state.scannedThrough ?? -1)
      )
        continue;
      const identity = record.attributionVerified === true ? attribute(record.entry) : undefined;
      const knownDefinition = identity?.confirmedId !== undefined;
      if (
        !knownDefinition &&
        !record.entry.msg?.some((action) => action.target && devices.has(action.target))
      )
        continue;
      // Never combine a confirmed execution with a conflicting or unmatched row.
      const key = JSON.stringify([sceneId, knownDefinition]);
      const rows = observed.get(key) ?? {
        sceneId,
        knownDefinition,
        count: 0,
        first: time,
        last: time,
        statusCounts: Object.create(null) as Record<string, number>,
      };
      const candidates = (record.candidateSceneIds ?? []).filter((id) => allowedScenes.has(id));
      if (candidates.length)
        rows.possibleDefinitionIds = [
          ...new Set([...(rows.possibleDefinitionIds ?? []), ...candidates]),
        ];
      rows.count++;
      rows.first = Math.min(rows.first, time);
      rows.last = Math.max(rows.last, time);
      rows.statusCounts[status] = (rows.statusCounts[status] ?? 0) + 1;
      observed.set(key, rows);
    }
    const { homeId, planId, since, until, timeZone, deviceIds } = state.plan;
    const coverage = !observed.size ? 'insufficient' : state.gaps.length ? 'gapped' : 'bounded';
    return {
      source: 'app' as const,
      homeId,
      planId,
      since,
      until,
      timeZone,
      coverage,
      scannedThrough: state.scannedThrough ?? null,
      selectedDeviceCount: deviceIds.length,
      gaps: state.gaps.map(({ deviceIds, ...gap }) => ({ ...gap, deviceCount: deviceIds.length })),
      configuredAutomations: config,
      configurationCoverage: state.configScope ?? null,
      observedExecutions: [...observed.values()],
      userClarifications,
    };
  });
}
