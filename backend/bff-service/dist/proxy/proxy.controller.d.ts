import type { Request, Response } from "express";
import { AuthService } from "../auth/auth.service";
export declare class ProxyController {
    private readonly auth;
    constructor(auth: AuthService);
    proxy(req: Request, res: Response): Promise<void>;
}
