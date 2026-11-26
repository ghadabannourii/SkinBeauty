import { BffSession, SessionStore } from "./session-store";
export declare class AuthService {
    private readonly sessions;
    constructor(sessions: SessionStore);
    createSession(accessToken: string, refreshToken: string | null, expiresAt: number): BffSession;
    peekSession(sessionId: string | null | undefined): BffSession | null;
    deleteSession(sessionId: string | null | undefined): void;
    resolveSession(sessionId: string | null | undefined): Promise<BffSession | null>;
    revoke(session: BffSession | null): Promise<void>;
    private tryRefresh;
}
