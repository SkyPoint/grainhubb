/**
 * Lightweight "explain what the backend is doing" tracer.
 *
 * Services accept an optional Tracer. When present, every meaningful step (BEGIN, row lock,
 * state change, COMMIT...) is recorded with a timestamp so the Inventory Lab can show the exact
 * sequence of a transaction. When absent (all normal request paths) it costs nothing.
 */
export interface TraceStep {
  /** Milliseconds since the trace started. */
  at: number;
  /** Which database/service layer produced the step. */
  kind: "tx" | "lock" | "read" | "write" | "rule" | "result";
  message: string;
  data?: Record<string, unknown>;
}

export class Tracer {
  readonly steps: TraceStep[] = [];
  private readonly started = performance.now();

  step(kind: TraceStep["kind"], message: string, data?: Record<string, unknown>): void {
    this.steps.push({
      at: Math.round((performance.now() - this.started) * 10) / 10,
      kind,
      message,
      data,
    });
  }
}

export type MaybeTracer = Tracer | undefined;
