import { Request } from "express";

export interface DskPrincipal {
  id: string;
  email: string | null;
  emailVerifiedAt: string | null;
}

export interface DskAuthenticatedRequest extends Request {
  dskPrincipal: DskPrincipal;
}
