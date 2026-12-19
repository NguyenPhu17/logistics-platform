import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import {
  REDIS_ACCESS_BLACKLIST_PREFIX,
  REDIS_REFRESH_TOKEN_PREFIX,
  REDIS_SESSION_PREFIX,
} from './auth.constants';
import { AuthService } from './auth.service';
import { JwtPayload } from './auth.types';

const TEST_ENV: Record<string, string> = {
  JWT_ACCESS_SECRET: 'test-access-secret-key-for-unit-tests-only',
  JWT_REFRESH_SECRET: 'test-refresh-secret-key-for-unit-tests-only',
  JWT_ACCESS_EXPIRES_IN: '15m',
  JWT_REFRESH_EXPIRES_IN: '7d',
};

function createInMemoryRedisMock() {
  const store = new Map<string, string>();
  return {
    store,
    client: {
      get: jest.fn(async (key: string) => store.get(key) ?? null),
      set: jest.fn(async (key: string, value: string) => {
        store.set(key, value);
        return 'OK';
      }),
      del: jest.fn(async (key: string) => {
        const existed = store.delete(key);
        return existed ? 1 : 0;
      }),
    },
  };
}

describe('AuthService', () => {
  let service: AuthService;
  let jwtService: JwtService;
  let prisma: { user: { findUnique: jest.Mock } };
  let redisMock: ReturnType<typeof createInMemoryRedisMock>;

  const sampleBranch = {
    id: '11111111-1111-1111-1111-111111111111',
    code: 'WH-HN-01',
    name: 'Kho Tổng Hà Nội',
  };

  let passwordHash: string;

  beforeAll(async () => {
    passwordHash = await bcrypt.hash('ValidPass123!', 4);
  });

  beforeEach(async () => {
    redisMock = createInMemoryRedisMock();
    prisma = {
      user: {
        findUnique: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        JwtService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => TEST_ENV[key]),
          },
        },
        {
          provide: RedisService,
          useValue: {
            getClient: () => redisMock.client,
          },
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
    jwtService = module.get<JwtService>(JwtService);
  });

  it('logs in successfully, returns tokens and safe user, and stores refresh session in Redis', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: '22222222-2222-2222-2222-222222222222',
      email: 'manager.hn@logistics.local',
      fullName: 'Quản lý kho HN',
      role: UserRole.WAREHOUSE_MANAGER,
      branchId: sampleBranch.id,
      branch: sampleBranch,
      isActive: true,
      passwordHash,
    });

    const result = await service.login({
      email: 'Manager.HN@logistics.local ',
      password: 'ValidPass123!',
    });

    expect(result.accessToken).toBeDefined();
    expect(result.refreshToken).toBeDefined();
    expect(result.user).toEqual({
      id: '22222222-2222-2222-2222-222222222222',
      email: 'manager.hn@logistics.local',
      fullName: 'Quản lý kho HN',
      role: UserRole.WAREHOUSE_MANAGER,
      branchId: sampleBranch.id,
      branch: sampleBranch,
    });
    expect((result.user as unknown as Record<string, unknown>).passwordHash).toBeUndefined();

    const accessPayload = jwtService.verify<JwtPayload>(result.accessToken, {
      secret: TEST_ENV.JWT_ACCESS_SECRET,
    });
    const refreshPayload = jwtService.verify<JwtPayload>(result.refreshToken, {
      secret: TEST_ENV.JWT_REFRESH_SECRET,
    });

    expect(accessPayload.type).toBe('access');
    expect(refreshPayload.type).toBe('refresh');
    expect(accessPayload.sid).toBe(refreshPayload.sid);
    expect(redisMock.store.get(`${REDIS_REFRESH_TOKEN_PREFIX}${refreshPayload.jti}`)).toBe(
      result.user.id,
    );
    expect(redisMock.store.get(`${REDIS_SESSION_PREFIX}${refreshPayload.sid}`)).toBe(
      refreshPayload.jti,
    );
  });

  it('rejects login with wrong password (401)', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: '22222222-2222-2222-2222-222222222222',
      email: 'manager.hn@logistics.local',
      fullName: 'Quản lý kho HN',
      role: UserRole.WAREHOUSE_MANAGER,
      branchId: sampleBranch.id,
      branch: sampleBranch,
      isActive: true,
      passwordHash,
    });

    await expect(
      service.login({
        email: 'manager.hn@logistics.local',
        password: 'WrongPassword!',
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('rejects login for inactive user (401)', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: '22222222-2222-2222-2222-222222222222',
      email: 'locked@logistics.local',
      fullName: 'Locked User',
      role: UserRole.DISPATCHER,
      branchId: sampleBranch.id,
      branch: sampleBranch,
      isActive: false,
      passwordHash,
    });

    await expect(
      service.login({
        email: 'locked@logistics.local',
        password: 'ValidPass123!',
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('rotates refresh token on refresh and rejects reusing the old refresh token', async () => {
    const dbUser = {
      id: '22222222-2222-2222-2222-222222222222',
      email: 'manager.hn@logistics.local',
      fullName: 'Quản lý kho HN',
      role: UserRole.WAREHOUSE_MANAGER,
      branchId: sampleBranch.id,
      branch: sampleBranch,
      isActive: true,
      passwordHash,
    };
    prisma.user.findUnique.mockResolvedValue(dbUser);

    const loginResult = await service.login({
      email: dbUser.email,
      password: 'ValidPass123!',
    });

    const refreshed = await service.refresh(loginResult.refreshToken);
    expect(refreshed.accessToken).toBeDefined();
    expect(refreshed.refreshToken).toBeDefined();
    expect(refreshed.refreshToken).not.toBe(loginResult.refreshToken);

    await expect(service.refresh(loginResult.refreshToken)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('blacklists access token and revokes session refresh token on logout', async () => {
    const dbUser = {
      id: '22222222-2222-2222-2222-222222222222',
      email: 'manager.hn@logistics.local',
      fullName: 'Quản lý kho HN',
      role: UserRole.WAREHOUSE_MANAGER,
      branchId: sampleBranch.id,
      branch: sampleBranch,
      isActive: true,
      passwordHash,
    };
    prisma.user.findUnique.mockResolvedValue(dbUser);

    const loginResult = await service.login({
      email: dbUser.email,
      password: 'ValidPass123!',
    });
    const accessPayload = jwtService.verify<JwtPayload>(loginResult.accessToken, {
      secret: TEST_ENV.JWT_ACCESS_SECRET,
    });

    const logoutResult = await service.logout(loginResult.user, {
      token: loginResult.accessToken,
      jti: accessPayload.jti,
      sid: accessPayload.sid,
      exp: accessPayload.exp!,
    });

    expect(logoutResult).toEqual({ message: 'Logged out successfully' });
    expect(redisMock.store.get(`${REDIS_ACCESS_BLACKLIST_PREFIX}${accessPayload.jti}`)).toBe('1');
    await expect(service.refresh(loginResult.refreshToken)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects refresh when token type is access instead of refresh', async () => {
    const dbUser = {
      id: '22222222-2222-2222-2222-222222222222',
      email: 'manager.hn@logistics.local',
      fullName: 'Quản lý kho HN',
      role: UserRole.WAREHOUSE_MANAGER,
      branchId: sampleBranch.id,
      branch: sampleBranch,
      isActive: true,
      passwordHash,
    };
    prisma.user.findUnique.mockResolvedValue(dbUser);

    const loginResult = await service.login({
      email: dbUser.email,
      password: 'ValidPass123!',
    });

    await expect(service.refresh(loginResult.accessToken)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects refresh when user becomes inactive', async () => {
    const dbUser = {
      id: '22222222-2222-2222-2222-222222222222',
      email: 'manager.hn@logistics.local',
      fullName: 'Quản lý kho HN',
      role: UserRole.WAREHOUSE_MANAGER,
      branchId: sampleBranch.id,
      branch: sampleBranch,
      isActive: true,
      passwordHash,
    };
    prisma.user.findUnique.mockResolvedValueOnce(dbUser);
    const loginResult = await service.login({
      email: dbUser.email,
      password: 'ValidPass123!',
    });

    prisma.user.findUnique.mockResolvedValueOnce({ ...dbUser, isActive: false });
    await expect(service.refresh(loginResult.refreshToken)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('returns user profile without passwordHash in getMe', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: '22222222-2222-2222-2222-222222222222',
      email: 'manager.hn@logistics.local',
      fullName: 'Quản lý kho HN',
      role: UserRole.WAREHOUSE_MANAGER,
      branchId: sampleBranch.id,
      branch: sampleBranch,
      isActive: true,
    });

    const profile = await service.getMe('22222222-2222-2222-2222-222222222222');
    expect(profile).toEqual({
      id: '22222222-2222-2222-2222-222222222222',
      email: 'manager.hn@logistics.local',
      fullName: 'Quản lý kho HN',
      role: UserRole.WAREHOUSE_MANAGER,
      branchId: sampleBranch.id,
      branch: sampleBranch,
    });
  });
});
