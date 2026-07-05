export { normalizeUtterance, segmentUtterance } from './normalize'
export { parseNumberWord, findNumbers, type NumberMatch } from './numbers'
export {
  parseDateExpression,
  findDuration,
  type DateMatch,
  type DurationMatch,
  type DurationUnit,
  type ParseDateContext,
} from './dates'
export {
  parseUtterance,
  type CommandSpec,
  type SlotSpec,
  type SlotValue,
  type ParsedCommand,
  type ParseContext,
  type ParseResult,
} from './parser'
export {
  describePlan,
  executePlan,
  type CommandExecutor,
  type ExecutionOutcome,
  type ExecutionReport,
} from './plan'
