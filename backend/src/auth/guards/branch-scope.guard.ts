import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { BRANCH_SCOPE_KEY } from '../auth.constants';
import { AuthenticatedRequest, BranchScopeOptions, BranchScopeSource } from '../auth.types';

const DEFAULT_SOURCES: BranchScopeSource[] = ['params', 'body', 'query'];
const DEFAULT_FIELD = 'branchId';

@Injectable()
export class BranchScopeGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const options = this.reflector.getAllAndOverride<BranchScopeOptions | undefined>(
      BRANCH_SCOPE_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!options) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;

    if (!user) {
      throw new UnauthorizedException('Authentication required');
    }

    if (user.role === UserRole.ADMIN) {
      return true;
    }

    if (!user.branchId) {
      throw new ForbiddenException('Non-admin account is missing branch assignment');
    }

    const sources = options.source
      ? Array.isArray(options.source)
        ? options.source
        : [options.source]
      : DEFAULT_SOURCES;
    const field = options.field ?? DEFAULT_FIELD;

    const extractedValues: unknown[] = [];
    for (const source of sources) {
      const container = request[source] as Record<string, unknown> | undefined;
      if (!container || typeof container !== 'object') {
        continue;
      }
      if (Object.prototype.hasOwnProperty.call(container, field)) {
        const value = container[field];
        if (value !== undefined && value !== null && value !== '') {
          extractedValues.push(value);
        }
      }
    }

    if (extractedValues.length === 0) {
      if (options.required) {
        throw new ForbiddenException('Branch scope is required');
      }
      return true;
    }

    for (const rawValue of extractedValues) {
      if (typeof rawValue !== 'string' || rawValue !== user.branchId) {
        throw new ForbiddenException('Access to this branch is forbidden');
      }
    }

    return true;
  }
}
