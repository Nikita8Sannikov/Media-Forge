import { Controller } from '@nestjs/common';
import {
  Ctx,
  EventPattern,
  KafkaContext,
  Payload,
} from '@nestjs/microservices';
import type { JobProcessRequestedEvent } from '@mediaforge/contracts';
import { ObjectStorageService } from './object-storage/object-storage.service.js';
import { ImageProcessingService } from './image-processing/image-processing.service.js';
import { KafkaProducerService } from './kafka/kafka-producer/kafka-producer.service.js';
import { JOBS_PROCESS_REQUESTED_TOPIC } from './kafka/kafka.constants.js';
import { isJobProcessRequestedEvent } from './job-process-requested.validator.js';
import { isRetryableProcessingError } from './processing-error.utils.js';

const MAX_PROCESSING_RETRIES = 3;

@Controller()
export class AppController {
  constructor(
    private readonly objectStorageService: ObjectStorageService,
    private readonly imageProcessingService: ImageProcessingService,
    private readonly kafkaProducerService: KafkaProducerService,
  ) {}
  @EventPattern<string>(JOBS_PROCESS_REQUESTED_TOPIC)
  async handleJobProcessRequested(
    @Payload() payload: unknown,
    @Ctx() context: KafkaContext,
  ): Promise<void> {
    if (!isJobProcessRequestedEvent(payload)) {
      console.error('[Worker] invalid jobs.process.requested event:', payload);

      return;
    }

    const event = payload;
    const kafkaMessage = context.getMessage();

    console.log('[Worker] Kafka message info:', {
      offset: kafkaMessage.offset,
      partition: context.getPartition(),
      headers: kafkaMessage.headers,
    });

    const retryHeader = kafkaMessage.headers?.['retry-count'];

    console.log('[Worker] retry-count header:', retryHeader);

    const retryCount =
      retryHeader === undefined
        ? 0
        : Number(
            Buffer.isBuffer(retryHeader) ? retryHeader.toString() : retryHeader,
          );

    console.log('[Worker] retry info:', {
      jobId: event.jobId,
      retryCount,
      offset: kafkaMessage.offset,
      partition: context.getPartition(),
    });

    console.log('[Worker] received job:', event.jobId);

    const outputObjectKey = `jobs/${event.jobId}/output/processed.${event.outputFormat}`;

    const existingOutputSize =
      await this.objectStorageService.getObjectSizeIfExists(outputObjectKey);

    if (existingOutputSize !== null) {
      console.log('[Worker] output already exists, skipping processing:', {
        jobId: event.jobId,
        outputObjectKey,
        outputSize: existingOutputSize,
      });

      await this.kafkaProducerService.publishJobProcessCompleted({
        jobId: event.jobId,
        outputObjectKey,
        outputSize: existingOutputSize,
      });

      return;
    }

    let uploadedOutputObjectKey: string;
    let outputSize: number;

    try {
      const inputBuffer = await this.objectStorageService.getObject(
        event.inputObjectKey,
      );

      console.log('[Worker] input downloaded:', {
        jobId: event.jobId,
        size: inputBuffer.length,
      });

      const outputBuffer = await this.imageProcessingService.process(
        inputBuffer,
        {
          width: event.width,
          height: event.height,
          outputFormat: event.outputFormat,
          quality: event.quality,
        },
      );

      console.log('[Worker] image processed:', {
        jobId: event.jobId,
        inputSize: inputBuffer.length,
        outputSize: outputBuffer.length,
      });

      // const outputObjectKey = `jobs/${event.jobId}/output/processed.${event.outputFormat}`;

      uploadedOutputObjectKey = await this.objectStorageService.putObject(
        outputObjectKey,
        outputBuffer,
        `image/${event.outputFormat}`,
      );

      outputSize = outputBuffer.length;

      console.log('[Worker] output uploaded:', {
        jobId: event.jobId,
        outputObjectKey: uploadedOutputObjectKey,
        size: outputBuffer.length,
      });

      // await this.kafkaProducerService.publishJobProcessCompleted({
      //   jobId: event.jobId,
      //   outputObjectKey: uploadedOutputObjectKey,
      //   outputSize: outputBuffer.length,
      // });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unknown processing error';

      if (isRetryableProcessingError(error)) {
        if (retryCount < MAX_PROCESSING_RETRIES) {
          const nextRetryCount = retryCount + 1;

          console.error('[Worker] retryable processing error:', {
            jobId: event.jobId,
            error: error instanceof Error ? error.message : error,
            nextRetryCount,
            retryCount,
          });

          await this.kafkaProducerService.republishJobProcessRequested(
            event,
            nextRetryCount,
          );
          return;
        }

        console.error('[Worker] processing retry limit reached:', {
          jobId: event.jobId,
          error: message,
          retryCount,
        });

        await this.kafkaProducerService.publishJobProcessRequestedDlq({
          originalEvent: event,
          error: message,
          retryCount,
          failedAt: new Date().toISOString(),
        });

        await this.kafkaProducerService.publishJobProcessFailed({
          jobId: event.jobId,
          error: message,
        });

        return;
      }

      // const message =
      //   error instanceof Error ? error.message : 'Unknown processing error';

      console.error('[Worker] job processing failed:', {
        jobId: event.jobId,
        error: message,
      });

      await this.kafkaProducerService.publishJobProcessFailed({
        jobId: event.jobId,
        error: message,
      });
      return;
    }

    await this.kafkaProducerService.publishJobProcessCompleted({
      jobId: event.jobId,
      outputObjectKey: uploadedOutputObjectKey,
      outputSize: outputSize,
    });
  }
}
