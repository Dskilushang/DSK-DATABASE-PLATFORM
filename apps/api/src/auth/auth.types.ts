import { Request } from "express";

export type DskAuthProvider = "native" | "supabase";

export interface DskPrincipal {
  id: string;
  email: string | null;
  emailVerifiedAt: string | null;
  authProvider?: DskAuthProvider;
  sessionId?: string;
}

export interface DskAuthenticatedRequest extends Request {
  dskPrincipal: DskPrincipal;
}

export interface DskIdentitySummary {
  id: string;
  provider: string;
  email: string | null;
  emailVerifiedAt: string | null;
  createdAt: string;
}

export interface DskAuthSession {
  user: {
    id: string;
    email: string;
    emailVerifiedAt: string;
  };
  tokenType: "Bearer";
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  refreshTokenExpiresAt: string;
}
