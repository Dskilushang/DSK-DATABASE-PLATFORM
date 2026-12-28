import {
  AuthApiError,
  createClient,
  SupabaseClient,
} from "@supabase/supabase-js";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { SUPABASE_AUTH_CLIENT } from "./auth.constants";

export const AUTH_DISABLED_MESSAGE =
  "Supabase Auth is not configured; set SUPABASE_URL and SUPABASE_ANON_KEY";

const INVALID_ACCESS_TOKEN_CODES = new Set([
  "bad_jwt",
  "session_expired",
  "session_not_found",
  "user_banned",
  "user_not_found",
]);

export interface SupabaseAuthenticatedUser {
  id: string;
  email: string | null;
  email_confirmed_at: string | null;
}

export type SupabaseUserLookup = (
  accessToken: string,
) => Promise<SupabaseAuthenticatedUser | null>;

export function createSupabaseAuthClient(
  config: ConfigService,
): SupabaseClient | null {
  const url = config.get<string>("SUPABASE_URL");
  const anonKey = config.get<string>("SUPABASE_ANON_KEY");
  if (!url || !anonKey) return null;

  return createClient(url, anonKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });
}

@Injectable()
export class SupabaseAuthClient {
  private readonly lookupUser: SupabaseUserLookup | null;

  constructor(
    @Inject(ConfigService) config: ConfigService,
    @Optional()
    @Inject(SUPABASE_AUTH_CLIENT)
    client?: SupabaseClient | null,
  ) {
    const configuredClient =
      client === undefined ? createSupabaseAuthClient(config) : client;
    this.lookupUser = configuredClient
      ? async (accessToken: string) => {
          const { data, error } =
            await configuredClient.auth.getUser(accessToken);
          if (error) {
            if (
              error instanceof AuthApiError &&
              INVALID_ACCESS_TOKEN_CODES.has(error.code ?? "")
            ) {
              return null;
            }
            throw error;
          }
          if (!data.user) return null;

          return {
            id: data.user.id,
            email: data.user.email ?? null,
            email_confirmed_at: data.user.email_confirmed_at ?? null,
          };
        }
      : null;
  }

  get isConfigured(): boolean {
    return this.lookupUser !== null;
  }

  async getAuthenticatedUser(
    accessToken: string,
  ): Promise<SupabaseAuthenticatedUser | null> {
    return this.lookupUser ? this.lookupUser(accessToken) : null;
  }
}
