import { SetMetadata } from '@nestjs/common';
import { BRANCH_SCOPE_KEY } from '../auth.constants';
import { BranchScopeOptions } from '../auth.types';

export const BranchScope = (options: BranchScopeOptions = {}) =>
  SetMetadata(BRANCH_SCOPE_KEY, options);
