import { expect, it } from 'vitest';
import example from '../../../../fixtures/responses/household/camera-session.json' with {
  type: 'json',
};
import { CameraAccepted, CameraSession } from '../../src/schemas/cloud-frame.js';
it('requires an explicit CS2 session, key and successful login', () => {
  expect(CameraSession.parse(example).vendor.vendor).toBe(4);
  expect(
    CameraSession.safeParse({ ...example, vendor: { ...example.vendor, vendor: 1 } }).success,
  ).toBe(false);
  expect(CameraSession.safeParse({ ...example, public_key: '0'.repeat(64) }).success).toBe(false);
  expect(CameraAccepted.parse(example.login).result).toBe('success');
  expect(CameraAccepted.safeParse({ result: 'failed' }).success).toBe(false);
});
