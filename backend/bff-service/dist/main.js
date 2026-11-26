"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
require("reflect-metadata");
const core_1 = require("@nestjs/core");
const app_module_1 = require("./app.module");
async function bootstrap() {
    const app = await core_1.NestFactory.create(app_module_1.AppModule);
    const origins = (process.env.BFF_CORS_ORIGIN || "http://localhost:8083")
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean);
    app.enableCors({ origin: origins, credentials: true });
    const port = Number(process.env.PORT || 8084);
    await app.listen(port);
}
void bootstrap();
//# sourceMappingURL=main.js.map