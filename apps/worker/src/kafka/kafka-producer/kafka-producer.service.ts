import { Inject, Injectable } from '@nestjs/common';
import { lastValueFrom } from 'rxjs';
import type { ClientKafkaProxy } from '@nestjs/microservices';

import {
  JOBS_PROCESS_COMPLETED_TOPIC,
  JOBS_PROCESS_FAILED_TOPIC,
  JOBS_PROCESS_REQUESTED_DLQ_TOPIC,
  JOBS_PROCESS_REQUESTED_TOPIC,
  KAFKA_PRODUCER_CLIENT,
} from '../kafka.constants.js';
import {
  JobProcessCompletedEvent,
  JobProcessFailedEvent,
  JobProcessRequestedDlqEvent,
  JobProcessRequestedEvent,
} from '@mediaforge/contracts';

@Injectable()
export class KafkaProducerService {
  constructor(
    @Inject(KAFKA_PRODUCER_CLIENT) //receive inhection token
    private readonly client: ClientKafkaProxy,
  ) {}

  async publishJobProcessCompleted(
    event: JobProcessCompletedEvent,
  ): Promise<void> {
    const observable = this.client.emit(JOBS_PROCESS_COMPLETED_TOPIC, event);

    const promise = lastValueFrom(observable);

    await promise;
  }

  async publishJobProcessFailed(event: JobProcessFailedEvent): Promise<void> {
    await lastValueFrom(this.client.emit(JOBS_PROCESS_FAILED_TOPIC, event));
  }

  async republishJobProcessRequested(
    event: JobProcessRequestedEvent,
    retryCount: number,
  ): Promise<void> {
    const observable = this.client.emit(JOBS_PROCESS_REQUESTED_TOPIC, {
      value: event,
      headers: {
        'retry-count': retryCount.toString(),
      },
    });

    const promise = lastValueFrom(observable);

    await promise;
  }

  async publishJobProcessRequestedDlq(
    event: JobProcessRequestedDlqEvent,
  ): Promise<void> {
    await lastValueFrom(
      this.client.emit(JOBS_PROCESS_REQUESTED_DLQ_TOPIC, event),
    );
  }
}
