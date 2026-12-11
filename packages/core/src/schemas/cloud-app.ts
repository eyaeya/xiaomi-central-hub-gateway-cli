// SPDX-License-Identifier: GPL-3.0-or-later
import { z } from 'zod';

export const AppId = z
  .union([z.string().min(1).max(128), z.number().int().nonnegative()])
  .transform(String);
const text = z.string().max(1024);
const enabled = z
  .union([z.boolean(), z.literal(0), z.literal(1), z.literal('0'), z.literal('1')])
  .transform((v) => v === true || v === 1 || v === '1');
const sceneIdentity = z.object({
  scene_id: AppId,
  home_id: AppId.nullish(),
  name: text,
  enable: enabled.nullish(),
});
const unwrap = (input: unknown) =>
  input && typeof input === 'object' && 'data' in input ? input.data : input;
export const AppSceneList = z.preprocess(
  unwrap,
  z
    .object({
      manual_scene_info_list: z.array(sceneIdentity).max(2000).nullish(),
      auto_scene_info_list: z.array(sceneIdentity).max(2000).nullish(),
      voice_scene_info_list: z.array(sceneIdentity).max(2000).nullish(),
    })
    .refine((list) => Object.values(list).some(Array.isArray), 'No recognized scene categories'),
);

const sceneDetails = sceneIdentity.extend({
  scene_trigger: z.unknown().optional(),
  scene_condition: z.unknown().optional(),
  scene_action: z.unknown().optional(),
  scene_else_action: z.unknown().optional(),
  timewindow: z.unknown().optional(),
});
const details = z.array(sceneDetails).max(2000);
export const AppSceneDetails = z.preprocess(
  unwrap,
  z.union([details, z.object({ scene_info_list: details }).transform((v) => v.scene_info_list)]),
);

const logAction = z.object({
  target: text.optional(),
  targetDesc: text.optional(),
  methodDesc: text.optional(),
  nodeId: text.optional(),
  error: z.number().int().optional(),
  dev_con_state: z.boolean().optional(),
  t: z.number().finite().optional(),
});
export const AppHistoryEntry = z.object({
  homeId: AppId,
  userSceneId: AppId,
  time: z.number().int().nonnegative(),
  status: text.optional().default('unknown'),
  from: text.optional(),
  actionType: text.optional(),
  sceneType: z.number().int().optional(),
  name: text.optional(),
  msg: z.array(logAction).max(256).nullish(),
});
export const AppHistory = z.preprocess(
  unwrap,
  z.object({ history: z.array(AppHistoryEntry).max(50) }),
);
export const AppSceneAck = z.preprocess(
  unwrap,
  z.object({ scene_id: AppId.refine((id) => /^[1-9]\d*$/.test(id)) }),
);
export const AppSceneStatusAck = z.preprocess(unwrap, z.literal(true));
export const AppRenameAck = z.union([
  z.boolean(),
  z.null(),
  z.object({ code: z.number().int().optional() }),
]);

const JsonScalar = z.union([z.string().max(1024), z.number().finite(), z.boolean()]);
const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const delaySeconds = z.number().int().min(0).max(86400).optional();
const cardRef = z.object({ did: AppId, cardId: z.string().regex(/^[a-f0-9]{24}$/) }).strict();
const deviceAction = cardRef.extend({
  delaySeconds,
  value: JsonScalar.optional(),
  inputs: z.array(JsonScalar).max(16).optional(),
});
const action = z.union([deviceAction, z.object({ sceneId: AppId, delaySeconds }).strict()]);
const trigger = z.discriminatedUnion('type', [
  z.object({ type: z.literal('daily'), at: clock }).strict(),
  cardRef.extend({ type: z.literal('device'), value: JsonScalar.optional() }),
]);
const actions = z.array(action).min(1).max(64);
export const AppSceneInput = z
  .object({
    name: z.string().trim().min(1).max(100),
    timeZone: z.string().min(1).max(80).optional(),
    actions,
    trigger: z.union([trigger, z.array(trigger).min(1).max(64)]).optional(),
    conditions: z
      .array(
        cardRef.extend({
          value: z
            .union([JsonScalar, z.tuple([z.number().finite(), z.number().finite()])])
            .optional(),
          durationSeconds: z.number().int().min(0).max(86400).optional(),
        }),
      )
      .max(64)
      .optional(),
    conditionMode: z.enum(['all', 'any']).optional(),
    elseActions: actions.optional(),
    activeWindow: z
      .object({
        from: clock.optional(),
        to: clock.optional(),
        weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type AppSceneInput = z.output<typeof AppSceneInput>;

const tcaGroup = z.object({
  model: text,
  dids: z
    .array(z.union([AppId, z.object({ did: AppId })]))
    .max(1000)
    .nullish(),
  value: z
    .object({
      action_list: z.array(z.unknown()).max(500).nullish(),
      launch: z.array(z.unknown()).max(500).nullish(),
    })
    .nullish(),
});
export const AppTca = z.preprocess(
  unwrap,
  z.object({
    TCA_list: z.object({ model_TCA_list: z.array(tcaGroup).max(100) }),
    has_more: z.boolean().optional(),
    max_home_id: AppId.optional(),
    max_did: z.union([AppId, z.literal('')]).nullish(),
  }),
);
