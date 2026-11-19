import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { IdentityService } from './identity.service';
import { CurrentUserGuard } from './current-user.guard';
import { OwnershipGuard } from './ownership.guard';

/** Module d'authentification/authorisation de routine-ms. */
@Module({
  imports: [ConfigModule],
  providers: [IdentityService, CurrentUserGuard, OwnershipGuard],
  exports: [IdentityService, CurrentUserGuard, OwnershipGuard],
})
export class AuthModule {}
