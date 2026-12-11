import { z } from 'zod';
import { Connection, NodeId, Position, SimplifiableCfgFields } from './common.js';
import { DurationUnitSchema, DurationValueSchema, refineDurationConsistency } from './duration.js';

export const LoopCfg = z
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
export type LoopCfg = z.infer<typeof LoopCfg>;

// bundle Pr.loop requires ONLY `Number.isInteger(interval)` (milliseconds); there
// is NO `>= 1` / `> 0` guard. An earlier `.min(1)` was stricter than the gateway
// and false-rejected imported rules carrying `interval: 0`.
export const LoopProps = z
  .object({
    interval: z.number().refine(Number.isInteger, 'Expected integer'),
  })
  .strict();
export type LoopProps = z.infer<typeof LoopProps>;

export const LoopInputs = z
  .object({
    start: z.null(),
    stop: z.null(),
  })
  .strict();
export type LoopInputs = z.infer<typeof LoopInputs>;

export const LoopOutputs = z
  .object({
    output: z.array(Connection),
  })
  .strict();
export type LoopOutputs = z.infer<typeof LoopOutputs>;

export const LoopNode = z
  .object({
    type: z.literal('loop'),
    id: NodeId,
    cfg: LoopCfg,
    inputs: LoopInputs,
    outputs: LoopOutputs,
    props: LoopProps,
  })
  .strict()
  .superRefine((node, ctx) => {
    refineDurationConsistency(node.cfg, 'interval', node.props.interval, ctx);
  });
export type LoopNode = z.infer<typeof LoopNode>;
