import { Module } from "@nestjs/common";
import { AuthController } from "./auth/auth.controller";
import { AuthService } from "./auth/auth.service";
import { SessionStore } from "./auth/session-store";
import { HealthController } from "./health.controller";
import { ProxyController } from "./proxy/proxy.controller";

@Module({
  controllers: [AuthController, ProxyController, HealthController],
  providers: [AuthService, SessionStore],
})
export class AppModule {}
