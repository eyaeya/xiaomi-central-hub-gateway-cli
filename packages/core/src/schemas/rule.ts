import { z } from 'zod';
import { NodeUnion } from './nodes/index.js';

// The editor persists extra viewport fields (e.g. ax and ay in #214).
// Keep them when a rule summary is exported, snapshotted, or sent back.
const Transform = z
  .object({
    x: z.number(),
    y: z.number(),
    scale: z.number(),
    rotate: z.number(),
  })
  .passthrough();

// F66c (2026-05-31) — `tags` is the UI rule-filter dimension. Bundle
// ai-config-v5 builds `userData.tags = filter(checked && inputValue).map(label)`
// in the rule-tag modal; every read carries `(userData.tags || []).forEach(...)`
// so the absence of the field is treated the same as `[]`. Schema-tighten as an
// optional string array; the surrounding UserData stays .passthrough() so
// unknown future fields still survive a round-trip.
const UserData = z
  .object({
    name: z.string(),
    transform: Transform,
    lastUpdateTime: z.number(),
    // Optional: the gateway stores & returns rules whose userData omits
    // `version` (a raw setGraph with a version-less userData is accepted, and
    // getGraphList then returns it without `version`). A required `version` made
    // the list response throw a schema error, breaking `rule list` / `rule view`
    // / `rule delete` for the whole gateway. `rule new` still writes `version: 0`;
    // this only relaxes parsing.
    version: z.number().optional(),
    tags: z.array(z.string()).optional(),
  })
  .passthrough();

export const RuleSummary = z
  .object({
    id: z.string(),
    userData: UserData,
    uiType: z.string(),
    enable: z.boolean(),
  })
  .passthrough();
export type RuleSummary = z.infer<typeof RuleSummary>;

export const RuleListResponse = z.array(RuleSummary);
export type RuleListResponse = z.infer<typeof RuleListResponse>;

export const Node = NodeUnion;
export type Node = NodeUnion;

export const RuleGetResponse = z.object({
  id: z.string(),
  nodes: z.array(Node),
});
export type RuleGetResponse = z.infer<typeof RuleGetResponse>;

// cfg mirrors the RuleSummary shape returned by /api/getGraphList — the
// gateway rejects any subset (M4 Task 11 e2e probe, 2026-05-26: bare {id}
// → "Invalid config"; full RuleSummary → ok). Callers should pass the
// summary they got from listRules() back through here, mutating only the
// fields they intend to change.
export const GraphSetRequest = z
  .object({
    id: z.string(),
    nodes: z.array(Node),
    cfg: RuleSummary,
  })
  .passthrough();
export type GraphSetRequest = z.infer<typeof GraphSetRequest>;

export const DailyPropertyTemplateInput = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
    name: z.string().trim().min(1).max(100),
    at: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/),
    actions: z
      .array(
        z
          .object({
            did: z.string().min(1).max(128),
            property: z.string().min(1).max(128),
            siid: z.number().int().positive().optional(),
            value: z.union([z.number().finite(), z.boolean(), z.string().max(500)]),
          })
          .strict(),
      )
      .min(1)
      .max(64),
  })
  .strict();
