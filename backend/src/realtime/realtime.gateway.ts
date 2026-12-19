import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { UserRole } from '@prisma/client';
import type { Namespace, Socket } from 'socket.io';
import { JwtPayload, REDIS_ACCESS_BLACKLIST_PREFIX } from '../auth';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import {
  getBranchRoom,
  getUserRoom,
  REALTIME_BRANCH_ALL_ROOM,
  REALTIME_NAMESPACE,
} from './realtime.constants';
import { RealtimeService } from './realtime.service';
import { RealtimeSocketData } from './realtime.types';

type RealtimeSocket = Socket & { data: RealtimeSocketData };
type AuthErrorCode = 'UNAUTHORIZED' | 'FORBIDDEN' | 'SERVICE_UNAVAILABLE' | 'INTERNAL_ERROR';

interface HandshakeAuthError extends Error {
  data?: {
    code: AuthErrorCode;
  };
}

@WebSocketGateway({
  namespace: REALTIME_NAMESPACE,
})
export class RealtimeGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  server!: Namespace;

  constructor(
    private readonly realtimeService: RealtimeService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
  ) {}

  afterInit(server: Namespace): void {
    this.realtimeService.setServer(server);
    server.use((socket, next) => {
      void this.authenticateHandshake(socket as RealtimeSocket, next);
    });
  }

  async handleConnection(socket: RealtimeSocket): Promise<void> {
    const user = socket.data.user;
    if (!user) {
      socket.disconnect(true);
      return;
    }

    if (user.role !== UserRole.ADMIN && !user.branchId) {
      socket.disconnect(true);
      return;
    }

    const rooms: string[] = [getUserRoom(user.id)];
    if (user.role === UserRole.ADMIN) {
      rooms.push(REALTIME_BRANCH_ALL_ROOM);
    } else {
      rooms.push(getBranchRoom(user.branchId!));
    }

    await socket.join(rooms);
    this.logger.debug(`Client connected: socket=${socket.id} user=${user.id} role=${user.role}`);
  }

  handleDisconnect(socket: RealtimeSocket): void {
    const userId = socket.data.user?.id ?? 'unknown';
    this.logger.debug(`Client disconnected: socket=${socket.id} user=${userId}`);
  }

  private async authenticateHandshake(
    socket: RealtimeSocket,
    next: (err?: Error) => void,
  ): Promise<void> {
    try {
      const token = this.extractToken(socket);
      if (!token) {
        next(this.createAuthError('Missing or invalid authorization token', 'UNAUTHORIZED'));
        return;
      }

      const secret = this.configService.get<string>('JWT_ACCESS_SECRET')?.trim();
      if (!secret) {
        this.logger.error('JWT_ACCESS_SECRET is not configured');
        next(this.createAuthError('JWT_ACCESS_SECRET is not configured', 'INTERNAL_ERROR'));
        return;
      }

      let payload: JwtPayload;
      try {
        payload = await this.jwtService.verifyAsync<JwtPayload>(token, { secret });
      } catch {
        next(this.createAuthError('Invalid or expired access token', 'UNAUTHORIZED'));
        return;
      }

      if (
        payload.type !== 'access' ||
        !payload.sub ||
        !payload.jti ||
        !payload.sid ||
        typeof payload.exp !== 'number'
      ) {
        next(this.createAuthError('Invalid access token payload', 'UNAUTHORIZED'));
        return;
      }

      let isRevoked: boolean;
      try {
        const value = await this.redisService
          .getClient()
          .get(`${REDIS_ACCESS_BLACKLIST_PREFIX}${payload.jti}`);
        isRevoked = value !== null;
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        this.logger.error(`Failed to check token blacklist in Redis: ${errMsg}`);
        next(this.createAuthError('Authentication service unavailable', 'SERVICE_UNAVAILABLE'));
        return;
      }

      if (isRevoked) {
        next(this.createAuthError('Access token has been revoked', 'UNAUTHORIZED'));
        return;
      }

      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        select: {
          id: true,
          email: true,
          fullName: true,
          role: true,
          branchId: true,
          isActive: true,
          branch: {
            select: {
              id: true,
              code: true,
              name: true,
            },
          },
        },
      });

      if (!user || !user.isActive) {
        next(this.createAuthError('User account is inactive or not found', 'UNAUTHORIZED'));
        return;
      }

      if (user.role !== UserRole.ADMIN && !user.branchId) {
        next(this.createAuthError('Non-admin account is missing branch assignment', 'FORBIDDEN'));
        return;
      }

      socket.data.user = {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        branchId: user.branchId,
        branch: user.branch,
      };
      socket.data.authToken = {
        jti: payload.jti,
        sid: payload.sid,
        exp: payload.exp,
      };

      next();
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      this.logger.error(`Socket handshake authentication failed: ${errMsg}`);
      next(this.createAuthError('Authentication failed', 'INTERNAL_ERROR'));
    }
  }

  private extractToken(socket: RealtimeSocket): string | null {
    const authToken = socket.handshake.auth?.token;
    if (typeof authToken === 'string' && authToken.trim().length > 0) {
      const trimmed = authToken.trim();
      const bearerMatch = /^Bearer\s+(\S+)$/i.exec(trimmed);
      if (bearerMatch) {
        return bearerMatch[1];
      }
      return /\s/.test(trimmed) ? null : trimmed;
    }

    const authHeader = socket.handshake.headers?.authorization;
    if (typeof authHeader === 'string') {
      const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
      return match ? match[1] : null;
    }

    return null;
  }

  private createAuthError(message: string, code: AuthErrorCode): HandshakeAuthError {
    const error = new Error(message) as HandshakeAuthError;
    error.data = { code };
    return error;
  }
}
