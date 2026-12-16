// SPDX-License-Identifier: GPL-3.0-or-later
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const packageMetadata = require('../package.json') as { version: string };

/** Runtime version of the installed `@eyaeya/xgg-core` package. */
export const VERSION = packageMetadata.version;

export {
  DEFAULT_MAX_INNER_COMPRESSED_BYTES,
  DEFAULT_MAX_INNER_JSON_BYTES,
} from './crypto/deflate.js';
export type { InnerJsonLimits } from './crypto/deflate.js';
export * from './agent/index.js';
export * from './resources/index.js';
export * from './session/index.js';
export * from './transport/errors.js';
export * from './schemas/update.js';
export * from './usecases/index.js';
export { nodeSchemaForType } from './schemas/nodes/registry.js';
export {
  EDITOR_NODE_ID_CONSTRAINT,
  EDITOR_NODE_ID_PATTERN,
  createEditorCompatibleNodeId,
  editorNodeIdCompatibilityMessage,
  isEditorCompatibleNodeId,
} from './schemas/node-identifier.js';
export { isGhostDevice } from './schemas/device.js';
export type { DeviceEligibilityFields } from './schemas/device.js';
export * from './schemas/habit-learning.js';
export * from './schemas/habit-learning-profile.js';
export * from './schemas/habit-learning-study.js';
export {
  VARIABLE_IDENTIFIER_CONSTRAINT,
  VARIABLE_IDENTIFIER_PATTERN,
  isValidVariableIdentifier,
} from './schemas/variable-identifier.js';
export {
  MIOT_COMPARISON_CONTRACT,
  hasMiotValueList,
  isMiotEventWireOperator,
  isMiotWireOperator,
  miotNumericOperandDomainError,
  miotNumericOperandDomainIssue,
  miotNumericValueRangeIssue,
  miotShortcutOperatorToWire,
  parseFiniteDecimalLiteral,
  parseSafeIntegerDecimalLiteral,
  projectMiotComparisonDtype,
} from './schemas/miot-comparison.js';
export type {
  MiotComparisonDtype,
  MiotComparisonShortcutOperator,
  MiotComparisonWireOperator,
  MiotNumericOperandDomainIssue,
} from './schemas/miot-comparison.js';
export {
  JsonRpcRouter,
  SessionChannel,
  StubGatewayServer,
  connectWs,
  makeFakeTransportPair,
  runPasscodeHandshake,
  toWsUrl,
} from './transport/index.js';
export type { SessionChannelOptions } from './transport/index.js';

export * from './cloud/auth.js';
export * from './cloud/transport.js';
export * from './cloud/resources.js';
export * from './cloud/gateway.js';
export * from './cloud/snapshot.js';

export * from './cloud/app.js';
export * from './schemas/cloud-app.js';
export * from './cloud/app-cards.js';
export * from './cloud/app-write.js';
export * from './cloud/app-study.js';
export * from './cloud/gateway-discovery.js';
export { DeviceSpecSchema } from './schemas/device-spec.js';
export { prepareDailyPropertyRule } from './resources/rules.js';
export * from './cloud/household.js';
export * from './cloud/series.js';
export * from './cloud/media.js';
export * from './cloud/scene-ops.js';
export * from './cloud/migrate.js';
export { liveFrame } from './cloud/live-frame.js';
