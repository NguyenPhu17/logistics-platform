import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { AuthenticatedRequest, BranchScopeOptions } from '../auth.types';
import { BranchScopeGuard } from './branch-scope.guard';

const BRANCH_HN = '11111111-1111-1111-1111-111111111111';
const BRANCH_HCM = '22222222-2222-2222-2222-222222222222';

function createContext(request: Partial<AuthenticatedRequest>): ExecutionContext {
  return {
    getHandler: () => jest.fn(),
    getClass: () => class TestController {},
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe('BranchScopeGuard', () => {
  let guard: BranchScopeGuard;
  let reflector: Reflector;

  const setScopeOptions = (options: BranchScopeOptions | undefined) => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(options);
  };

  beforeEach(() => {
    reflector = new Reflector();
    guard = new BranchScopeGuard(reflector);
  });

  it('allows access when no @BranchScope metadata is configured', () => {
    setScopeOptions(undefined);
    expect(guard.canActivate(createContext({}))).toBe(true);
  });

  it('throws 401 Unauthorized if request has no user', () => {
    setScopeOptions({});
    expect(() => guard.canActivate(createContext({}))).toThrow(UnauthorizedException);
  });

  it('allows ADMIN to access any branch', () => {
    setScopeOptions({ source: ['params', 'query', 'body'], field: 'branchId', required: true });
    const ctx = createContext({
      user: {
        id: 'admin-1',
        email: 'admin@logistics.local',
        fullName: 'Admin',
        role: UserRole.ADMIN,
        branchId: null,
        branch: null,
      },
      params: { branchId: BRANCH_HCM },
    });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('allows non-ADMIN when branchId matches user.branchId', () => {
    setScopeOptions({ source: 'query', field: 'branchId' });
    const ctx = createContext({
      user: {
        id: 'mgr-hn',
        email: 'manager.hn@logistics.local',
        fullName: 'Manager HN',
        role: UserRole.WAREHOUSE_MANAGER,
        branchId: BRANCH_HN,
        branch: { id: BRANCH_HN, code: 'WH-HN-01', name: 'Kho HN' },
      },
      query: { branchId: BRANCH_HN },
    });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('rejects non-ADMIN accessing another branch with 403 Forbidden', () => {
    setScopeOptions({ source: ['params', 'query', 'body'], field: 'branchId' });
    const ctx = createContext({
      user: {
        id: 'disp-hn',
        email: 'dispatcher.hn@logistics.local',
        fullName: 'Dispatcher HN',
        role: UserRole.DISPATCHER,
        branchId: BRANCH_HN,
        branch: { id: BRANCH_HN, code: 'WH-HN-01', name: 'Kho HN' },
      },
      body: { branchId: BRANCH_HCM },
    });

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('rejects non-ADMIN missing branchId assignment with 403 Forbidden', () => {
    setScopeOptions({});
    const ctx = createContext({
      user: {
        id: 'orphan-user',
        email: 'orphan@logistics.local',
        fullName: 'Orphan',
        role: UserRole.WAREHOUSE_MANAGER,
        branchId: null,
        branch: null,
      },
      query: { branchId: BRANCH_HN },
    });

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('rejects non-ADMIN when required branchId is omitted with 403 Forbidden', () => {
    setScopeOptions({ source: 'params', field: 'branchId', required: true });
    const ctx = createContext({
      user: {
        id: 'mgr-hn',
        email: 'manager.hn@logistics.local',
        fullName: 'Manager HN',
        role: UserRole.WAREHOUSE_MANAGER,
        branchId: BRANCH_HN,
        branch: { id: BRANCH_HN, code: 'WH-HN-01', name: 'Kho HN' },
      },
      params: {},
    });

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('rejects non-ADMIN when query matches own branch but body specifies another branch', () => {
    setScopeOptions({ source: ['query', 'body'], field: 'branchId' });
    const ctx = createContext({
      user: {
        id: 'mgr-hn',
        email: 'manager.hn@logistics.local',
        fullName: 'Manager HN',
        role: UserRole.WAREHOUSE_MANAGER,
        branchId: BRANCH_HN,
        branch: { id: BRANCH_HN, code: 'WH-HN-01', name: 'Kho HN' },
      },
      query: { branchId: BRANCH_HN },
      body: { branchId: BRANCH_HCM },
    });

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });
});
