import type { Request } from "express";
export declare function readSessionCookie(req: Request): string | null;
export declare function sessionCookie(sessionId: string): string;
export declare function expiredCookie(): string;
