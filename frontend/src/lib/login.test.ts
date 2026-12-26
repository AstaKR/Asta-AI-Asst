import { afterEach, expect, it, vi } from "vitest";
import { api } from "../api";

afterEach(() => vi.unstubAllGlobals());

it("recovers after a failed session request without sending credentials or reloading", async () => {
  const doc = { cookie: "" };
  vi.stubGlobal("document", doc);
  const fetch = vi.fn()
    .mockRejectedValueOnce(new TypeError("offline"))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockImplementationOnce(async () => {
      doc.cookie = "csrftoken=test";
      return Response.json({ detail: "ok" });
    })
    .mockResolvedValueOnce(Response.json({ username: "example" }));
  vi.stubGlobal("fetch", fetch);
  const submit = () => api.login("example", "test-only");
  await expect(submit()).rejects.toMatchObject({ status: 0 });
  await expect(submit()).rejects.toMatchObject({ status: 503 });
  await expect(submit()).resolves.toMatchObject({ username: "example" });
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    "/api/auth/csrf/", "/api/auth/csrf/", "/api/auth/csrf/", "/api/auth/login/",
  ]);
  expect(fetch.mock.calls[3][1].headers["X-CSRFToken"]).toBe("test");
});

it("does not accept an HTML fallback as a logged-in user", async () => {
  vi.stubGlobal("document", { cookie: "csrftoken=test" });
  vi.stubGlobal("fetch", vi.fn(async () => new Response("<html></html>")));
  await expect(api.login("example", "test-only")).rejects.toThrow("Unexpected response");
});

it("rejects an HTML fallback on app pages before it reaches the screen", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("<html></html>")));
  await expect(api.rooms()).rejects.toThrow("Unexpected response");
});

it("accepts a successful sign out without a response body", async () => {
  vi.stubGlobal("document", { cookie: "csrftoken=test" });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
  await expect(api.logout()).resolves.toBeUndefined();
});
