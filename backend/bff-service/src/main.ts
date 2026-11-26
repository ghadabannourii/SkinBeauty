import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  // Le navigateur (Vite :8083) envoie le cookie avec credentials: 'include'.
  const origins = (process.env.BFF_CORS_ORIGIN || "http://localhost:8083")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.enableCors({ origin: origins, credentials: true });
  const port = Number(process.env.PORT || 8084);
  await app.listen(port);
}

void bootstrap();
