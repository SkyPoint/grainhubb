/** Expected, user-presentable failure (validation, business rule, authorization). */
export class DomainError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly fieldErrors?: Record<string, string>,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

export class UnauthorizedError extends DomainError {
  constructor(message = "Please sign in to continue") {
    super("UNAUTHENTICATED", message);
  }
}

export class ForbiddenError extends DomainError {
  constructor(message = "You do not have permission to do this") {
    super("FORBIDDEN", message);
  }
}

export class RateLimitError extends DomainError {
  constructor(public readonly retryAfterSeconds: number) {
    super("RATE_LIMITED", "Too many attempts. Please wait a moment and try again.");
  }
}
