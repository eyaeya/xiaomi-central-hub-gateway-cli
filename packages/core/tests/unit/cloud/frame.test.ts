import { createSocket } from 'node:dgram';
import { EventEmitter } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import {
  FrameChannel,
  Picture,
  externalPeer,
  receiveFrame,
} from '../../../src/cloud/frame-relay.js';
import { resolveMusicQueue } from '../../../src/cloud/media.js';
vi.mock('node:dgram', () => ({ createSocket: vi.fn() }));
afterEach(() => {
  vi.useRealTimers();
});
it('does not route relay discovery to local, private, or multicast endpoints', () => {
  for (const ip of ['127.0.0.1', '169.254.1.1', '224.0.0.1', 'localhost', '::1', '0.0.0.0'])
    expect(externalPeer(ip)).toBe(false);
});
it('reassembles out of order and duplicate fragments without repeated full copies', () => {
  const channel = new FrameChannel(16);
  expect(channel.push(1, Buffer.from([0, 4, 1, 2]))).toEqual([]);
  expect(channel.push(0, Buffer.from([0, 0]))).toEqual([]);
  expect(channel.push(1, Buffer.from([0, 4, 1, 2]))).toEqual([]);
  expect(channel.push(2, Buffer.from([3, 4]))).toEqual([Buffer.from([1, 2, 3, 4])]);
  expect(() => channel.push(3, Buffer.from([0, 0, 0, 17]))).toThrow();
  expect(() => channel.push(900, Buffer.alloc(1))).toThrow();
});
it('requires an actual intra picture after parameter sets, including HEVC and mixed start codes', () => {
  const picture = new Picture();
  expect(picture.parse(4, Buffer.from([0, 0, 0, 1, 7, 9, 0, 0, 1, 8, 9]))).toBeUndefined();
  expect(picture.parse(4, Buffer.from([0, 0, 1, 9, 5, 0, 0, 1, 5, 4]))?.codec).toBe('h264');
  expect(picture.parse(5, Buffer.from([0, 0, 1, 38, 0]))).toBeUndefined();
  expect(
    picture.parse(
      5,
      Buffer.from([0, 0, 1, 64, 4, 0, 0, 1, 66, 4, 0, 0, 1, 68, 4, 0, 0, 0, 1, 38, 1]),
    )?.codec,
  ).toBe('hevc');
});
it('joins metadata by track ID without confusing response order or losing repeated queue entries', () => {
  const result = resolveMusicQueue(
    { status: 1, track_list: ['b', 'a', 'b'], play_song_detail: { audio_id: 'b', position: 19 } },
    [
      { id: 'a', title: 'alpha' },
      { id: 'b', title: 'beta' },
    ],
  );
  expect(result.nowPlaying).toMatchObject({ title: 'beta', positionMs: 19 });
  expect(result.queue?.map((t) => [t.index, t.title])).toEqual([
    [0, 'beta'],
    [1, 'alpha'],
    [2, 'beta'],
  ]);
  expect(resolveMusicQueue({ status: 1 }, []).queue).toBeUndefined();
});
it('stops on a lost video acknowledgement and closes transport even if the socket buffer cannot be resized', async () => {
  vi.useFakeTimers();
  const sent: Buffer[] = [];
  const socket = Object.assign(new EventEmitter(), {
    send: (p: Buffer) => sent.push(p),
    bind: (_port: number, fn: () => void) => fn(),
    setRecvBufferSize: () => {
      throw Error();
    },
    close: vi.fn(),
  });
  vi.mocked(createSocket).mockReturnValue(socket as never);
  const host = '203.0.113.1';
  let mask = 0x39;
  let init = '';
  const table = Buffer.from('4959433db5bf6da347534f6165', 'hex');
  for (const [i, b] of Buffer.from(host).entries()) {
    const x = b ^ mask ^ table.readUInt8(i);
    mask ^= b;
    init += String.fromCharCode(65 + (x >> 4), 65 + (x & 15));
  }
  const request = receiveFrame(
    {
      init,
      peerId: 'TEST-12-DEMO',
      clientPublic: 'test',
      signature: 'demo',
      key: Buffer.alloc(32),
    },
    3000,
  );
  const result = expect(request).rejects.toThrow('image');
  function inbound(code: number, body: Buffer, port: number) {
    const header = Buffer.from([0xf1, code, 0, 0]);
    header.writeUInt16BE(body.length, 2);
    socket.emit('message', Buffer.concat([header, body]), { address: host, port });
  }
  const peer = Buffer.alloc(20);
  peer.writeUInt16LE(3145, 2);
  peer.set([1, 113, 0, 203], 4);
  inbound(0x82, peer, 32100);
  await vi.advanceTimersByTimeAsync(910);
  inbound(0x71, Buffer.alloc(0), 3145);
  const session = Buffer.alloc(6);
  session.writeUInt16BE(3146, 4);
  inbound(0x73, session, 3145);
  inbound(0x84, Buffer.alloc(0), 3146);
  const ack = Buffer.concat([
    Buffer.from([0xd1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0]),
    Buffer.from('{"result":"success"}'),
  ]);
  ack.writeUInt32BE(ack.length - 8, 4);
  inbound(0xd0, ack, 3146);
  await vi.advanceTimersByTimeAsync(3000);
  await result;
  expect(sent.filter((b) => b[1] === 0xd0).map((b) => b.readUInt16BE(6))).toContain(2);
  expect(socket.close).toHaveBeenCalledTimes(1);
});
