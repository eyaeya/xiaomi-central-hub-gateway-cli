import { afterEach, expect, it, vi } from 'vitest';
import { updateCommand } from '../../../src/commands/update.js';
import { automaticCheckInfo } from '../../../src/update/automatic.js';
import { runUpdate } from '../../../src/update/service.js';

vi.mock('../../../src/update/automatic.js', () => ({ automaticCheckInfo: vi.fn() }));
vi.mock('../../../src/update/service.js', () => ({ runUpdate: vi.fn() }));

const available = {
  ok: true,
  status: 'available',
  currentVersion: '3.5.4',
  latestVersion: '3.6.0',
  updateAvailable: true,
  source: 'https://registry.npmjs.org',
  fallback: false,
  freshness: 'source-latest',
  warnings: [],
  installSupported: true,
};
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
async function cli(...args: string[]) {
  let output = '';
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    output += String(chunk);
    return true;
  });
  await updateCommand().exitOverride().parseAsync(args, { from: 'user' });
  return JSON.parse(output);
}
it('separates the live registry check from the historical automatic check in one JSON result', async () => {
  const automaticCheck = {
    status: 'cooldown',
    nextEligibleAt: '2026-12-17T03:10:26.123Z',
    lastResult: null,
    lastAttemptAt: '2026-12-16T03:10:13.845Z',
    lastSuccessfulCheckAt: '2026-12-16T03:10:26.123Z',
  };
  vi.mocked(runUpdate).mockResolvedValue(available);
  vi.mocked(automaticCheckInfo).mockResolvedValue(automaticCheck);
  expect(await cli('--check')).toMatchObject({
    ...available,
    automaticCheck,
    checkOnly: true,
    hint: expect.stringContaining('xgg update'),
  });
  expect(runUpdate).toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({ check: true }),
  );
});
it('does not recommend self-update for unsupported installs', async () => {
  vi.mocked(runUpdate).mockResolvedValue({ ...available, installSupported: false });
  vi.mocked(automaticCheckInfo).mockResolvedValue({ status: 'unsupported' });
  const result = await cli('--check');
  expect(result.automaticCheck.status).toBe('unsupported');
  expect(result).not.toHaveProperty('hint');
});
it('keeps the explicit installer output unchanged', async () => {
  const result = {
    ...available,
    status: 'current',
    latestVersion: '3.5.4',
    updateAvailable: false,
  };
  vi.mocked(runUpdate).mockResolvedValue(result);
  expect(await cli()).toEqual(result);
  expect(automaticCheckInfo).not.toHaveBeenCalled();
});
