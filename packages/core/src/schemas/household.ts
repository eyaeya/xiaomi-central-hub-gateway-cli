import { z } from 'zod';
import { AppSceneInput } from './cloud-app.js';
export const RoomBindingAck = z.union([z.literal('')]);
export const DeviceSeries = z
  .array(
    z.object({
      did: z.string(),
      type: z.enum(['event', 'prop']),
      key: z.string(),
      time: z.number().int().nonnegative(),
      value: z.string().max(8192),
    }),
  )
  .max(1000);
export const HistoryValues = z
  .array(
    z.union([
      z.number(),
      z.string().max(256),
      z.boolean(),
      z.object({
        piid: z.number().int(),
        value: z.union([z.number(), z.string().max(256), z.boolean()]),
      }),
    ]),
  )
  .max(64);
export const SeriesInput = z
  .strictObject({
    did: z.string().min(1),
    key: z.string().regex(/^[a-zA-Z0-9_.:-]{1,80}$/),
    type: z.enum(['event', 'prop', 'stat_day_v3', 'stat_hour_v3']),
    unit: z.enum(['W', 'kWh', 'Wh', 'm3', 'ppm', '%', '°C', 'µg/m³']).optional(),
    measure: z.enum(['sample', 'interval', 'counter']).default('sample'),
    scale: z.number().positive().default(1),
  })
  .refine(
    (s) =>
      s.measure === 'sample' || (s.type !== 'event' && ['kWh', 'Wh', 'm3'].includes(s.unit ?? '')),
  );
export const SeriesList = z.array(SeriesInput).min(1).max(40);
export const CameraEvents = z.object({
  code: z.literal(0),
  data: z.object({
    nextTime: z.number().int(),
    isContinue: z.boolean(),
    thirdPartPlayUnits: z
      .array(
        z.object({
          did: z.string().nullish(),
          createTime: z.number().int().positive(),
          fileId: z.string().max(512).nullish(),
          imgStoreId: z.string().max(8192).nullish(),
          eventType: z.string().max(200),
          channel: z.union([z.string(), z.number()]).nullish(),
          isAlarm: z.boolean().optional(),
          extraInfo: z.string().max(8192).nullish(),
          eventTypeDetail: z
            .array(z.object({ event: z.string().max(100) }))
            .max(32)
            .nullish(),
        }),
      )
      .max(2000),
  }),
});
export const MusicLogin = z.object({
  code: z.literal(0),
  location: z.string(),
  ssecurity: z.string(),
  nonce: z
    .union([z.number().int(), z.string()])
    .transform(String)
    .pipe(z.string().regex(/^-?\d+$/)),
});
export const MusicEnvelope = z.object({ code: z.literal(0), data: z.unknown() });
export const MusicDevices = z
  .array(
    z.object({
      miotDID: z.string().nullish(),
      deviceID: z.string().nullish(),
      capabilities: z.object({ ai_protocol_3_0: z.number().optional() }).nullish(),
    }),
  )
  .max(1000);
export const MusicReply = z.object({ code: z.literal(0), info: z.unknown().optional() });
const title = z
  .string()
  .max(512)
  .transform((v) => (/https?:|token=|[\r\n]/i.test(v) ? '[redacted]' : v))
  .nullish();
export const EventMeta = z.object({ alarmStart: z.boolean().optional() });
const audioId = z
  .union([z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/), z.number().int().nonnegative()])
  .transform(String)
  .catch('unavailable');
const track = z.object({
  audio_id: audioId.optional(),
  title,
  artist: title,
  album: title,
  duration: z.number().nullish(),
  position: z.number().nullish(),
  cp_origin: title,
});
export const MusicStatus = z.object({
  status: z.number(),
  volume: z.number().optional(),
  loop_type: z.number().optional(),
  play_song_detail: track.nullish(),
  track_list: z
    .array(z.union([track, audioId]))
    .max(500)
    .nullish(),
});

const index = z.number().int().min(0).max(255);
const room = z.string().regex(/^[1-9]\d{0,18}$/);
const settings = z.strictObject({
  wholeHome: z.boolean().optional(),
  roomIds: z.array(room).max(100).optional(),
  aliases: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(64)
        .regex(/^[^\p{Cc}]+$/u),
    )
    .max(20)
    .optional(),
  enablePush: z.boolean().optional(),
  icon: z
    .enum([
      'home',
      'door',
      'lighton',
      'lightoff',
      'sun',
      'moon',
      'night',
      'video',
      'rice',
      'music',
      'book',
      'curtain',
      'clouds',
      'time',
      'device',
      'batch',
      'automation',
      'default',
    ])
    .optional(),
});
export const AppPatch = z
  .strictObject({
    name: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .regex(/^[^\p{Cc}]+$/u)
      .optional(),
    settings: settings.optional(),
    timer: z
      .strictObject({ index, at: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/) })
      .optional(),
    trigger: AppSceneInput.shape.trigger,
    timeZone: AppSceneInput.shape.timeZone,
    conditions: AppSceneInput.shape.conditions,
    conditionMode: AppSceneInput.shape.conditionMode,
    activeWindow: AppSceneInput.shape.activeWindow.nullable(),
    elseActions: AppSceneInput.shape.elseActions.nullable(),
    actions: AppSceneInput.shape.actions.optional(),
    actionEdits: z
      .array(
        z.discriminatedUnion('op', [
          z.strictObject({ op: z.literal('remove'), index }),
          z.strictObject({ op: z.literal('move'), index, to: index }),
          z.strictObject({
            op: z.literal('delay'),
            index,
            seconds: z.number().int().min(0).max(86399),
          }),
          z.strictObject({
            op: z.enum(['insert', 'replace']),
            index,
            action: z.unknown().refine((v) => v != null),
          }),
        ]),
      )
      .min(1)
      .max(64)
      .optional(),
  })
  .refine(
    (p) =>
      Object.keys(p).length > 0 &&
      !(p.actions && p.actionEdits) &&
      !(p.timer && p.trigger) &&
      (!p.timeZone || p.trigger || p.activeWindow) &&
      (!p.conditionMode || p.conditions),
  );

const songs = z
  .array(
    z.object({
      audioId: audioId.optional(),
      songId: audioId.optional(),
      audio_id: audioId.optional(),
      id: audioId.optional(),
      title,
      name: title,
      songName: title,
      audioName: title,
      artist: title,
      artistName: title,
      singer: title,
      album: title,
      albumName: title,
    }),
  )
  .max(100);
export const MusicTitles = z.union([songs, z.object({ list: songs }).transform((x) => x.list)]);
export const EventSpec = z.object({
  services: z
    .array(
      z.object({
        iid: z.number().int().positive(),
        events: z
          .array(
            z.object({
              iid: z.number().int().positive(),
              type: z.string().max(512),
              description: z.string().max(512).optional(),
            }),
          )
          .max(256)
          .optional(),
      }),
    )
    .max(256),
});
