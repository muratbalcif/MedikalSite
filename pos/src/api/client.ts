import type { ApiErrorBody, AuthTokensResponse, AuthUser } from "../types/api";
import {
  ApiError,
  configurePosHttp,
  friendlyErrorMessage,
  type PosRequestOptions,
} from "./http";

export { ApiError, configurePosHttp, friendlyErrorMessage };

const ACCESS_KEY = "fs_pos_access";
const REFRESH_KEY = "fs_pos_refresh";
const USER_KEY = "fs_pos_user";

export const authStorage = {
  getAccessToken(): string | null {
    return localStorage.getItem(ACCESS_KEY);
  },
  getRefreshToken(): string | null {
    return localStorage.getItem(REFRESH_KEY);
  },
  getUser(): AuthUser | null {
    const raw = localStorage.getItem(USER_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as AuthUser;
    } catch {
      return null;
    }
  },
  setSession(accessToken: string, refreshToken: string, user: AuthUser) {
    localStorage.setItem(ACCESS_KEY, accessToken);
    localStorage.setItem(REFRESH_KEY, refreshToken);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  },
  clear() {
    localStorage.removeItem(ACCESS_KEY);
    localStorage.removeItem(REFRESH_KEY);
    localStorage.removeItem(USER_KEY);
  },
};

export function apiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL?.trim();
  const base =
    configured ||
    (import.meta.env.DEV ? "http://localhost:3000/api/v1" : "");
  if (!base) {
    throw new Error("Bu kurulumda API adresi tanımlı değil (VITE_API_BASE_URL).");
  }
  return base.replace(/\/$/, "");
}

/** fetch() rejected: offline, DNS, TLS or CORS. The browser does not say which. */
function networkError(method: string, path: string, cause: unknown): ApiError {
  const base = apiBaseUrl();
  const detail = cause instanceof Error ? cause.message : String(cause);
  // No query string or body: they can hold customer data or a password.
  console.error(`API isteği gönderilemedi: ${method} ${base}${path.split("?")[0]}`, cause);
  return new ApiError(
    0,
    `API'ye ulaşılamadı: ${base} (${detail}). İnternet bağlantısını ve API'nin bu uygulamaya izin verdiğini (CORS) kontrol edin.`,
    null,
  );
}

let refreshPromise: Promise<boolean> | null = null;

async function tryRefresh(): Promise<boolean> {
  const refreshToken = authStorage.getRefreshToken();
  if (!refreshToken) return false;
  const url = `${apiBaseUrl()}/auth/refresh`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ refreshToken }),
    });
  } catch (error) {
    // The session may still be valid: keep it and report the connection problem.
    throw networkError("POST", "/auth/refresh", error);
  }
  try {
    if (!response.ok) {
      authStorage.clear();
      return false;
    }
    const data = (await response.json()) as AuthTokensResponse;
    authStorage.setSession(data.accessToken, data.refreshToken, data.user);
    return true;
  } catch {
    authStorage.clear();
    return false;
  }
}

function refreshOnce(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = tryRefresh().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

function parseErrorMessage(status: number, body: ApiErrorBody | null): string {
  const raw = body?.message;
  const msg = Array.isArray(raw) ? raw.join(", ") : raw;
  if (msg && typeof msg === "string") return msg;
  if (status === 401) return "Oturum süresi doldu. Tekrar giriş yapın.";
  if (status === 403) return "Bu işlem için yetkiniz bulunmuyor.";
  return `İstek başarısız (${status})`;
}

/** Default HTTP client for the Tauri / Vite POS shell. */
export async function apiRequest<T>(
  path: string,
  options: PosRequestOptions = {},
): Promise<T> {
  const { method = "GET", body, auth = true, signal, headers: extra } = options;
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...extra,
  };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (auth) {
    const token = authStorage.getAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const url = `${apiBaseUrl()}${path}`;
  const doFetch = () =>
    fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });

  let response: Response;
  try {
    response = await doFetch();
  } catch (error) {
    throw networkError(method, path, error);
  }

  if (response.status === 401 && auth) {
    const refreshed = await refreshOnce();
    if (refreshed) {
      const token = authStorage.getAccessToken();
      if (token) headers.Authorization = `Bearer ${token}`;
      try {
        response = await doFetch();
      } catch (error) {
        throw networkError(method, path, error);
      }
    }
  }

  if (!response.ok) {
    let bodyJson: ApiErrorBody | null = null;
    try {
      bodyJson = (await response.json()) as ApiErrorBody;
    } catch {
      bodyJson = null;
    }
    throw new ApiError(
      response.status,
      parseErrorMessage(response.status, bodyJson),
      bodyJson,
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

/** Call once at Tauri/Vite boot so POS API modules use this client. */
export function installDefaultPosHttp(): void {
  configurePosHttp(apiRequest);
}
