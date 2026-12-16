import { createErrorResponse } from "@/lib/api/errorResponse";

export interface SupabaseIdentity {
  id: string;
  email: string | null;
  emailVerified: boolean;
}

type SupabaseUserResponse = {
  id?: unknown;
  email?: unknown;
  email_confirmed_at?: unknown;
  confirmed_at?: unknown;
};

function getSupabaseConfig(): { url: string; publishableKey: string } | null {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  const publishableKey = (
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    ""
  ).trim();
  if (!url || !publishableKey) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1") {
      return null;
    }
    return { url: parsed.origin, publishableKey };
  } catch {
    return null;
  }
}

/**
 * Verify a Supabase access token against the Auth server.
 * Never trust user IDs, roles, or user_metadata supplied by the browser.
 * This intentionally uses the Auth /user endpoint rather than decoding an
 * unverified JWT or relying on a locally cached session object.
 */
export async function resolveSupabaseIdentity(request: Request): Promise<
  | { ok: true; identity: SupabaseIdentity }
  | { ok: false; response: Response }
> {
  const config = getSupabaseConfig();
  if (!config) {
    return {
      ok: false,
      response: createErrorResponse({
        status: 503,
        message: "Supabase Auth is not configured on the server",
        type: "server_error",
      }),
    };
  }

  const authorization = request.headers.get("authorization") || "";
  const match = /^Bearer\s+([^\s]+)$/i.exec(authorization);
  if (!match) {
    return {
      ok: false,
      response: createErrorResponse({
        status: 401,
        message: "A Supabase access token is required",
      }),
    };
  }

  try {
    const response = await fetch(`${config.url}/auth/v1/user`, {
      method: "GET",
      headers: {
        apikey: config.publishableKey,
        Authorization: `Bearer ${match[1]}`,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        response: createErrorResponse({ status: 401, message: "Supabase access token is invalid or expired" }),
      };
    }
    if (!response.ok) {
      return {
        ok: false,
        response: createErrorResponse({
          status: 503,
          message: "Supabase Auth could not verify the current user",
          type: "server_error",
        }),
      };
    }
    const user = (await response.json()) as SupabaseUserResponse;
    if (typeof user.id !== "string" || !user.id.trim()) {
      return {
        ok: false,
        response: createErrorResponse({ status: 401, message: "Supabase returned an invalid user identity" }),
      };
    }
    return {
      ok: true,
      identity: {
        id: user.id,
        email: typeof user.email === "string" ? user.email : null,
        emailVerified: Boolean(user.email_confirmed_at || user.confirmed_at),
      },
    };
  } catch {
    return {
      ok: false,
      response: createErrorResponse({
        status: 503,
        message: "Supabase Auth is temporarily unavailable",
        type: "server_error",
      }),
    };
  }
}
