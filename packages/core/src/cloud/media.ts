import { createDecipheriv, createHash, randomBytes } from 'node:crypto';
import {
  CameraEvents,
  EventMeta,
  MusicDevices,
  MusicEnvelope,
  MusicLogin,
  MusicReply,
  MusicStatus,
  MusicTitles,
} from '../schemas/household.js';
import { ConfigError, GatewayError, NotConfirmedError } from '../transport/errors.js';
import { type AppAutomationClient, factualHash } from './app.js';
import {
  type CloudRuntimeOptions,
  accountCookie,
  readCloudCredentials,
  requireCloudCredentials,
  safeCloudFetch,
  safeCloudText,
} from './auth.js';
import { cloudNonce, decodeCloudResponse, encodeCloudRequest, parseCloudJson } from './crypto.js';
import { type SaveAudit, reject } from './household.js';
import { checkedWindow } from './series.js';

async function bytes(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw Error();
  let length = 0;
  const parts: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > 4 * 1024 * 1024) {
      await reader.cancel();
      throw Error();
    }
    parts.push(value);
  }
  return Buffer.concat(parts);
}
export function jpeg(data: Buffer) {
  if (
    data.length < 12 ||
    data.readUInt16BE(0) !== 0xffd8 ||
    data.readUInt16BE(data.length - 2) !== 0xffd9
  )
    return false;
  let sized = false;
  for (let offset = 2; offset + 4 < data.length; ) {
    const marker = data.readUInt16BE(offset);
    const size = data.readUInt16BE(offset + 2);
    if (marker < 0xff00 || size < 2 || offset + 2 + size >= data.length) return false;
    if ([0xffc0, 0xffc1, 0xffc2].includes(marker) && size >= 8) {
      const area = data.readUInt16BE(offset + 5) * data.readUInt16BE(offset + 7);
      sized = area > 0 && area <= 40000000;
    }
    if (marker === 0xffda) return sized && size >= 6 && offset + size + 4 < data.length;
    offset += 2 + size;
  }
  return false;
}
const labels = new Map(
  Object.entries({
    PeopleMotion: '人形活动',
    Person: '人形活动',
    Human: '人形活动',
    ObjectMotion: '画面变化',
    LouderSound: '较大声响',
    BabyCry: '哭声',
    Cry: '哭声',
    Siren: '警笛声',
    PetMotion: '宠物活动',
    CarMotion: '车辆活动',
    Face: '人脸',
    Unlock: '开锁',
    DoorBell: '门铃',
  }),
);
export function cameraLabels(type: string) {
  return [
    ...new Set(
      type
        .split(/[:|/;,]/)
        .map((v) => v.trim())
        .filter(Boolean)
        .map((v) => labels.get(v) ?? v),
    ),
  ];
}
function firstMarker(info?: string | null) {
  try {
    return info ? EventMeta.parse(JSON.parse(info)).alarmStart : undefined;
  } catch {
    return;
  }
}
export async function cameraEvents(
  api: AppAutomationClient,
  opts: CloudRuntimeOptions,
  homeId: string,
  did: string,
  since: number,
  until: number,
  pages: number,
  frame?: string,
) {
  checkedWindow(since, until);
  if (!Number.isInteger(pages) || pages < 1 || pages > 20) reject('Use 1–20 event pages');
  const d = await api.devices.resolveDevice({ homeId, did });
  if (d.home_id !== homeId || d.did !== did || !d.model?.includes('.camera.'))
    reject('Select one camera in this home');
  const c = requireCloudCredentials(await readCloudCredentials(opts));
  async function request(body: Record<string, unknown>, image = false) {
    const nonce = cloudNonce();
    const host = image
      ? 'app.processor.smartcamera.api.mijia.tech'
      : 'app.business.smartcamera.api.mijia.tech';
    const path = image ? '/common/app/v1/img' : '/common/app/get/eventlist';
    const query = encodeCloudRequest(path, body, c.ssecurity, nonce, 'GET');
    const response = await safeCloudFetch(
      `https://${host}${path}?${query}`,
      {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': c.ua,
          'Accept-Encoding': 'identity',
          'miot-encrypt-algorithm': 'ENCRYPT-RC4',
          Cookie: `userId=${c.userId}; cUserId=${c.cUserId}; yetAnotherServiceToken=${c.serviceToken}; serviceToken=${c.serviceToken}; channel=MI_APP_STORE; countryCode=CN; PassportDeviceId=${c.deviceId}; locale=zh_CN`,
          ...(image && { 'MIOT-REQUEST-MODEL': d.model ?? '' }),
        },
      },
      opts,
    );
    if (!response.ok) throw Error();
    return image
      ? bytes(response)
      : decodeCloudResponse(await safeCloudText(response), c.ssecurity, nonce);
  }
  try {
    const timeline = new Map<
      string,
      {
        group: string;
        firstObservedMs: number;
        lastObservedMs: number;
        eventEndMs: null;
        count: number;
        labels: string[];
        startMarkerMs?: number;
      }
    >();
    const events = [];
    const gaps = new Set<string>();
    const seen = new Set<string>();
    let end = until * 1000 + 999;
    for (let page = 0; page < pages; page++) {
      const raw = await request({
        did,
        model: d.model,
        doorBell: 'false',
        eventType: 'Default',
        needMerge: 'true',
        sortType: 'DESC',
        region: 'CN',
        language: 'zh_CN',
        beginTime: String(since * 1000),
        endTime: String(end),
        limit: '50',
      });
      const { data } = CameraEvents.parse(raw);
      for (const row of data.thirdPartPlayUnits) {
        if ((row.did && row.did !== did) || row.createTime < since * 1000 || row.createTime > end) {
          gaps.add('out-of-scope');
          continue;
        }
        const id = factualHash([
          homeId,
          did,
          row.createTime,
          row.eventType,
          row.imgStoreId,
          row.channel,
          row.fileId,
        ]);
        if (seen.has(id)) continue;
        seen.add(id);
        const group = row.fileId ? factualHash([homeId, did, row.channel, row.fileId]) : id;
        const type =
          !row.eventType || row.eventType === 'Undefined'
            ? row.eventTypeDetail?.map((t) => t.event).join(':') || row.eventType
            : row.eventType;
        const event = {
          id,
          group,
          timeMs: row.createTime,
          time: new Date(row.createTime).toISOString(),
          type,
          labels: cameraLabels(type),
          startMarker: firstMarker(row.extraInfo),
          alarm: row.isAlarm,
          hasImage: Boolean(row.imgStoreId),
        };
        events.push(event);
        const span = timeline.get(group) ?? {
          group,
          firstObservedMs: event.timeMs,
          lastObservedMs: event.timeMs,
          eventEndMs: null,
          count: 0,
          labels: [],
        };
        span.firstObservedMs = Math.min(span.firstObservedMs, event.timeMs);
        span.lastObservedMs = Math.max(span.lastObservedMs, event.timeMs);
        span.count++;
        span.labels = [...new Set([...span.labels, ...event.labels])];
        if (event.startMarker) span.startMarkerMs = event.timeMs;
        timeline.set(group, span);
        if (frame === id && row.imgStoreId) {
          const iv = randomBytes(16);
          const rawImage = await request(
            { did, stoId: row.imgStoreId, region: 'CN', segmentIv: iv.toString('base64') },
            true,
          );
          if (!Buffer.isBuffer(rawImage)) throw Error();
          const decipher = createDecipheriv('aes-128-cbc', Buffer.from(c.ssecurity, 'base64'), iv);
          const image = jpeg(rawImage)
            ? rawImage
            : Buffer.concat([decipher.update(rawImage), decipher.final()]);
          if (!jpeg(image)) throw Error();
          return { source: 'event-image', homeId, did, event, image };
        }
      }
      if (!data.isContinue) break;
      if (data.nextTime >= end || data.nextTime <= 0) {
        gaps.add('cursor-stalled');
        break;
      }
      end = data.nextTime;
      if (end < since * 1000) break;
      if (page === pages - 1) gaps.add('page-limit');
    }
    if (frame) reject('No matching image in this event window');
    return {
      source: 'camera-events',
      homeId,
      did,
      since,
      until,
      events,
      timeline: [...timeline.values()],
      gaps: [...gaps],
      nextEndMs: gaps.has('page-limit') ? end : undefined,
    };
  } catch (e) {
    if (e instanceof ConfigError) throw e;
    throw new GatewayError('Camera endpoint, permission or image unavailable', { domain: 'cloud' });
  }
}

// Optional already configured loopback frame source. Never give a media proxy cloud credentials or an arbitrary stream URL.
export async function localFrame(stream: string, opts: CloudRuntimeOptions) {
  if (!/^[A-Za-z0-9_-]{1,96}$/.test(stream)) reject('Use a local go2rtc stream name');
  try {
    const r = await safeCloudFetch(
      `http://127.0.0.1:1984/api/frame.jpeg?src=${stream}`,
      { redirect: 'manual' },
      opts,
    );
    if (!r.ok) throw Error();
    const image = await bytes(r);
    if (!jpeg(image)) throw Error();
    return { source: 'local-go2rtc', stream, receivedAt: Date.now(), image };
  } catch {
    throw new GatewayError(
      'Local single frame unavailable; check configured go2rtc and JPEG support',
      { domain: 'cloud' },
    );
  }
}

export function musicMessage(action: string, arg?: string) {
  const media = 'app_android';
  if (action === 'status' || action === 'queue')
    return { method: 'player_get_play_status', message: {} };
  if (['play', 'pause', 'stop', 'next', 'previous'].includes(action) && arg === undefined)
    return { method: 'player_play_operation', message: { action, media } };
  if (action === 'url' && arg && arg.length <= 2048 && URL.canParse(arg)) {
    const u = new URL(arg);
    if (u.protocol === 'https:' && !u.username && !u.password)
      return { method: 'player_play_url', message: { url: arg, type: 2, media } };
  }
  if (arg && /^\d+$/.test(arg) && Number.isSafeInteger(Number(arg))) {
    const n = Number(arg);
    if (action === 'volume' && n <= 100)
      return { method: 'player_set_volume', message: { volume: n } };
    if (action === 'seek') return { method: 'player_set_positon', message: { position: n, media } };
    if (action === 'index' && n < 500)
      return { method: 'player_play_index', message: { index: n } };
  }
  return reject('Invalid music action or value');
}
const mina = 'https://api2.mina.mi.com';
type Player = ReturnType<typeof MusicStatus.parse>;
type TrackInfo = {
  id: string;
  title?: string | null | undefined;
  artist?: string | null | undefined;
  album?: string | null | undefined;
};
export function resolveMusicQueue(player: Player, tracks: TrackInfo[]) {
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const describe = (entry: NonNullable<Player['track_list']>[number]) => {
    const id = typeof entry === 'string' ? entry : entry.audio_id;
    const details = typeof entry === 'string' ? undefined : entry;
    const meta = id && id !== 'unavailable' ? byId.get(id) : undefined;
    return {
      id,
      title: details?.title || meta?.title,
      artist: details?.artist || meta?.artist,
      album: details?.album || meta?.album,
    };
  };
  const queue = player.track_list?.map((entry, index) => ({ index, ...describe(entry) }));
  const current = player.play_song_detail;
  const nowPlaying = current
    ? {
        ...describe(current),
        positionMs: current.position,
        durationMs: current.duration,
        source: current.cp_origin,
      }
    : undefined;
  return { nowPlaying, queue };
}
export async function music(
  api: AppAutomationClient,
  opts: CloudRuntimeOptions,
  homeId: string,
  did: string,
  action: string,
  arg?: string,
  save?: SaveAudit,
) {
  const command = musicMessage(action, arg);
  const d = await api.devices.resolveDevice({ homeId, did });
  if (d.home_id !== homeId || d.did !== did) reject('Select one speaker in this home');
  const c = requireCloudCredentials(await readCloudCredentials(opts));
  const ua = { 'User-Agent': c.ua };
  const readOnly = action === 'status' || action === 'queue';
  let sent = false;
  let snapshot: string | null = null;
  try {
    if (!c.userId || !c.passToken) throw Error();
    const login = await safeCloudFetch(
      'https://account.xiaomi.com/pass/serviceLogin?_json=true&sid=micoapi&_locale=zh_CN',
      { redirect: 'manual', headers: { ...ua, Cookie: accountCookie(c) } },
      opts,
    );
    const auth = MusicLogin.parse(
      parseCloudJson((await safeCloudText(login)).replace(/^&&&START&&&/, ''), new Set(['nonce'])),
    );
    const dest = new URL(auth.location);
    if (dest.origin !== mina || dest.username || dest.password || dest.hash) throw Error();
    const sign = createHash('sha1')
      .update(`nonce=${auth.nonce}&${auth.ssecurity}`)
      .digest('base64');
    const sts = await safeCloudFetch(
      `${dest.href + (dest.search ? '&' : '?')}clientSign=${encodeURIComponent(sign)}`,
      { redirect: 'manual', headers: ua },
      opts,
    );
    const token = sts.headers
      .getSetCookie()
      .find((v) => v.startsWith('serviceToken='))
      ?.split(';')[0];
    if (!token || !sts.ok) throw Error();
    const headers = { ...ua, Cookie: `userId=${c.userId};${token};` };
    async function call(path: string, body?: Record<string, string>) {
      const r = await safeCloudFetch(
        mina + path,
        {
          redirect: 'manual',
          headers,
          ...(body && { method: 'POST', body: new URLSearchParams(body) }),
        },
        opts,
      );
      if (!r.ok) throw Error();
      return MusicEnvelope.parse(
        parseCloudJson(await safeCloudText(r), new Set(['miotDID', 'audioId', 'songId'])),
      ).data;
    }
    const matches = MusicDevices.parse(await call('/admin/v2/device_list?master=0')).filter(
      (m) => m.miotDID === did,
    );
    const deviceId = matches[0]?.deviceID;
    if (matches.length !== 1 || !deviceId) throw Error();
    async function send(cmd: ReturnType<typeof musicMessage>) {
      return MusicReply.parse(
        await call('/remote/ubus', {
          deviceId: deviceId as string,
          method: cmd.method,
          path: 'mediaplayer',
          message: JSON.stringify(cmd.message),
        }),
      );
    }
    async function status() {
      const { info } = await send(musicMessage('status'));
      return MusicStatus.parse(
        typeof info === 'string' ? parseCloudJson(info, new Set(['audio_id'])) : info,
      );
    }
    const before = await status();
    if (readOnly) {
      const ids = [
        ...new Set(
          [
            before.play_song_detail?.audio_id,
            ...(before.track_list ?? []).map((t) => (typeof t === 'string' ? t : t.audio_id)),
          ].filter((v): v is string => !!v && v !== 'unavailable'),
        ),
      ];
      const ai = matches[0]?.capabilities?.ai_protocol_3_0 === 1;
      const tracks: TrackInfo[] = [];
      const gaps = [];
      for (let start = 0; start < ids.length; start += 20) {
        const batch = ids.slice(start, start + 20);
        try {
          const data = await call(ai ? '/aivs3/audio/info' : '/music/song_info', {
            [ai ? 'audioIdList' : 'songIdList']: JSON.stringify(batch),
          });
          for (const song of MusicTitles.parse(data)) {
            const id = song.audioId ?? song.songId ?? song.audio_id ?? song.id;
            if (id && batch.includes(id))
              tracks.push({
                id,
                title: song.title ?? song.songName ?? song.audioName ?? song.name,
                artist: song.artist ?? song.artistName ?? song.singer,
                album: song.album ?? song.albumName,
              });
          }
        } catch {
          gaps.push('metadata-unavailable');
          break;
        }
      }
      return {
        tracks,
        ...resolveMusicQueue(before, tracks),
        gaps,
        homeId,
        did,
        player: before,
        queueScope: before.track_list ? 'reported-window' : 'unavailable',
      };
    }
    if (action === 'index' && (!before.track_list || Number(arg) >= before.track_list.length))
      reject('Queue index outside reported window');
    if (!save) reject('A snapshot guard is required');
    snapshot = await save({
      operation: 'speaker.music',
      target: { homeId, did },
      request: { action, ...(action !== 'url' && { value: arg }) },
      before: { volume: before.volume, status: before.status },
    });
    sent = true;
    try {
      await send(command);
    } catch {
      const observed = await status().catch(() => undefined);
      throw new NotConfirmedError(
        'Unknown player acknowledgement; read state before any further action',
        {
          domain: 'cloud',
          snapshot,
          observedVolume: observed?.volume,
          observedStatus: observed?.status,
        },
      );
    }
    const after = await status().catch(() => undefined);
    return {
      homeId,
      did,
      action,
      snapshot,
      status: 'acknowledged',
      ...(action === 'url' && {
        warning:
          'External audio can replace the queue. Playback cannot be confirmed from player status alone.',
      }),
      player: after,
      verification:
        action === 'volume' && after?.volume !== undefined
          ? after.volume === Number(arg)
            ? 'matched'
            : 'mismatch'
          : 'unverified',
    };
  } catch (e) {
    if (e instanceof NotConfirmedError) throw e;
    if (sent)
      throw new NotConfirmedError('Speaker response unknown; check playback before retrying', {
        domain: 'cloud',
        snapshot,
      });
    if (e instanceof ConfigError) throw e;
    throw new GatewayError('Speaker session or playback state unavailable', { domain: 'cloud' });
  }
}
