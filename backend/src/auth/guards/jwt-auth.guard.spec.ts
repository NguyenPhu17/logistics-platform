import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { REDIS_ACCESS_BLACKLIST_PREFIX } from '../auth.constants';
import { AuthenticatedRequest } from '../auth.types';
import { JwtAuthGuard } from './jwt-auth.guard';

const ACCESS_SECRET = 'test-access-secret-key-for-guard-spec';
const REFRESH_SECRET = 'test-refresh-secret-key-for-guard-spec';

function createContext(request: Partial<AuthenticatedRequest>): ExecutionContext {
  return {
    getHandler: () => jest.fn(),
    getClass: () => class TestController {},
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe('JwtAuthGuard', () => {
  let guard: JwtAuthGuard;
  let reflector: Reflector;
  let jwtService: JwtService;
  let prisma: { user: { findUnique: jest.Mock } };
  let redisGet: jest.Mock;

  const activeUser = {
    id: '22222222-2222-2222-2222-222222222222',
    email: 'admin@logistics.local',
    fullName: 'Admin',
    role: UserRole.ADMIN,
    branchId: null,
    branch: null,
    isActive: true,
  };

  beforeEach(() => {
    reflector = new Reflector();
    jwtService = new JwtService();
    prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue(activeUser),
      },
    };
    redisGet = jest.fn().mockResolvedValue(null);

    const configService = {
      get: jest.fn((key: string) => (key === 'JWT_ACCESS_SECRET' ? ACCESS_SECRET : undefined)),
    } as unknown as ConfigService;

    const redisService = {
      getClient: () => ({ get: redisGet }),
    } as unknown as RedisService;

    guard = new JwtAuthGuard(
      reflector,
      jwtService,
      configService,
      prisma as unknown as PrismaService,
      redisService,
    );
  });

  it('allows requests to @Public() endpoints without authorization header', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(true);
    const ctx = createContext({ headers: {} });

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
  });

  it('rejects requests without Bearer token (401)', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    const ctx = createContext({ headers: {} });

    await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
  });

  it('rejects blacklisted access token after logout (401)', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    const token = await jwtService.signAsync(
      {
        sub: activeUser.id,
        email: activeUser.email,
        role: activeUser.role,
        branchId: null,
        jti: 'revoked-jti',
        sid: 'session-1',
        type: 'access',
      },
      { secret: ACCESS_SECRET, expiresIn: '15m' },
    );
    redisGet.mockImplementation(async (key: string) =>
      key === `${REDIS_ACCESS_BLACKLIST_PREFIX}revoked-jti` ? '1' : null,
    );

    const ctx = createContext({
      headers: { authorization: `Bearer ${token}` },
    });

    await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
  });

  it('rejects refresh token used in place of access token (401)', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    const token = await jwtService.signAsync(
      {
        sub: activeUser.id,
        email: activeUser.email,
        role: activeUser.role,
        branchId: null,
        jti: 'jti-1',
        sid: 'session-1',
        type: 'refresh',
      },
      { secret: ACCESS_SECRET, expiresIn: '15m' },
    );

    const ctx = createContext({
      headers: { authorization: `Bearer ${token}` },
    });

    await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
  });

  it('rejects token signed with wrong secret (401)', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    const token = await jwtService.signAsync(
      {
        sub: activeUser.id,
        email: activeUser.email,
        role: activeUser.role,
        branchId: null,
        jti: 'jti-1',
        sid: 'session-1',
        type: 'access',
      },
      { secret: REFRESH_SECRET, expiresIn: '15m' },
    );

    const ctx = createContext({
      headers: { authorization: `Bearer ${token}` },
    });

    await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
  });

  it('rejects inactive user even when token signature is valid (401)', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    prisma.user.findUnique.mockResolvedValue({ ...activeUser, isActive: false });
    const token = await jwtService.signAsync(
      {
        sub: activeUser.id,
        email: activeUser.email,
        role: activeUser.role,
        branchId: null,
        jti: 'jti-1',
        sid: 'session-1',
        type: 'access',
      },
      { secret: ACCESS_SECRET, expiresIn: '15m' },
    );

    const ctx = createContext({
      headers: { authorization: `Bearer ${token}` },
    });

    await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
  });

  it('attaches sanitized user and authToken context on valid access token', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    const token = await jwtService.signAsync(
      {
        sub: activeUser.id,
        email: activeUser.email,
        role: activeUser.role,
        branchId: null,
        jti: 'valid-jti',
        sid: 'session-1',
        type: 'access',
      },
      { secret: ACCESS_SECRET, expiresIn: '15m' },
    );

    const request: Partial<AuthenticatedRequest> = {
      headers: { authorization: `Bearer ${token}` },
    };
    const ctx = createContext(request);

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(request.user).toEqual({
      id: activeUser.id,
      email: activeUser.email,
      fullName: activeUser.fullName,
      role: activeUser.role,
      branchId: null,
      branch: null,
    });
    expect(request.authToken?.jti).toBe('valid-jti');
    expect(request.authToken?.sid).toBe('session-1');
  });
});
