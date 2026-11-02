import type {
    JobProcessRequestedEvent,
  } from '@mediaforge/contracts';
  
  export function isJobProcessRequestedEvent(
    value: unknown,
  ): value is JobProcessRequestedEvent {
    if (
      typeof value !== 'object' ||
      value === null
    ) {
      return false;
    }
  
    const event = value as Record<string, unknown>;
  
    return (
      typeof event.jobId === 'string' &&
      event.jobId.length > 0 &&
  
      typeof event.inputObjectKey === 'string' &&
      event.inputObjectKey.length > 0 &&
  
      typeof event.width === 'number' &&
      typeof event.height === 'number' &&
      typeof event.quality === 'number' &&
  
      (
        event.outputFormat === 'jpeg' ||
        event.outputFormat === 'png' ||
        event.outputFormat === 'webp'
      )
    );
  }