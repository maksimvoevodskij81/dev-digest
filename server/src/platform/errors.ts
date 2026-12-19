/**
 * Domain error taxonomy + structured API error envelope. The UX taxonomy
 * (toast/inline/full-screen) is the frontend's concern; the API returns a
 * stable structured body (ApiErrorBody): { error: { code, message, details } }.
 */

export class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode = 400,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

/**
 * A CI artifact is bigger than `maxBytes`. Lives here so services and mocks can use it
 * without importing the GitHub adapter (which pulls in octokit).
 */
export class ArtifactTooLargeError extends AppError {
  constructor(size: number, maxBytes: number) {
    super('artifact_too_large', `Artifact is ${size} bytes, limit is ${maxBytes}`, 413, { size, maxBytes });
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Not found', details?: unknown) {
    super('not_found', message, 404, details);
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Validation failed', details?: unknown) {
    super('validation_error', message, 422, details);
  }
}

export class ExternalServiceError extends AppError {
  constructor(message: string, details?: unknown) {
    super('external_service_error', message, 502, details);
  }
}

export class ConfigError extends AppError {
  constructor(message: string, details?: unknown) {
    super('config_error', message, 500, details);
  }
}

/** A work-profile secret is missing. `details.secret` names it; the value is never included. */
export class WorkConfigError extends ConfigError {
  constructor(secret: string, message?: string) {
    super(message ?? `${secret} is not configured`, { secret });
  }
}

/** 422: a work repo's data would leave the allowed route (work profile guard). */
export class WorkProfileViolationError extends AppError {
  constructor(message: string, details?: unknown) {
    super('WORK_PROFILE_VIOLATION', message, 422, details);
  }
}

/** 422: personal repo data would leave OpenRouter while work owners are set (mirror guard, AC-31). */
export class PersonalProfileViolationError extends AppError {
  constructor(message: string, details?: unknown) {
    super('PERSONAL_PROFILE_VIOLATION', message, 422, details);
  }
}

/** 409: the request is valid but conflicts with the current state (stale preview, active run). */
export class ConflictError extends AppError {
  constructor(message = 'Conflict', details?: unknown) {
    super('conflict', message, 409, details);
  }
}

/** 422: the provider has no API key. `details.provider` names it so the UI can point to Settings. */
export class MissingKeyError extends AppError {
  constructor(provider: string, message?: string) {
    super(
      'missing_api_key',
      message ?? `No API key for provider "${provider}". Add it in Settings.`,
      422,
      { provider },
    );
  }
}
