import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthUser } from "../types/api";
import { ApiError, apiRequest, authStorage, friendlyErrorMessage } from "./client";

const API = "https://api.example.test/api/v1";
const user = { id: "u" } as AuthUser;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status });

const fetchMock = vi.fn();
const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error("expected a rejection");
    },
    (error: unknown) => error,
  );

beforeEach(() => {
  localStorage.clear();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("VITE_API_BASE_URL", API);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("apiRequest errors", () => {
  it("shows the API address and the original error when fetch fails", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const error = await failure(
      apiRequest("/auth/login?q=secret", {
        method: "POST",
        body: { password: "hunter2" },
        auth: false,
      }),
    );
    expect(error).toMatchObject({ status: 0 });
    expect(friendlyErrorMessage(error)).toContain(API);
    expect(friendlyErrorMessage(error)).toContain("Failed to fetch");
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).toContain("/auth/login");
    expect(logged).not.toMatch(/secret|hunter2/);
  });

  it("reports a missing API address as such, without sending a request", async () => {
    vi.stubEnv("VITE_API_BASE_URL", "");
    vi.stubEnv("DEV", false);
    const error = await failure(apiRequest("/auth/login", { auth: false }));
    expect(friendlyErrorMessage(error)).toContain("VITE_API_BASE_URL");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps the server message for wrong credentials", async () => {
    fetchMock.mockResolvedValue(json(401, { message: "Invalid credentials" }));
    const error = await failure(apiRequest("/auth/login", { auth: false }));
    expect((error as ApiError).status).toBe(401);
    expect(friendlyErrorMessage(error)).toBe("Invalid credentials");
  });

  it("keeps the session when the refresh cannot reach the API", async () => {
    authStorage.setSession("old", "refresh", user);
    fetchMock
      .mockResolvedValueOnce(json(401, {}))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await failure(apiRequest("/auth/me"))).toMatchObject({ status: 0 });
    expect(authStorage.getRefreshToken()).toBe("refresh");
  });

  it("clears the session when the API rejects the refresh token", async () => {
    authStorage.setSession("old", "refresh", user);
    fetchMock.mockImplementation(async () => json(401, {}));
    expect(await failure(apiRequest("/auth/me"))).toMatchObject({ status: 401 });
    expect(authStorage.getRefreshToken()).toBeNull();
  });
});
