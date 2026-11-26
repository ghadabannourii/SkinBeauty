import type { Request, Response } from "express";
import { AuthService } from "./auth.service";
export interface SessionResponse {
    authenticated: boolean;
    accessToken?: string;
    expiresAt?: number;
}
export declare class AuthController {
    private readonly auth;
    constructor(auth: AuthService);
    createSession(body: unknown, res: Response): void;
    getSession(req: Request, res: Response): Promise<SessionResponse>;
    logout(req: Request, res: Response): Promise<void>;
}
