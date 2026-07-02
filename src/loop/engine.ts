/**
 * A generic propose -> dispatch -> verify -> retry loop runner.
 *
 * This is the executable counterpart to the directive text: an orchestration
 * primitive that embodies the loop-engineering concept. It is transport-
 * agnostic — you supply how to dispatch to an agent and how to verify a result,
 * and the engine drives the loop within a bounded budget, feeding each failure's
 * feedback into the next attempt.
 */

export interface LoopContext<TInput> {
  input: TInput;
  /** 1-based attempt number. */
  attempt: number;
  /** Verifier feedback from the previous failed attempt, if any. */
  feedback?: string;
}

export interface Verdict {
  ok: boolean;
  /** Actionable gap fed into the next attempt when ok=false. */
  feedback?: string;
}

export interface LoopHooks<TInput, TResult> {
  /** Run the specialist for this attempt. */
  dispatch(ctx: LoopContext<TInput>): Promise<TResult>;
  /** Check the result against the acceptance criteria. */
  verify(result: TResult, ctx: LoopContext<TInput>): Promise<Verdict>;
  /** Optional per-attempt observer for logging/telemetry. */
  onAttempt?(ctx: LoopContext<TInput>, result: TResult, verdict: Verdict): void;
}

export interface LoopOptions {
  /** Max attempts (initial + retries). Default 3. */
  maxAttempts?: number;
}

export interface LoopOutcome<TResult> {
  accepted: boolean;
  result: TResult | null;
  attempts: number;
  /** Verifier feedback from the final failed attempt, when not accepted. */
  lastFeedback?: string;
}

/**
 * Drive the loop until the verifier accepts a result or the attempt budget is
 * exhausted. On exhaustion the caller should escalate (e.g. hand back to a
 * human) rather than loop forever.
 */
export async function runLoop<TInput, TResult>(
  input: TInput,
  hooks: LoopHooks<TInput, TResult>,
  opts: LoopOptions = {},
): Promise<LoopOutcome<TResult>> {
  const maxAttempts = Math.max(1, opts.maxAttempts ?? 3);
  let feedback: string | undefined;
  let last: TResult | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const ctx: LoopContext<TInput> = feedback
      ? { input, attempt, feedback }
      : { input, attempt };
    const result = await hooks.dispatch(ctx);
    last = result;
    const verdict = await hooks.verify(result, ctx);
    hooks.onAttempt?.(ctx, result, verdict);

    if (verdict.ok) {
      return { accepted: true, result, attempts: attempt };
    }
    feedback = verdict.feedback;
  }

  const outcome: LoopOutcome<TResult> = {
    accepted: false,
    result: last,
    attempts: maxAttempts,
  };
  if (feedback) outcome.lastFeedback = feedback;
  return outcome;
}
