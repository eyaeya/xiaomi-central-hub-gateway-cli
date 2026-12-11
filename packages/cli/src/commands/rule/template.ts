import { isDeepStrictEqual } from 'node:util';
// SPDX-License-Identifier: GPL-3.0-or-later
import {
  ConfigError,
  NotConfirmedError,
  dumpBeforeWrite,
  factualHash,
  listRules,
  prepareDailyPropertyRule,
  setGraph,
  viewRule,
} from '@eyaeya/xgg-core';
import type { Command } from 'commander';
import { wrap } from '../../action-wrap.js';
import { emit } from '../../output.js';
import { assertAgentModeOrSnapshotsDir, runMutationWorkflow } from '../_mutation-guard.js';
import { readAppJson } from '../cloud-app.js';
import { type RuleOpts, makeDeps } from './_deps.js';

interface Options extends RuleOpts {
  body: string;
  apply?: boolean;
  dryRun?: boolean;
  confirmPlanId?: string;
  snapshotsDir?: string;
  snapshot?: boolean;
}

export function attachDailyTemplate(rule: Command) {
  rule
    .command('template')
    .description('Compile a validated Geek Edition rule template')
    .command('daily-property')
    .description('Daily timer with one or more property writes')
    .requiredOption('--body <file>', 'JSON with id, name, at and actions')
    .option('--base-url <url>', 'target Geek Edition management URL')
    .option('--session-file <path>', 'existing gateway session file')
    .option('--timeout <ms>', 'request timeout', '10000')
    .option('--pretty', 'indent JSON')
    .option('--dry-run', 'preview only (default)')
    .option('--apply', 'save as a disabled rule')
    .option('--confirm-plan-id <sha256>', 'ID of the reviewed graph preview')
    .option('--snapshots-dir <path>', 'private gateway snapshots directory')
    .option('--no-snapshot', 'skip snapshot outside Agent mode')
    .action(
      wrap('rule.template.daily-property', async (opts: Options) => {
        if ((opts.apply && opts.dryRun) || Boolean(opts.apply) !== Boolean(opts.confirmPlanId)) {
          throw new ConfigError('Use --dry-run or --apply with --confirm-plan-id');
        }
        const guard = opts.apply ? assertAgentModeOrSnapshotsDir(opts) : undefined;
        const deps = makeDeps(opts);
        const input = await readAppJson(opts.body);
        const graph = await prepareDailyPropertyRule(input, deps);
        const planId = factualHash({ baseUrl: deps.baseUrl, graph });
        const preview = {
          ok: true,
          source: 'gateway',
          baseUrl: deps.baseUrl,
          planId,
          enabled: false,
          graph,
        };
        if (!guard) {
          emit(preview, { pretty: opts.pretty === true });
          return;
        }
        if (planId !== opts.confirmPlanId)
          throw new ConfigError('Review another dry run; this gateway template plan changed');
        const save = async () => {
          if (
            (await listRules(deps)).some(
              (row) => row.id === graph.id || row.userData.name === graph.cfg.userData.name,
            )
          ) {
            throw new ConfigError('This gateway already has a rule with that ID or name');
          }
          const snapshot = guard.snapshotEnabled
            ? await dumpBeforeWrite({
                ...deps,
                ...(guard.snapshotsDir !== undefined && { snapshotsDir: guard.snapshotsDir }),
              })
            : null;
          await setGraph(
            {
              ...graph,
              cfg: {
                ...graph.cfg,
                userData: { ...graph.cfg.userData, lastUpdateTime: Date.now() },
              },
            },
            deps,
          );
          const saved = await viewRule(graph.id, deps).catch(() => undefined);
          if (
            saved?.cfg.enable !== false ||
            saved.cfg.userData.name !== graph.cfg.userData.name ||
            !isDeepStrictEqual(saved.nodes, graph.nodes)
          ) {
            throw new NotConfirmedError('Disabled gateway template was not confirmed by readback', {
              id: graph.id,
              snapshot,
            });
          }
          return { ...preview, snapshot, status: 'readback', saved };
        };
        emit(await runMutationWorkflow('rule.template.daily-property', deps, save), {
          pretty: opts.pretty === true,
        });
      }),
    );
}
