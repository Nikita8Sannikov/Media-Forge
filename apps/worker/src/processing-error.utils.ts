export function isRetryableProcessingError(error: unknown): boolean {
  // Check if the error is an object
  if (typeof error !== 'object' || error === null) {
    return false;
  }

  // We only need a few possible fields of the error.
  //
  // $metadata.httpStatusCode - can be an AWS/S3 error.
  // code - often is a network error of Node.js.
  const errorDetails = error as {
    code?: string;

    $metadata?: {
      httpStatusCode?: number;
    };
  };

  const statusCode = errorDetails.$metadata?.httpStatusCode;

  // 408 = request timeout
  // 429 = service is asking to slow down
  // 5xx = problem on the side of the service
  //
  // Such errors are potentially temporary.
  if (
    statusCode === 408 ||
    statusCode === 429 ||
    (statusCode !== undefined && statusCode >= 500)
  ) {
    return true;
  }

  // Typical temporary network errors of Node.js.
  //
  // ECONNRESET  — соединение оборвалось
  // ETIMEDOUT   — timeout expired
  // ECONNREFUSED — service is not accepting connections right now
  // EAI_AGAIN   — temporary DNS problem
  const retryableNetworkCodes = [
    'ECONNRESET',
    'ETIMEDOUT',
    'ECONNREFUSED',
    'EAI_AGAIN',
  ];

  if (errorDetails.code && retryableNetworkCodes.includes(errorDetails.code)) {
    return true;
  }

  return false;
}
