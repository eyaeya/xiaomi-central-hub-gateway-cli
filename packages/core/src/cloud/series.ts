import { DeviceSeries, HistoryValues, SeriesList } from '../schemas/household.js';
import { AuthExpiredError, AuthRequiredError } from '../transport/errors.js';
import type { AppAutomationClient } from './app.js';
import { reject } from './household.js';

export function checkedWindow(since: number, until: number) {
  if (
    !Number.isSafeInteger(since) ||
    !Number.isSafeInteger(until) ||
    until > 8640000000000 ||
    since < 1 ||
    since > until ||
    until - since > 366 * 86400
  )
    reject('Specify an ordered time window up to 366 days in seconds');
}
function values(raw: string) {
  try {
    if (raw.length > 8192) return;
    const data = HistoryValues.safeParse(JSON.parse(raw));
    if (data.success) return data.data;
  } catch {}
}
type Point = { time: number; values: NonNullable<ReturnType<typeof values>> };
export async function querySeries(
  api: AppAutomationClient,
  homeId: string,
  input: unknown,
  since: number,
  until: number,
  pages = 5,
  includeRows = true,
) {
  checkedWindow(since, until);
  const check = SeriesList.safeParse(input);
  if (
    !check.success ||
    !Number.isInteger(pages) ||
    pages < 1 ||
    pages > 20 ||
    pages * check.data.length > 100
  )
    reject('Invalid series, measure or page budget (1–20 pages each, 100 total)');
  const devices = await api.devices.listDevices(homeId);
  const series = [];
  for (const source of check.data) {
    const { did, type, key, measure, scale } = source;
    if (devices.filter((d) => d.did === did && d.home_id === homeId).length !== 1)
      reject('Device outside selected home');
    const points: Point[] = [];
    const gaps = new Set<string>();
    let end = until;
    for (let page = 0; page < pages; page++) {
      try {
        const stat = type !== 'prop' && type !== 'event';
        const base = {
          did,
          key,
          time_start: stat ? since : since - 1,
          time_end: stat ? end + 1 : end,
          limit: stat ? 300 : 1000,
        };
        const rows = stat
          ? await api.devices.statistics({ ...base, data_type: type })
          : DeviceSeries.parse(
              await api.transport.request('/user/get_user_device_data', { ...base, type }),
            );
        if (rows.length > 1000) throw Error();
        let oldest = end;
        for (const r of rows) {
          if (
            ('did' in r &&
              (r.did !== did ||
                !('type' in r) ||
                r.type !== type ||
                !('key' in r) ||
                r.key !== key)) ||
            r.time < since ||
            r.time > end
          ) {
            gaps.add('out-of-scope');
            continue;
          }
          oldest = Math.min(oldest, r.time);
          const decoded = values(r.value);
          if (!decoded) {
            gaps.add('unrecognized-value');
            continue;
          }
          points.push({ time: r.time, values: decoded });
        }
        if (rows.length < (stat ? 300 : 1000)) break;
        // The boundary second may contain additional indistinguishable samples.
        if (!stat || oldest === end || rows.filter((r) => r.time === oldest).length > 1)
          gaps.add('boundary-second');
        if (oldest <= since) break;
        if (page === pages - 1) {
          gaps.add('page-limit');
          break;
        }
        end = oldest - 1;
      } catch (e) {
        if (e instanceof AuthRequiredError || e instanceof AuthExpiredError) throw e;
        gaps.add('page-failed');
        break;
      }
    }
    points.sort((a, b) => a.time - b.time);
    const samples = points.flatMap((p) =>
      p.values.length === 1 &&
      typeof p.values[0] === 'number' &&
      Number.isFinite(p.values[0] * scale)
        ? [p.values[0] * scale]
        : [],
    );
    const numeric = type !== 'event' && samples.length > 0 && samples.length === points.length;
    const first = samples[0] ?? 0;
    const last = samples.at(-1) ?? 0;
    if (numeric && measure !== 'sample') {
      if (new Set(points.map((p) => p.time)).size !== points.length) gaps.add('duplicate-time');
      if (
        samples.some(
          (v, i) => v < 0 || (measure === 'counter' && i > 0 && v < (samples[i - 1] ?? v)),
        )
      )
        gaps.add('negative-or-reset');
      if (measure === 'counter' && samples.length < 2) gaps.add('insufficient');
    }
    const sum = samples.reduce((a, b) => a + b, 0);
    if (!Number.isFinite(sum)) gaps.add('overflow');
    series.push({
      ...source,
      count: points.length,
      firstTime: points.at(0)?.time,
      lastTime: points.at(-1)?.time,
      gaps: [...gaps],
      ...(numeric &&
        Number.isFinite(sum) && {
          statistics: {
            min: Math.min(...samples),
            max: Math.max(...samples),
            mean: sum / samples.length,
            ...(!gaps.size &&
              measure !== 'sample' && {
                observedUsage: measure === 'counter' ? last - first : sum,
              }),
          },
        }),
      ...(includeRows && { points }),
    });
  }
  return { homeId, since, until, coverage: 'observed-only', series };
}
