import { OnModuleDestroy } from "@nestjs/common";
export interface BffSession {
    sessionId: string;
    accessToken: string;
    refreshToken: string | null;
    expiresAt: number;
    sessionDeadline: number;
}
export declare class SessionStore implements OnModuleDestroy {
    private readonly sessions;
    private readonly purgeTimer;
    constructor();
    onModuleDestroy(): void;
    create(accessToken: string, refreshToken: string | null, expiresAt: number, now?: number): BffSession;
    get(sessionId: string | null | undefined, now?: number): BffSession | null;
    update(sessionId: string, patch: Partial<Pick<BffSession, "accessToken" | "refreshToken" | "expiresAt">>): BffSession | null;
    delete(sessionId: string | null | undefined): void;
    private purge;
}
