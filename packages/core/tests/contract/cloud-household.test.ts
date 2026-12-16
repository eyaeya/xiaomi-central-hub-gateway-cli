import { expect, it } from 'vitest';
import example from '../../../../fixtures/responses/household/synthetic.json' with { type: 'json' };
import { AppSceneWriteDetails } from '../../src/schemas/cloud-app.js';
import {
  CameraEvents,
  DeviceSeries,
  EventSpec,
  MusicDevices,
  MusicEnvelope,
  MusicReply,
  MusicStatus,
  MusicTitles,
  RoomBindingAck,
} from '../../src/schemas/household.js';
it('parses the complete synthetic household protocol examples', () => {
  expect(RoomBindingAck.safeParse(example.move).success).toBe(true);
  expect(DeviceSeries.parse(example.data)).toHaveLength(2);
  expect(CameraEvents.parse(example.camera).data.thirdPartPlayUnits).toHaveLength(2);
  expect(MusicDevices.parse(MusicEnvelope.parse(example.players).data)).toHaveLength(1);
  const wire = MusicReply.parse(MusicEnvelope.parse(example.player).data);
  expect(MusicStatus.parse(JSON.parse(String(wire.info))).volume).toBe(20);
  expect(MusicReply.parse(MusicEnvelope.parse(example.musicAck).data).code).toBe(0);
  expect(MusicTitles.parse(MusicEnvelope.parse(example.tracks).data)).toHaveLength(1);
  expect(EventSpec.parse(example.eventSpec).services).toHaveLength(1);
  expect(AppSceneWriteDetails.parse(example.scene)).toHaveLength(1);
});
