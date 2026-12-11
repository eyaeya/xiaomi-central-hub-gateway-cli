import { z } from 'zod';
import { Connection, NodeId, Position, SimplifiableCfgFields } from './common.js';
import { DurationUnitSchema, DurationValueSchema, refineDurationConsistency } from './duration.js';

export const StatusLastCfg = z
  .object({
    ...SimplifiableCfgFields,
    urn: z.string().optional(),
    pos: Position,
    name: z.string(),
    version: z.number(),
    unit: DurationUnitSchema,
    value: DurationValueSchema,
  })
  .strict();
export type StatusLastCfg = z.infer<typeof StatusLastCfg>;

// F43 (2026-05-30) — bundle Pr.statusLast requires
// `Number.isInteger(timeout) && timeout >= 1` (milliseconds).
export const StatusLastProps = z
  .object({
    timeout: z.number().min(1).refine(Number.isInteger, 'Expected integer'),
  })
  .strict();
export type StatusLastProps = z.infer<typeof StatusLastProps>;

export const StatusLastInputs = z
  .object({
    input: z.null(),
  })
  .strict();
export type StatusLastInputs = z.infer<typeof StatusLastInputs>;

export const StatusLastOutputs = z
  .object({
    output: z.array(Connection),
  })
  .strict();
export type StatusLastOutputs = z.infer<typeof StatusLastOutputs>;

export const StatusLastNode = z
  .object({
    type: z.literal('statusLast'),
    id: NodeId,
    cfg: StatusLastCfg,
    inputs: StatusLastInputs,
    outputs: StatusLastOutputs,
    props: StatusLastProps,
  })
  .strict()
  .superRefine((node, ctx) => {
    refineDurationConsistency(node.cfg, 'timeout', node.props.timeout, ctx);
  });
export type StatusLastNode = z.infer<typeof StatusLastNode>;
