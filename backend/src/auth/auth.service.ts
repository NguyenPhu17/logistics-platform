import {
  Injectable,
  InternalServerErrorException,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import {
  DEFAULT_ACCESS_EXPIRES_IN,
  DEFAULT_REFRESH_EXPIRES_IN,
  REDIS_ACCESS_BLACKLIST_PREFIX,
  REDIS_REFRESH_TOKEN_PREFIX,
  REDIS_SESSION_PREFIX,
} from './auth.constants';
import {
  AuthTokenContext,
  AuthTokens,
  AuthUser,
  JwtPayload,
  LoginResponse,
} from './auth.types';
import { LoginDto } from './dto/login.dto';

const AUTH_USER_SELECT = {
  id: true,
  email: true,
  fullName: true,
  role: true,
  branchId: true,
  branch: {
    select: {
      id: true,
      code: true,
      name: true,
    },
  },
} as const;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly redisService: RedisService,
  ) {}

  async login(dto: LoginDto): Promise<LoginResponse> {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        ...AUTH_USER_SELECT,
        passwordHash: true,
        isActive: true,
      },
    });

    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    if (!user.isActive) {
      throw new UnauthorizedException('User account is inactive');
    }

    const isPasswordValid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const authUser: AuthUser = {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      branchId: user.branchId,
      branch: user.branch,
    };

    const tokens = await this.issueTokenPair(authUser, randomUUID());
    return {
      ...tokens,
      user: authUser,
    };
  }

  async refresh(refreshToken: string): Promise<AuthTokens> {
    const refreshSecret = this.getRequiredConfig('JWT_REFRESH_SECRET');

    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(refreshToken, {
        secret: refreshSecret,
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    if (payload.type !== 'refresh' || !payload.sub || !payload.jti || !payload.sid) {
      throw new UnauthorizedException('Invalid refresh token payload');
    }

    const refreshKey = `${REDIS_REFRESH_TOKEN_PREFIX}${payload.jti}`;
    const redis = this.redisService.getClient();

    let storedUserId: string | null;
    try {
      storedUserId = await redis.get(refreshKey);
    } catch (error) {
      this.logAndThrowRedisError('verify refresh token', error);
    }

    if (!storedUserId || storedUserId !== payload.sub) {
      throw new UnauthorizedException('Refresh token has been revoked');
    }

    let deletedCount: number;
    try {
      deletedCount = await redis.del(refreshKey);
    } catch (error) {
      this.logAndThrowRedisError('rotate refresh token', error);
    }

    if (deletedCount !== 1) {
      throw new UnauthorizedException('Refresh token has already been used');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        ...AUTH_USER_SELECT,
        isActive: true,
      },
    });

    if (!user || !user.isActive) {
      await this.deleteSessionKeySafely(`${REDIS_SESSION_PREFIX}${payload.sid}`);
      throw new UnauthorizedException('User account is inactive or not found');
    }

    const authUser: AuthUser = {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      branchId: user.branchId,
      branch: user.branch,
    };

    return this.issueTokenPair(authUser, payload.sid);
  }

  async logout(
    user: AuthUser,
    authToken: AuthTokenContext,
    refreshToken?: string,
  ): Promise<{ message: string }> {
    const redis = this.redisService.getClient();
    const nowSeconds = Math.floor(Date.now() / 1000);
    const accessTtl = authToken.exp - nowSeconds;

    try {
      if (accessTtl > 0) {
        await redis.set(
          `${REDIS_ACCESS_BLACKLIST_PREFIX}${authToken.jti}`,
          '1',
          'EX',
          accessTtl,
        );
      }

      const sessionKey = `${REDIS_SESSION_PREFIX}${authToken.sid}`;
      const storedRefreshJti = await redis.get(sessionKey);
      if (storedRefreshJti) {
        await redis.del(`${REDIS_REFRESH_TOKEN_PREFIX}${storedRefreshJti}`);
        await redis.del(sessionKey);
      }
    } catch (error) {
      this.logAndThrowRedisError('revoke session on logout', error);
    }

    if (refreshToken) {
      await this.revokeExplicitRefreshToken(refreshToken, user.id);
    }

    return { message: 'Logged out successfully' };
  }

  async getMe(userId: string): Promise<AuthUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        ...AUTH_USER_SELECT,
        isActive: true,
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('User account is inactive or not found');
    }

    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      branchId: user.branchId,
      branch: user.branch,
    };
  }

  private async issueTokenPair(user: AuthUser, sid: string): Promise<AuthTokens> {
    const accessSecret = this.getRequiredConfig('JWT_ACCESS_SECRET');
    const refreshSecret = this.getRequiredConfig('JWT_REFRESH_SECRET');
    const accessExpiresIn = this.getExpiresIn(
      'JWT_ACCESS_EXPIRES_IN',
      DEFAULT_ACCESS_EXPIRES_IN,
    );
    const refreshExpiresIn = this.getExpiresIn(
      'JWT_REFRESH_EXPIRES_IN',
      DEFAULT_REFRESH_EXPIRES_IN,
    );

    const accessJti = randomUUID();
    const refreshJti = randomUUID();

    const basePayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      branchId: user.branchId,
      sid,
    };

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(
        { ...basePayload, jti: accessJti, type: 'access' as const },
        { secret: accessSecret, expiresIn: accessExpiresIn },
      ),
      this.jwtService.signAsync(
        { ...basePayload, jti: refreshJti, type: 'refresh' as const },
        { secret: refreshSecret, expiresIn: refreshExpiresIn },
      ),
    ]);

    const decodedRefresh = this.jwtService.decode<JwtPayload | null>(refreshToken);
    const nowSeconds = Math.floor(Date.now() / 1000);
    const refreshTtl =
      decodedRefresh && typeof decodedRefresh.exp === 'number'
        ? Math.max(decodedRefresh.exp - nowSeconds, 1)
        : 604800;

    try {
      const redis = this.redisService.getClient();
      await Promise.all([
        redis.set(`${REDIS_REFRESH_TOKEN_PREFIX}${refreshJti}`, user.id, 'EX', refreshTtl),
        redis.set(`${REDIS_SESSION_PREFIX}${sid}`, refreshJti, 'EX', refreshTtl),
      ]);
    } catch (error) {
      this.logAndThrowRedisError('store refresh token', error);
    }

    return { accessToken, refreshToken };
  }

  private async revokeExplicitRefreshToken(refreshToken: string, userId: string): Promise<void> {
    const refreshSecret = this.getRequiredConfig('JWT_REFRESH_SECRET');

    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(refreshToken, {
        secret: refreshSecret,
      });
    } catch {
      return;
    }

    if (payload.type !== 'refresh' || payload.sub !== userId || !payload.jti) {
      return;
    }

    try {
      const redis = this.redisService.getClient();
      await redis.del(`${REDIS_REFRESH_TOKEN_PREFIX}${payload.jti}`);
      if (payload.sid) {
        const sessionKey = `${REDIS_SESSION_PREFIX}${payload.sid}`;
        const activeJti = await redis.get(sessionKey);
        if (activeJti === payload.jti) {
          await redis.del(sessionKey);
        }
      }
    } catch (error) {
      this.logAndThrowRedisError('revoke explicit refresh token', error);
    }
  }

  private async deleteSessionKeySafely(sessionKey: string): Promise<void> {
    try {
      await this.redisService.getClient().del(sessionKey);
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Failed to clean up session key ${sessionKey}: ${errMsg}`);
    }
  }

  private getRequiredConfig(key: string): string {
    const value = this.configService.get<string>(key)?.trim();
    if (!value) {
      throw new InternalServerErrorException(`${key} is not configured`);
    }
    return value;
  }

  private getExpiresIn(key: string, fallback: string): JwtSignOptions['expiresIn'] {
    const raw = this.configService.get<string>(key)?.trim() || fallback;
    if (/^\d+$/.test(raw)) {
      return Number(raw);
    }
    return raw as JwtSignOptions['expiresIn'];
  }

  private logAndThrowRedisError(action: string, error: unknown): never {
    const errMsg = error instanceof Error ? error.message : String(error);
    this.logger.error(`Redis error while attempting to ${action}: ${errMsg}`);
    throw new ServiceUnavailableException('Authentication service unavailable');
  }
}
