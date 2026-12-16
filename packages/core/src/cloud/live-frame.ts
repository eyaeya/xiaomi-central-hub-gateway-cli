import { spawn } from 'node:child_process';
import nacl from 'tweetnacl';
import { CameraSession } from '../schemas/cloud-frame.js';
import { ConfigError, GatewayError } from '../transport/errors.js';
import type { AppAutomationClient } from './app.js';
import { receiveFrame } from './frame-relay.js';
import { reject } from './household.js';
import { jpeg } from './media.js';

async function decode(codec: 'h264' | 'hevc', data: Buffer): Promise<Buffer> {
  return new Promise((resolve, fail) => {
    const child = spawn(
      'ffmpeg',
      [
        '-nostdin',
        '-loglevel',
        'error',
        '-protocol_whitelist',
        'pipe',
        '-max_alloc',
        '33554432',
        '-max_pixels',
        '16777216',
        '-threads',
        '1',
        '-f',
        codec,
        '-i',
        'pipe:0',
        '-frames:v',
        '1',
        '-an',
        '-f',
        'mjpeg',
        'pipe:1',
      ],
      {
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
        timeout: 7000,
        killSignal: 'SIGKILL',
        env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot },
      },
    );
    const parts: Buffer[] = [];
    let total = 0;
    child.once('error', () => fail(new ConfigError('Local FFmpeg required for a camera frame')));
    child.stdout.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > 4 * 1024 * 1024) child.kill('SIGKILL');
      else parts.push(chunk);
    });
    child.stdin.on('error', () => {});
    child.on('close', (code) => {
      const image = Buffer.concat(parts);
      if (code === 0 && jpeg(image)) resolve(image);
      else fail(new GatewayError('Cannot decode camera keyframe with FFmpeg', { domain: 'cloud' }));
    });
    child.stdin.end(data);
  });
}
export async function liveFrame(
  api: AppAutomationClient,
  homeId: string,
  did: string,
  timeout = 18000,
) {
  const d = await api.devices.resolveDevice({ homeId, did });
  if (
    !homeId ||
    d.did !== did ||
    d.home_id !== homeId ||
    !d.model?.includes('.camera.') ||
    !d.isOnline
  )
    reject('Select one online camera in this home');
  const kp = nacl.box.keyPair();
  const clientPublic = Buffer.from(kp.publicKey).toString('hex');
  try {
    const raw = await api.transport.request('/v2/device/miss_get_vendor', {
      did,
      app_pubkey: clientPublic,
      support_vendors: 'TUTK_CS2_MTP',
    });
    const parsed = CameraSession.safeParse(raw);
    if (!parsed.success) reject('This camera did not offer a supported CS2 session');
    const { vendor, public_key, sign } = parsed.data;
    const key = nacl.box.before(Buffer.from(public_key, 'hex'), kp.secretKey);
    try {
      const frame = await receiveFrame(
        {
          init: vendor.vendor_params.init_string,
          peerId: vendor.vendor_params.p2p_id,
          clientPublic,
          signature: sign,
          key,
        },
        Math.max(3000, Math.min(timeout, 30000)),
      ).catch((e) => {
        const stage = ['list', 'hello', 'port', 'join', 'login', 'image'].includes(e.message)
          ? e.message
          : 'session';
        throw new GatewayError(
          'Live camera frame unavailable; check connectivity and other viewers',
          { domain: 'cloud', stage },
        );
      });
      const receivedAt = Date.now();
      return {
        source: 'live-camera',
        homeId,
        did,
        receivedAt,
        codec: frame.codec,
        image: await decode(frame.codec, frame.data),
      };
    } finally {
      key.fill(0);
    }
  } finally {
    kp.secretKey.fill(0);
  }
}
