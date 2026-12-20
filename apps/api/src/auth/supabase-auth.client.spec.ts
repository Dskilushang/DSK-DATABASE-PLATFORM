import {
  AuthApiError,
  AuthRetryableFetchError,
  SupabaseClient,
} from "@supabase/supabase-js";
import { ConfigService } from "@nestjs/config";
import {
  createSupabaseAuthClient,
  SupabaseAuthClient,
} from "./supabase-auth.client";

function createConfig(values: Record<string, string | undefined>) {
  return {
    get: jest.fn((key: string) => values[key]),
  } as unknown as ConfigService;
}

describe("SupabaseAuthClient", () => {
  it("creates a stateless client from the configured public project credentials", () => {
    const config = createConfig({
      SUPABASE_URL: "https://project.example.supabase.co",
      SUPABASE_ANON_KEY: "public-anon-key",
    });

    const client = createSupabaseAuthClient(config);

    expect(client).not.toBeNull();
    expect(client?.auth).toBeDefined();
  });

  it("stays disabled when no Supabase credentials are configured", async () => {
    const auth = new SupabaseAuthClient(createConfig({}));

    expect(auth.isConfigured).toBe(false);
    await expect(auth.getAuthenticatedUser("token")).resolves.toBeNull();
  });

  it("uses the supplied access token to fetch the verified provider user", async () => {
    const getUser = jest.fn().mockResolvedValue({
      data: {
        user: {
          id: "11111111-2222-4333-8444-555555555555",
          email: "person@example.test",
          email_confirmed_at: "2026-12-17T12:30:00.000Z",
        },
      },
      error: null,
    });
    const supabaseClient = {
      auth: { getUser },
    } as unknown as SupabaseClient;
    const auth = new SupabaseAuthClient(createConfig({}), supabaseClient);

    await expect(auth.getAuthenticatedUser("access-token")).resolves.toEqual({
      id: "11111111-2222-4333-8444-555555555555",
      email: "person@example.test",
      email_confirmed_at: "2026-12-17T12:30:00.000Z",
    });
    expect(getUser).toHaveBeenCalledWith("access-token");
  });

  it("maps a Supabase invalid-token response to an unauthenticated result", async () => {
    const getUser = jest.fn().mockResolvedValue({
      data: { user: null },
      error: new AuthApiError("Invalid token", 401, "bad_jwt"),
    });
    const auth = new SupabaseAuthClient(createConfig({}), {
      auth: { getUser },
    } as unknown as SupabaseClient);

    await expect(
      auth.getAuthenticatedUser("invalid-token"),
    ).resolves.toBeNull();
  });

  it("preserves provider availability errors for the API to report as unavailable", async () => {
    const providerError = new AuthRetryableFetchError(
      "Service temporarily unavailable",
      503,
    );
    const getUser = jest.fn().mockResolvedValue({
      data: { user: null },
      error: providerError,
    });
    const auth = new SupabaseAuthClient(createConfig({}), {
      auth: { getUser },
    } as unknown as SupabaseClient);

    await expect(auth.getAuthenticatedUser("access-token")).rejects.toBe(
      providerError,
    );
  });
});
