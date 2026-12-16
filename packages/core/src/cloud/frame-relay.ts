// SPDX-License-Identifier: GPL-3.0-or-later
// See THIRD_PARTY_NOTICES: CS2/MISS wire interoperability with go2rtc and MiHomeHub.
import { createCipheriv, randomBytes } from 'node:crypto';
import { createSocket } from 'node:dgram';
import { isIPv4 } from 'node:net';
import { CameraAccepted } from '../schemas/cloud-frame.js';
type Peer = { address: string; port: number };
const table = Buffer.from(
  '4959433db5bf6da347534f6165e371e9677f02030badb3892b2f35c16b8b959711e5a70deff1050783fb9d3bc5c713171d1f2529d3df',
  'hex',
);
export function externalPeer(ip: string) {
  const [a, b] = ip.split('.').map(Number);
  if (
    !isIPv4(ip) ||
    a === undefined ||
    b === undefined ||
    a < 1 ||
    a >= 224 ||
    [10, 127].includes(a)
  )
    return false;
  return !(
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || b === 0)) ||
    (a === 198 && (b === 18 || b === 19))
  );
}
export function endpoints(encoded: string): Peer[] {
  const text = encoded.split(':')[0]?.trim() ?? '';
  if (!/^[A-P]{2,2048}$/.test(text) || text.length % 2) throw Error();
  let decoded = '';
  let mask = 0x39;
  for (let i = 0; i < text.length; i += 2) {
    const n = ((text.charCodeAt(i) - 65) << 4) | (text.charCodeAt(i + 1) - 65);
    const code = n ^ table.readUInt8((i / 2) % table.length) ^ mask;
    mask ^= code;
    decoded += String.fromCharCode(code);
  }
  const addresses = [
    ...new Set(
      decoded
        .split(',')
        .map((s) => s.trim())
        .filter(externalPeer),
    ),
  ];
  if (!addresses.length || addresses.length > 12) throw Error();
  return addresses.map((address) => ({ address, port: 32100 }));
}
function deviceBlock(id: string) {
  const [a, n, b] = id.split('-');
  if (!a || !b || !n) throw Error();
  const block = Buffer.alloc(20);
  block.write(a, 0, 8);
  block.writeUInt32BE(Number(n), 8);
  block.write(b, 12, 8);
  return block;
}
function addressBlock(peer: Peer) {
  const out = Buffer.alloc(16);
  out[1] = 2;
  out.writeUInt16LE(peer.port, 2);
  out.set(peer.address.split('.').map(Number).reverse(), 4);
  return out;
}
function packet(op: number, ...fields: Buffer[]) {
  const out = Buffer.concat([Buffer.from([0xf1, op, 0, 0]), ...fields]);
  out.writeUInt16BE(out.length - 4, 2);
  return out;
}
function command(seq: number, id: number, data: Buffer) {
  const header = Buffer.alloc(12);
  header[0] = 0xd1;
  header.writeUInt16BE(seq, 2);
  header.writeUInt32BE(data.length + 4, 4);
  header.writeUInt32BE(id, 8);
  return packet(0xd0, header, data);
}
function crypt(key: Uint8Array, nonce: Buffer, input: Buffer) {
  const cipher = createCipheriv('chacha20', key, Buffer.concat([Buffer.alloc(8), nonce]));
  return cipher.update(input);
}
function mediaCommand(seq: number, key: Uint8Array, start: boolean) {
  const nonce = randomBytes(8);
  const code = Buffer.alloc(4);
  code.writeUInt32BE(start ? 0x102 : 0x103);
  const payload = start
    ? Buffer.concat([code, Buffer.from('{"videoquality":1,"enableaudio":0}')])
    : code;
  return command(seq, 0x1001, Buffer.concat([nonce, crypt(key, nonce, payload)]));
}

// UDP fragments are sequenced independently per channel; one frame can span many datagrams.
export class FrameChannel {
  private next = 0;
  private pending = new Map<number, Buffer>();
  private bytes = Buffer.alloc(4);
  private used = 0;
  private header = true;
  constructor(private limit: number) {}
  push(seq: number, chunk: Buffer) {
    const messages: Buffer[] = [];
    if (seq < this.next) return messages;
    if (seq - this.next > 256 || chunk.length > 4096) throw Error();
    this.pending.set(seq, chunk);
    while (this.pending.has(this.next)) {
      const part = this.pending.get(this.next);
      if (!part) throw Error();
      this.pending.delete(this.next++);
      let offset = 0;
      while (offset < part.length) {
        const copied = part.copy(this.bytes, this.used, offset);
        this.used += copied;
        offset += copied;
        if (this.used !== this.bytes.length) continue;
        this.used = 0;
        if (this.header) {
          const length = this.bytes.readUInt32BE();
          if (length < 4 || length > this.limit) throw Error();
          this.bytes = Buffer.alloc(length);
        } else {
          messages.push(this.bytes);
          this.bytes = Buffer.alloc(4);
        }
        this.header = !this.header;
      }
    }
    return messages;
  }
}
type Payload = { codec: 'h264' | 'hevc'; data: Buffer };
// A codec configuration can be split from the first intra frame. Retain only
// parameter sets; never feed dependent video pictures or audio to FFmpeg.
export class Picture {
  private parameters = new Map<number, Buffer>();
  private codec = 0;
  read(key: Uint8Array, msg: Buffer): Payload | undefined {
    if (msg.length < 45) return;
    const codec = msg.readUInt32LE(4);
    if (codec !== 4 && codec !== 5) return;
    return this.parse(codec, crypt(key, msg.subarray(32, 40), msg.subarray(40)));
  }
  parse(codec: 4 | 5, data: Buffer): Payload | undefined {
    if (this.codec !== codec) {
      this.parameters.clear();
      this.codec = codec;
    }
    const config = codec === 4 ? [7, 8] : [32, 33, 34];
    const units: Buffer[] = [];
    const marker = Buffer.from([0, 0, 1]);
    let cursor = data.indexOf(marker);
    let count = 0;
    while (cursor >= 0 && cursor + 3 < data.length) {
      if (++count > 512) throw Error();
      const next = data.indexOf(marker, cursor + 3);
      const unit = data.subarray(cursor, next < 0 ? data.length : next);
      const tag = unit.readUInt8(3);
      const type = codec === 4 ? tag & 31 : (tag >> 1) & 63;
      if (config.includes(type)) {
        if (unit.length > 65536) throw Error();
        this.parameters.set(type, Buffer.from(unit));
      } else if (codec === 4 ? type === 5 : type >= 16 && type <= 21) units.push(unit);
      cursor = next;
    }
    if (!units.length || !config.every((t) => this.parameters.has(t))) return;
    return {
      codec: codec === 4 ? 'h264' : 'hevc',
      data: Buffer.concat([
        ...config.map((k) => this.parameters.get(k) ?? Buffer.alloc(0)),
        ...units,
      ]),
    };
  }
}
export type FrameSession = {
  init: string;
  peerId: string;
  clientPublic: string;
  signature: string;
  key: Uint8Array;
};
export async function receiveFrame(session: FrameSession, timeout: number) {
  const servers = endpoints(session.init);
  const block = deviceBlock(session.peerId);
  const picture = new Picture();
  const udp = createSocket('udp4');
  const control = new FrameChannel(64 * 1024);
  const video = new FrameChannel(4 * 1024 * 1024);
  const candidates = new Map<string, { peer: Peer; token: Buffer }>();
  let relay: Peer | undefined;
  let selected: Peer | undefined;
  let token: Buffer | undefined;
  let attempts = 0;
  let bytes = 0;
  let packets = 0;
  let streaming = false;
  let phase: 'list' | 'hello' | 'port' | 'join' | 'login' | 'image' = 'list';
  const login = command(
    0,
    0x100,
    Buffer.from(
      JSON.stringify({
        public_key: session.clientPublic,
        sign: session.signature,
        uuid: '',
        support_encrypt: 0,
      }),
    ),
  );
  const start = mediaCommand(1, session.key, true);
  const send = (peer: Peer, data: Buffer, count = 1) => {
    for (let i = 0; i < count; i++) udp.send(data, peer.port, peer.address);
  };
  const register = (value: Buffer) => packet(0x83, value, block, Buffer.alloc(4));
  return new Promise<Payload>((resolve, reject) => {
    let done = false;
    function finish(frame?: Payload) {
      if (done) return;
      done = true;
      clearTimeout(deadline);
      clearInterval(retry);
      try {
        if (relay) {
          if (phase === 'image') send(relay, mediaCommand(2, session.key, false));
          send(relay, packet(0xf0), 3);
        }
      } catch {
        /* best effort teardown */
      }
      try {
        udp.close();
      } catch {
        /* bind may have failed */
      }
      if (frame) resolve(frame);
      else reject(new Error(phase));
    }
    function transmit() {
      if (done) return;
      attempts++;
      try {
        if (phase === 'list') {
          if (!candidates.size) {
            for (const peer of servers) send(peer, packet(0x67, block), attempts === 1 ? 3 : 1);
            return;
          }
          phase = 'hello';
        }
        if (phase === 'hello') {
          for (const c of candidates.values()) {
            send(c.peer, register(c.token), 3);
            send(c.peer, packet(0x70));
          }
        } else if (phase === 'port' && selected) send(selected, packet(0x72), 3);
        else if (phase === 'join' && relay && token) {
          const join = packet(0x80, block, addressBlock(relay), token);
          for (const peer of servers) send(peer, join);
          send(relay, register(token), 10);
        } else if (phase === 'login' && relay) send(relay, login);
        else if (phase === 'image' && relay && !streaming) send(relay, start);
      } catch {
        finish();
      }
    }
    const deadline = setTimeout(() => finish(), timeout);
    const retry = setInterval(transmit, 900);
    udp.on('error', () => finish());
    udp.on('message', (p, src) => {
      if (done) return;
      try {
        bytes += p.length;
        packets++;
        if (packets > 12000 || bytes > 10 * 1024 * 1024) throw Error();
        if (p.length < 4 || p.length > 4096 || p[0] !== 0xf1) return;
        const op = p[1];
        if (
          (phase === 'list' || phase === 'hello') &&
          op === 0x82 &&
          p.length >= 24 &&
          servers.some((s) => s.address === src.address)
        ) {
          const address = Array.from(p.subarray(8, 12)).reverse().join('.');
          const port = p.readUInt16LE(6);
          if (port >= 1024 && externalPeer(address) && candidates.size < 24) {
            const token = p.subarray(20, 24);
            candidates.set(`${address}:${port}:${token.toString('hex')}`, {
              peer: { address, port },
              token,
            });
          }
          return;
        }
        if (phase === 'hello' && op === 0x71) {
          const candidate = [...candidates.values()].find(
            (c) => c.peer.address === src.address && c.peer.port === src.port,
          );
          if (!candidate) return;
          selected = candidate.peer;
          phase = 'port';
          transmit();
          return;
        }
        if (
          phase === 'port' &&
          op === 0x73 &&
          selected?.address === src.address &&
          p.length >= 10
        ) {
          const port = p.readUInt16BE(8);
          if (port < 1024) return;
          token = p.subarray(4, 8);
          relay = { address: src.address, port };
          phase = 'join';
          transmit();
          return;
        }
        if (!relay || src.address !== relay.address) return;
        if (phase === 'join' && op === 0x84) {
          phase = 'login';
          transmit();
          return;
        }
        if (src.port !== relay.port) return;
        if (op === 0xe0) {
          send(relay, packet(0xe1));
          return;
        }
        if (op === 0xf0) {
          finish();
          return;
        }
        if (op === 0xd1 && p.length >= 10 && p[5] === 0 && p.readUInt16BE(8) === 1) {
          streaming = true;
          return;
        }
        if (op !== 0xd0 || p.length < 9 || p[4] !== 0xd1 || p.readUInt16BE(2) !== p.length - 4)
          return;
        const channel = p[5];
        if (channel !== 0 && channel !== 2) return;
        const seq = p.readUInt16BE(6);
        send(relay, packet(0xd1, Buffer.from([0xd1, channel, 0, 1]), p.subarray(6, 8)));
        for (const msg of (channel === 0 ? control : video).push(seq, p.subarray(8))) {
          if (channel === 0 && phase === 'login') {
            CameraAccepted.parse(JSON.parse(msg.subarray(4).toString().replace(/\0+$/, '')));
            phase = 'image';
            transmit();
          } else if (channel === 2 && phase === 'image') {
            streaming = true;
            const frame = picture.read(session.key, msg);
            if (frame) {
              finish(frame);
              return;
            }
          }
        }
      } catch {
        finish();
      }
    });
    udp.bind(0, () => {
      if (!done) {
        try {
          udp.setRecvBufferSize(1024 * 1024);
        } catch {
          /* retain system default */
        }
        transmit();
      }
    });
  });
}
