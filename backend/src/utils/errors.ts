export class AppError extends Error {
  constructor(
    public statusCode: number,
    public message: string,
    public code?: string,
    public details?: unknown,
    /**
     * Optional specific, stable reason (see error-reasons.ts). The coarse
     * `code` is unchanged; clients that do not know a reason keep working
     * from the code and status as before.
     */
    public reason?: string
  ) {
    super(message);
    this.name = this.constructor.name;
    Error.captureStackTrace(this, this.constructor);
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: unknown, reason?: string) {
    super(400, message, 'VALIDATION_ERROR', details, reason);
  }
}

export class AuthenticationError extends AppError {
  constructor(message: string = 'Authentication required') {
    super(401, message, 'AUTHENTICATION_ERROR');
  }
}

export class AuthorizationError extends AppError {
  constructor(message: string = 'Insufficient permissions', reason?: string) {
    super(403, message, 'AUTHORIZATION_ERROR', undefined, reason);
  }
}

export class NotFoundError extends AppError {
  constructor(resource: string = 'Resource', reason?: string) {
    super(404, `${resource} not found`, 'NOT_FOUND', undefined, reason);
  }
}

export class ConflictError extends AppError {
  constructor(message: string, reason?: string) {
    super(409, message, 'CONFLICT', undefined, reason);
  }
}

export class InternalServerError extends AppError {
  constructor(message: string = 'Internal server error') {
    super(500, message, 'INTERNAL_SERVER_ERROR');
  }
}

export class NotImplementedError extends AppError {
  constructor(message: string = 'Not implemented') {
    super(501, message, 'NOT_IMPLEMENTED');
  }
}
