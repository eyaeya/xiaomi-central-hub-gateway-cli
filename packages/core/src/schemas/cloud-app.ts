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
  type: z.union([z.number().int(), z.string().max(32)]).nullish(),
  local_dev: z.union([AppId, z.literal('')]).nullish(),
  create_time: AppId.nullish(),
  update_time: AppId.nullish(),
  scene_trigger: z.unknown().optional(),
  scene_condition: z.unknown().optional(),
  scene_action: z.unknown().optional(),
  scene_else_action: z.unknown().optional(),
  timewindow: z.unknown().optional(),
});
export type AppSceneDetail = z.output<typeof sceneDetails>;
const details = z.array(sceneDetails).max(2000);
export const AppSceneDetails = z.preprocess(
  unwrap,
  z.union([details, z.object({ scene_info_list: details }).transform((v) => v.scene_info_list)]),
);
const writeDetails = z.array(sceneDetails.loose()).max(2000);
export const AppSceneWriteDetails = z.preprocess(
  unwrap,
  z.union([
    writeDetails,
    z.object({ scene_info_list: writeDetails }).transform((v) => v.scene_info_list),
  ]),
);

const appDelay = z.number().int().nonnegative();
export const AppLoopMember = z.strictObject({ cycle_id: z.number().int().positive() });
export const AppLoopPayload = AppLoopMember.extend({
  cycle_num: z.number().int(),
  interval: z.number().int(),
  source_cycle_id: z.number().int().positive(),
  delay_time: z.number().int(),
});
export const APP_DEFINITION_ITEM_LIMIT = 256;
export const AppAutomationTogglePayload = z.strictObject({
  scene_id: AppId,
  enable: z.boolean(),
  delay_time: appDelay,
  extra: text.optional(),
});
const appCategoryArgument = {
  value_json: z.unknown(),
  value_type: z.number().int(),
};
export const APP_CATEGORY_COMMANDS = [
  'light-open',
  'light-close',
  'curtain-open',
  'curtain-close',
  'curtain-position',
] as const;
export const APP_CATEGORY_SUB_COMMANDS = ['light-color', 'light-brightness'] as const;
export const AppCategoryPayload = z.strictObject({
  command: z.literal('special_command'),
  device_name: text,
  delay_time: appDelay,
  value: z.strictObject({
    command_type: text.min(1),
    room_id: AppId.optional(),
    filter_dids: z.array(AppId).max(256).optional(),
    sub_command_list: z
      .array(
        z.strictObject({
          sub_command_type: text.min(1),
          ...appCategoryArgument,
        }),
      )
      .max(256)
      .optional(),
    value_json: appCategoryArgument.value_json.optional(),
    value_type: appCategoryArgument.value_type.optional(),
  }),
});

// Toggle targets can arrive already rounded by the service, beyond Zod's safe .int() range.
const logAction = z
  .object({
    target: z.union([text, z.number().nonnegative().refine(Number.isInteger)]).optional(),
    targetDesc: text.optional(),
    methodDesc: text.optional(),
    nodeId: text.optional(),
    error: z.number().int().optional(),
    dev_con_state: z.boolean().optional(),
    t: z.number().finite().optional(),
  })
  .transform(({ target, ...fields }) => ({
    ...(typeof target === 'string' && { target }),
    ...(typeof target === 'number' && { roundedTarget: target }),
    ...fields,
  }));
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
export const AppSceneDeleteAck = z.preprocess(unwrap, z.union([z.boolean(), z.null()]));
export const AppRenameAck = z.union([
  z.boolean(),
  z.null(),
  z.object({ code: z.number().int().optional() }),
]);

const JsonScalar = z.union([z.string().max(1024), z.number().finite(), z.boolean()]);
const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const repeat = {
  weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
  holidayFilter: z.enum(['cn_workday', 'cn_freeday']).optional(),
};
function compatibleRepeat(value: {
  weekdays?: number[] | undefined;
  holidayFilter?: string | undefined;
}) {
  return !(value.weekdays && value.holidayFilter);
}
const weather = z.discriminatedUnion('event', [
  z.strictObject({ event: z.enum(['sunrise', 'sunset']), ...repeat }).refine(compatibleRepeat),
  z
    .strictObject({
      event: z.enum(['temperature', 'humidity', 'aqi']),
      direction: z.enum(['rises-to', 'falls-to']),
      threshold: z.number().finite(),
    })
    .refine(
      ({ event, threshold }) =>
        event === 'temperature' ||
        (threshold >= 0 &&
          (event === 'humidity' ? threshold <= 100 : Number.isSafeInteger(threshold))),
      'Invalid weather threshold',
    ),
]);
export const AppWeatherLocation = z.object({
  address: z
    .string()
    .min(1)
    .max(1024)
    .refine((v) => v.trim().length > 0),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
});
export const AppWeatherHomeList = z.preprocess(
  unwrap,
  z.object({
    homelist: z
      .array(
        z.object({
          id: AppId,
          address: z.unknown().optional(),
          latitude: z.unknown().optional(),
          longitude: z.unknown().optional(),
        }),
      )
      .max(300),
  }),
);
const delaySeconds = z.number().int().min(0).max(86400).optional();
const durationSeconds = z.number().int().min(60).max(86340).multipleOf(60).optional();
const cardRef = z.object({ did: AppId, cardId: z.string().regex(/^[a-f0-9]{24}$/) }).strict();
const deviceAction = cardRef.extend({
  delaySeconds,
  value: JsonScalar.optional(),
  inputs: z.array(JsonScalar).max(16).optional(),
});
const percent = z.number().int().min(0).max(100);
const roomId = z
  .string()
  .regex(/^[1-9]\d{0,15}$/)
  .refine((id) => Number.isSafeInteger(Number(id)))
  .optional();
const lightSubCommand = z.discriminatedUnion('commandType', [
  z.strictObject({
    commandType: z.literal(APP_CATEGORY_SUB_COMMANDS[0]),
    value: z.number().int().positive().multipleOf(100),
  }),
  z.strictObject({ commandType: z.literal(APP_CATEGORY_SUB_COMMANDS[1]), value: percent }),
]);
const category = z.discriminatedUnion('commandType', [
  z.strictObject({
    commandType: z.literal('light-open'),
    roomId,
    subCommands: z
      .array(lightSubCommand)
      .max(2)
      .refine(
        (list) => new Set(list.map((item) => item.commandType)).size === list.length,
        'Category subcommands must be unique',
      )
      .optional(),
  }),
  z.strictObject({ commandType: z.enum(['light-close', 'curtain-open', 'curtain-close']), roomId }),
  z.strictObject({ commandType: z.literal('curtain-position'), roomId, value: percent }),
]);
export type AppCategoryInput = z.output<typeof category>;
const singleAction = z.union([
  deviceAction,
  z.strictObject({ sceneId: AppId, delaySeconds }),
  z.strictObject({ automationId: AppId, setEnabled: z.boolean(), delaySeconds }),
  z.strictObject({ category, delaySeconds }),
  z.strictObject({
    notify: z.strictObject({ text: z.string().trim().min(1).max(256) }),
    delaySeconds,
  }),
]);
const loopAction = z.strictObject({
  loop: z.strictObject({
    intervalMinutes: z.number().int().min(1).max(1439),
    count: z.union([z.literal(-1), z.number().int().min(1).max(20)]),
  }),
  actions: z.array(deviceAction).min(1).max(16),
});
export type AppLoopInput = z.output<typeof loopAction>;
const trigger = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('daily'), at: clock, ...repeat }).refine(compatibleRepeat),
  cardRef.extend({ type: z.literal('device'), value: JsonScalar.optional(), durationSeconds }),
  z.strictObject({
    type: z.literal('voice'),
    phrase: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .refine((value) => !/\p{Cc}/u.test(value), 'Voice phrase contains control characters'),
  }),
  z.strictObject({ type: z.literal('weather'), weather }),
]);
export type AppTriggerInput = z.output<typeof trigger>;
const actions = z
  .array(z.union([singleAction, loopAction]))
  .min(1)
  .max(64)
  .refine(
    (items) =>
      items.reduce((total, item) => total + 1 + ('loop' in item ? item.actions.length : 0), 0) <=
      APP_DEFINITION_ITEM_LIMIT,
    'Flattened App actions exceed the definition item limit',
  );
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
          durationSeconds,
        }),
      )
      .max(64)
      .optional(),
    conditionMode: z.enum(['all', 'any']).optional(),
    elseActions: z.array(singleAction).min(1).max(64).optional(),
    activeWindow: z
      .object({
        from: clock.optional(),
        to: clock.optional(),
        ...repeat,
        preset: z.enum(['daytime', 'night']).optional(),
      })
      .strict()
      .refine(compatibleRepeat)
      .refine(
        (value) =>
          !value.preset || !(value.from || value.to || value.weekdays || value.holidayFilter),
      )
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
const vendorProtocol = z.union([z.literal(1), z.literal('1')]);
const vendorCardId = z.union([
  z.number().int().positive(),
  z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().positive()),
]);
export const AppTcaVendorAction = z.object({
  type: z.union([z.literal(0), z.literal('0')]),
  protocol_type: vendorProtocol,
  sa_id: vendorCardId,
  name: text.min(1).max(256),
  payload: z.object({ command: text.min(1), value: z.unknown().optional() }),
});
export const AppTcaVendorInput = z.object({
  src: z.literal('device'),
  protocol_type: vendorProtocol,
  sc_id: vendorCardId,
  key: text.min(1),
  value_type: z.union([
    z.number().int(),
    z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int()),
  ]),
  value: z.unknown().optional(),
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
