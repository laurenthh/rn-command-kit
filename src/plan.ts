// Confirm-then-execute. Voice input is a lossy channel and these commands
// mutate app databases, so the contract is: parse → show `describePlan` to
// the user → only call `executePlan` after explicit confirmation. Execution
// itself is caller-supplied per command (the app binds names to its own
// service functions); this package never touches a database.

import type { ParseResult, ParsedCommand, SlotValue } from './parser'

export type CommandExecutor = (
  args: Record<string, SlotValue>,
  /** Results of the already-executed commands in this plan, in order — lets
   * "add exercises" attach to the workout "create workout" just made. */
  previousResults: readonly unknown[],
) => Promise<unknown>

export type ExecutionOutcome = {
  command: ParsedCommand
  status: 'ok' | 'error' | 'skipped-missing-slots' | 'skipped-no-executor' | 'not-run'
  result?: unknown
  error?: string
}

export type ExecutionReport = {
  outcomes: ExecutionOutcome[]
  /** True only if every command ran and succeeded. */
  ok: boolean
}

/**
 * Human-readable lines for the confirmation step: one per command (its
 * summary, plus what's missing if incomplete), then any unmatched speech —
 * shown, never silently dropped.
 */
export function describePlan(result: ParseResult): string[] {
  const lines: string[] = []
  for (const command of result.commands) {
    lines.push(
      command.missingRequired.length === 0
        ? command.summary
        : `${command.summary} — missing: ${command.missingRequired.join(', ')}`,
    )
  }
  for (const segment of result.unmatched) {
    lines.push(`(not understood: "${segment}")`)
  }
  return lines
}

/**
 * Runs a confirmed plan in order. A command with unfilled required slots is
 * skipped, not guessed at. The first execution error stops the plan (later
 * commands report `not-run`) — commands often depend on earlier ones, and
 * half-applied voice commands are worse than a clean stop.
 */
export async function executePlan(
  result: ParseResult,
  executors: Record<string, CommandExecutor>,
): Promise<ExecutionReport> {
  const outcomes: ExecutionOutcome[] = []
  const previousResults: unknown[] = []
  let failed = false

  for (const command of result.commands) {
    if (failed) {
      outcomes.push({ command, status: 'not-run' })
      continue
    }
    if (command.missingRequired.length > 0) {
      outcomes.push({ command, status: 'skipped-missing-slots' })
      continue
    }
    const executor = executors[command.name]
    if (!executor) {
      outcomes.push({ command, status: 'skipped-no-executor' })
      continue
    }
    try {
      const value = await executor(command.args, previousResults)
      previousResults.push(value)
      outcomes.push({ command, status: 'ok', result: value })
    } catch (error) {
      failed = true
      outcomes.push({
        command,
        status: 'error',
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  return {
    outcomes,
    ok: outcomes.length > 0 && outcomes.every((outcome) => outcome.status === 'ok'),
  }
}
