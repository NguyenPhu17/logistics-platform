import { INestApplicationContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { Server, ServerOptions } from 'socket.io';
import { resolveCorsOrigin } from './realtime.constants';

export class SocketIoAdapter extends IoAdapter {
  constructor(
    app: INestApplicationContext,
    private readonly configService: ConfigService,
  ) {
    super(app);
  }

  override createIOServer(port: number, options?: ServerOptions): Server {
    const origin = resolveCorsOrigin(this.configService.get<string>('CORS_ORIGIN'));

    return super.createIOServer(port, {
      ...options,
      cors: {
        origin,
        credentials: true,
      },
    }) as Server;
  }
}
