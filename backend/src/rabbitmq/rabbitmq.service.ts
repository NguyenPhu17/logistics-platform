import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import amqp, { ChannelModel, ConfirmChannel, ConsumeMessage } from 'amqplib';
import {
  DEFAULT_RABBITMQ_PING_TIMEOUT_MS,
  DEFAULT_RABBITMQ_RECONNECT_BASE_MS,
  DEFAULT_RABBITMQ_RECONNECT_MAX_MS,
  DEFAULT_REPORT_PREFETCH,
  DEFAULT_REPORT_QUEUE,
} from './rabbitmq.constants';
import {
  ConsumeReportJobsOptions,
  ReportJobHandler,
  ReportJobMessage,
} from './rabbitmq.types';

interface RegisteredConsumer {
  handler: ReportJobHandler;
  prefetch: number;
  consumerTag: string | null;
}

@Injectable()
export class RabbitMqService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RabbitMqService.name);
  private readonly url: string | null;
  private readonly queueName: string;

  private connection: ChannelModel | null = null;
  private channel: ConfirmChannel | null = null;
  private connectingPromise: Promise<void> | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempt = 0;
  private shuttingDown = false;
  private consumer: RegisteredConsumer | null = null;

  constructor(configService: ConfigService) {
    const rawUrl = configService.get<string>('RABBITMQ_URL')?.trim();
    this.url = rawUrl && rawUrl.length > 0 ? rawUrl : null;
    this.queueName =
      configService.get<string>('RABBITMQ_REPORT_QUEUE')?.trim() ||
      DEFAULT_REPORT_QUEUE;
  }

  isConfigured(): boolean {
    return this.url !== null;
  }

  getQueueName(): string {
    return this.queueName;
  }

  async onModuleInit(): Promise<void> {
    if (!this.url) {
      this.logger.log('RABBITMQ_URL is not configured; RabbitMQ connection skipped');
      return;
    }

    try {
      await this.ensureConnected();
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Initial RabbitMQ connection failed: ${errMsg}`);
      this.scheduleReconnect();
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    this.clearReconnectTimer();

    const activeChannel = this.channel;
    const activeConnection = this.connection;
    const consumerTag = this.consumer?.consumerTag ?? null;
    this.channel = null;
    this.connection = null;
    if (this.consumer) {
      this.consumer.consumerTag = null;
    }

    if (activeChannel) {
      if (consumerTag) {
        try {
          await activeChannel.cancel(consumerTag);
        } catch {
          // ignore cancel errors during shutdown
        }
      }
      try {
        await activeChannel.close();
      } catch {
        // ignore close errors during shutdown
      }
    }

    if (activeConnection) {
      try {
        await activeConnection.close();
      } catch {
        // ignore close errors during shutdown
      }
    }

    this.logger.log('RabbitMQ connection closed');
  }

  async publishReportJob(message: ReportJobMessage): Promise<void> {
    if (!this.url) {
      throw new Error('RABBITMQ_URL is not configured');
    }

    await this.ensureConnected();
    const channel = this.channel;
    if (!channel) {
      throw new Error('RabbitMQ channel is not available');
    }

    const payload = Buffer.from(JSON.stringify(message));
    await new Promise<void>((resolve, reject) => {
      try {
        channel.sendToQueue(
          this.queueName,
          payload,
          {
            persistent: true,
            contentType: 'application/json',
            timestamp: Math.floor(Date.now() / 1000),
          },
          (err) => {
            if (err) {
              reject(err);
              return;
            }
            resolve();
          },
        );
      } catch (error) {
        reject(error);
      }
    });
  }

  async consumeReportJobs(
    handler: ReportJobHandler,
    options?: ConsumeReportJobsOptions,
  ): Promise<void> {
    if (!this.url) {
      throw new Error('RABBITMQ_URL is not configured');
    }

    const prefetch = options?.prefetch ?? DEFAULT_REPORT_PREFETCH;
    this.consumer = {
      handler,
      prefetch,
      consumerTag: null,
    };

    try {
      await this.ensureConnected();
      await this.attachConsumer();
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Failed to start RabbitMQ consumer immediately: ${errMsg}`);
      this.scheduleReconnect();
    }
  }

  async ping(): Promise<boolean> {
    if (!this.url) {
      return false;
    }

    try {
      if (!this.channel) {
        await this.withTimeout(
          this.ensureConnected(),
          DEFAULT_RABBITMQ_PING_TIMEOUT_MS,
          'RabbitMQ connection timed out',
        );
      }

      const channel = this.channel;
      if (!channel) {
        return false;
      }

      await this.withTimeout(
        channel.checkQueue(this.queueName),
        DEFAULT_RABBITMQ_PING_TIMEOUT_MS,
        'RabbitMQ ping timed out',
      );
      return true;
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`RabbitMQ ping failed: ${errMsg}`);
      return false;
    }
  }

  private async ensureConnected(): Promise<void> {
    if (this.shuttingDown) {
      throw new Error('RabbitMQ service is shutting down');
    }
    if (!this.url) {
      throw new Error('RABBITMQ_URL is not configured');
    }
    if (this.connection && this.channel) {
      return;
    }
    if (this.connectingPromise) {
      await this.connectingPromise;
      return;
    }

    this.connectingPromise = this.connectInternal();
    try {
      await this.connectingPromise;
    } finally {
      this.connectingPromise = null;
    }
  }

  private async connectInternal(): Promise<void> {
    const connection = await amqp.connect(this.url!, {
      timeout: DEFAULT_RABBITMQ_PING_TIMEOUT_MS,
    });

    connection.on('error', (error: Error) => {
      if (!this.shuttingDown) {
        this.logger.warn(`RabbitMQ connection error: ${error.message}`);
      }
    });

    connection.on('close', () => {
      if (this.connection === connection) {
        this.connection = null;
        this.channel = null;
        if (this.consumer) {
          this.consumer.consumerTag = null;
        }
      }
      if (!this.shuttingDown) {
        this.logger.warn('RabbitMQ connection closed unexpectedly; scheduling reconnect');
        this.scheduleReconnect();
      }
    });

    let channel: ConfirmChannel;
    try {
      channel = await connection.createConfirmChannel();
      channel.on('error', (error: Error) => {
        if (!this.shuttingDown) {
          this.logger.warn(`RabbitMQ channel error: ${error.message}`);
        }
      });
      channel.on('close', () => {
        if (this.channel === channel) {
          this.channel = null;
          if (this.consumer) {
            this.consumer.consumerTag = null;
          }
        }
      });

      await channel.assertQueue(this.queueName, { durable: true });
    } catch (error) {
      await connection.close().catch(() => undefined);
      throw error;
    }

    this.connection = connection;
    this.channel = channel;
    this.reconnectAttempt = 0;
    this.clearReconnectTimer();
    this.logger.log(`RabbitMQ connected (queue: ${this.queueName})`);

    if (this.consumer && !this.consumer.consumerTag) {
      await this.attachConsumer();
    }
  }

  private async attachConsumer(): Promise<void> {
    const consumer = this.consumer;
    const channel = this.channel;
    if (!consumer || !channel || consumer.consumerTag || this.shuttingDown) {
      return;
    }

    await channel.prefetch(consumer.prefetch);
    const { consumerTag } = await channel.consume(
      this.queueName,
      (msg) => {
        void this.handleIncomingMessage(channel, msg, consumer.handler);
      },
      { noAck: false },
    );

    consumer.consumerTag = consumerTag;
    this.logger.log(
      `RabbitMQ consumer subscribed to "${this.queueName}" (prefetch=${consumer.prefetch})`,
    );
  }

  private async handleIncomingMessage(
    channel: ConfirmChannel,
    msg: ConsumeMessage | null,
    handler: ReportJobHandler,
  ): Promise<void> {
    if (!msg) {
      return;
    }

    let parsed: ReportJobMessage;
    try {
      const raw = JSON.parse(msg.content.toString('utf8')) as unknown;
      if (
        typeof raw !== 'object' ||
        raw === null ||
        typeof (raw as ReportJobMessage).jobId !== 'string' ||
        (raw as ReportJobMessage).jobId.trim().length === 0
      ) {
        throw new Error('Message payload missing valid jobId');
      }
      parsed = { jobId: (raw as ReportJobMessage).jobId.trim() };
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      this.logger.error(`Discarding malformed RabbitMQ message: ${errMsg}`);
      this.safeNack(channel, msg, false);
      return;
    }

    try {
      await handler(parsed);
      this.safeAck(channel, msg);
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Unhandled error while processing report job ${parsed.jobId}: ${errMsg}`,
      );
      this.safeNack(channel, msg, false);
    }
  }

  private safeAck(channel: ConfirmChannel, msg: ConsumeMessage): void {
    try {
      channel.ack(msg);
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Failed to ack RabbitMQ message: ${errMsg}`);
    }
  }

  private safeNack(
    channel: ConfirmChannel,
    msg: ConsumeMessage,
    requeue: boolean,
  ): void {
    try {
      channel.nack(msg, false, requeue);
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Failed to nack RabbitMQ message: ${errMsg}`);
    }
  }

  private scheduleReconnect(): void {
    if (this.shuttingDown || !this.url || this.reconnectTimer) {
      return;
    }

    const delay = Math.min(
      DEFAULT_RABBITMQ_RECONNECT_BASE_MS * Math.pow(2, this.reconnectAttempt),
      DEFAULT_RABBITMQ_RECONNECT_MAX_MS,
    );
    this.reconnectAttempt += 1;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.shuttingDown) {
        return;
      }

      this.ensureConnected()
        .then(async () => {
          if (this.consumer && !this.consumer.consumerTag) {
            await this.attachConsumer();
          }
        })
        .catch((error) => {
          const errMsg = error instanceof Error ? error.message : String(error);
          this.logger.warn(`RabbitMQ reconnect attempt failed: ${errMsg}`);
          this.scheduleReconnect();
        });
    }, delay);

    this.reconnectTimer.unref?.();
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private withTimeout<T>(
    promise: Promise<T>,
    timeoutMs: number,
    message: string,
  ): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), timeoutMs);
      timer.unref?.();
    });

    return Promise.race([promise, timeoutPromise]).finally(() => {
      if (timer) {
        clearTimeout(timer);
      }
    });
  }
}
