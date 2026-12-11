import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AppHistory,
  AppRenameAck,
  AppSceneAck,
  AppSceneDetails,
  AppSceneList,
  AppSceneStatusAck,
  AppTca,
} from '../../src/schemas/cloud-app.js';

const fixtures = new URL('../../../../fixtures/responses/cloud-app/', import.meta.url);
const contracts = {
  list: AppSceneList,
  details: AppSceneDetails,
  history: AppHistory,
  tca: AppTca,
  edit: AppSceneAck,
  status: AppSceneStatusAck,
  rename: AppRenameAck,
};
describe('Mi Home App synthetic response contracts', () => {
  it('registers every App response fixture', () => {
    expect(readdirSync(fixtures).sort()).toEqual(
      Object.keys(contracts)
        .map((name) => `${name}-synthetic.json`)
        .sort(),
    );
  });
  it.each(Object.entries(contracts))('parses %s through its response schema', (name, schema) => {
    const raw = JSON.parse(readFileSync(new URL(`${name}-synthetic.json`, fixtures), 'utf8'));
    expect(schema.safeParse(raw).success).toBe(true);
  });
  it('keeps an event execution when the cloud omits the top-level status', () => {
    const raw = JSON.parse(readFileSync(new URL('history-synthetic.json', fixtures), 'utf8'));
    const parsed = AppHistory.parse(raw);
    expect(parsed.history[1]).toMatchObject({
      status: 'unknown',
      from: 'event',
      msg: [{ error: 0 }],
    });
  });
  it('limits each device history response to the documented page size', () => {
    const { history } = JSON.parse(
      readFileSync(new URL('history-synthetic.json', fixtures), 'utf8'),
    );
    expect(AppHistory.safeParse({ history: Array(51).fill(history[0]) }).success).toBe(false);
  });
});
