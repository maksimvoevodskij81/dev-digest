import type { MasonErrorCode, MasonErrorDetails } from '@devdigest/shared/contracts/mason.js';
import { AppError } from './errors.js';

/** Mason error code -> HTTP status (spec "Error to HTTP table"). */
export const MASON_ERROR_STATUS: Record<MasonErrorCode, number> = {
  MASON_NOT_INSTALLED: 503,
  MASON_HOME_MISSING: 503,
  MASON_TIMEOUT: 504,
  MASON_BAD_OUTPUT: 502,
  MASON_UNSUPPORTED_SCHEMA: 502,
  MASON_BUSY: 409,
  MASON_CLI_ERROR: 502,
  MASON_ITEM_CLOSED: 409,
  MASON_WRITES_DISABLED: 403,
  MASON_REFUSED: 409,
};

/** A Mason CLI failure. `details` holds only the fields the browser may see (AC-40). */
export class MasonCliError extends AppError {
  constructor(
    masonCode: MasonErrorCode,
    message: string,
    details?: MasonErrorDetails,
  ) {
    super(masonCode, message, MASON_ERROR_STATUS[masonCode], details);
    this.name = 'MasonCliError';
  }
}
