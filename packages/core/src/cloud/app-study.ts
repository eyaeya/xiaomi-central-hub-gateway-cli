// SPDX-License-Identifier: GPL-3.0-or-later
import { z } from 'zod';
import { AppHistoryEntry, AppId } from '../schemas/cloud-app.js';
import { ConfigError } from '../transport/errors.js';
import type { HabitLearningStudyStore } from '../usecases/habit-learning-store.js';
import {
  type AppAutomationClient,
  asObject,
  factualHash,
  isPossibleAppHistoryMatch,
} from './app.js';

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
const checkpoint = z.object({
  schemaVersion: z.literal(1),
  plan: planSchema,
  scannedThrough: epoch.optional(),
  config: z.array(configEntry).max(6000).optional(),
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
  z.object({ kind: z.literal('execution'), fingerprint: z.string(), entry: AppHistoryEntry }),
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
    const first = state.gaps.length ? plan.since : (state.scannedThrough ?? plan.since);
    const [result, scenes] = await Promise.all([
      api.history({ homeId: plan.homeId, deviceIds: plan.deviceIds, since: first, until: through }),
      api.views(plan.homeId),
    ]);
    const config = scenes.map((scene) => {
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
      return {
        id: scene.id,
        name: scene.name,
        kind: scene.kind,
        enabled: scene.enabled,
        schedules,
        definitionPartial: scene.issues.length > 0,
      };
    });
    if (!z.array(configEntry).max(6000).safeParse(config).success)
      throw new ConfigError('Unsupported App study configuration');
    const existing = await store.readJournal();
    const fingerprints = new Set(existing.map((raw) => logRecord.parse(raw).fingerprint));
    const incoming = [
      ...result.records.map(({ fingerprint, ...entry }) => ({
        kind: 'execution' as const,
        fingerprint,
        entry,
      })),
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
    await transaction.appendJournal(newRecords);
    await transaction.writeState({
      schemaVersion: 1,
      plan,
      scannedThrough: through,
      config,
      gaps: result.gaps,
    });
    return {
      source: 'app',
      planId: plan.planId,
      scannedThrough: through,
      added: newRecords.length,
      gaps: result.gaps,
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
    const sceneConfig = new Map(state.config?.map((scene) => [scene.id, scene]));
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
      const { userSceneId: sceneId, homeId, time, status } = record.entry;
      if (
        homeId !== state.plan.homeId ||
        time < state.plan.since ||
        time > (state.scannedThrough ?? -1)
      )
        continue;
      const rows = observed.get(sceneId) ?? {
        sceneId,
        knownDefinition: sceneConfig.has(sceneId),
        count: 0,
        first: time,
        last: time,
        statusCounts: Object.create(null) as Record<string, number>,
      };
      if (!rows.knownDefinition && rows.possibleDefinitionIds === undefined) {
        const candidates = (state.config ?? []).filter((config) =>
          isPossibleAppHistoryMatch(record.entry, config),
        );
        if (candidates.length) rows.possibleDefinitionIds = candidates.map((config) => config.id);
      }
      rows.count++;
      rows.first = Math.min(rows.first, time);
      rows.last = Math.max(rows.last, time);
      rows.statusCounts[status] = (rows.statusCounts[status] ?? 0) + 1;
      observed.set(sceneId, rows);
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
      configuredAutomations: state.config ?? [],
      observedExecutions: [...observed.values()],
      userClarifications,
    };
  });
}
