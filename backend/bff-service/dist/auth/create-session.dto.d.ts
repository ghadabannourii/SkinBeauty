export interface CreateSessionDto {
    accessToken: string;
    refreshToken: string | null;
    expiresAt: number;
}
export declare function parseCreateSession(body: unknown): CreateSessionDto;
