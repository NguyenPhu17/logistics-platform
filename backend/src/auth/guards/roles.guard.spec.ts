import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { AuthenticatedRequest } from '../auth.types';
import { RolesGuard } from './roles.guard';

function createContext(request: Partial<AuthenticatedRequest>): ExecutionContext {
  return {
    getHandler: () => jest.fn(),
    getClass: () => class TestController {},
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  let guard: RolesGuard;
  let reflector: Reflector;

  beforeEach(() => {
    reflector = new Reflector();
    guard = new RolesGuard(reflector);
  });

  it('allows access when no @Roles metadata is set', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);
    const ctx = createContext({});

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('allows ADMIN on @Roles(ADMIN) route', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue([UserRole.ADMIN]);
    const ctx = createContext({
      user: {
        id: 'u1',
        email: 'admin@logistics.local',
        fullName: 'Admin',
        role: UserRole.ADMIN,
        branchId: null,
        branch: null,
      },
    });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('rejects WAREHOUSE_MANAGER on @Roles(ADMIN) route with 403 Forbidden', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue([UserRole.ADMIN]);
    const ctx = createContext({
      user: {
        id: 'u2',
        email: 'manager.hn@logistics.local',
        fullName: 'Manager HN',
        role: UserRole.WAREHOUSE_MANAGER,
        branchId: 'b1',
        branch: { id: 'b1', code: 'WH-HN-01', name: 'Kho HN' },
      },
    });

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('rejects DISPATCHER on @Roles(ADMIN) route with 403 Forbidden', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue([UserRole.ADMIN]);
    const ctx = createContext({
      user: {
        id: 'u3',
        email: 'dispatcher.hn@logistics.local',
        fullName: 'Dispatcher HN',
        role: UserRole.DISPATCHER,
        branchId: 'b1',
        branch: { id: 'b1', code: 'WH-HN-01', name: 'Kho HN' },
      },
    });

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('throws 401 Unauthorized when user is missing on protected route', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue([UserRole.ADMIN]);
    const ctx = createContext({});

    expect(() => guard.canActivate(ctx)).toThrow(UnauthorizedException);
  });
});
