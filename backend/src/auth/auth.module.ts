import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { BranchScopeGuard } from './guards/branch-scope.guard';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';

@Module({
  imports: [JwtModule.register({})],
  controllers: [AuthController],
  providers: [AuthService, JwtAuthGuard, RolesGuard, BranchScopeGuard],
  exports: [JwtModule, AuthService, JwtAuthGuard, RolesGuard, BranchScopeGuard],
})
export class AuthModule {}
