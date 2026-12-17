import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));

import getStaffEmails from "../../netlify/functions/admin-staff-emails.mts";

const ADMIN_ID = "admin-uid";
const REP_ID = "rep-123";
const STAFF_UID = "staff-auth-uid";

function query(result: unknown) {
  return {
    select() { return this; },
    eq() { return this; },
    not() { return this; },
    maybeSingle() { return Promise.resolve(result); },
    then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
      return Promise.resolve(result).then(resolve, reject);
    },
  };
}

function mockClients(role = "admin") {
  let profileReads = 0;
  const adminClient = {
    from: vi.fn((table: string) => ({
      select: () => {
        if (table === "profiles") {
          profileReads += 1;
          return query(profileReads === 1
            ? { data: { role }, error: null }
            : { data: [{ id: STAFF_UID, sales_rep_id: REP_ID }], error: null });
        }
        return query({ data: [{ id: REP_ID }], error: null });
      },
    })),
    auth: {
      admin: {
        getUserById: vi.fn(async (id: string) => ({
          data: { user: { id, email: "esat@example.test" } }, error: null,
        })),
      },
    },
  };
  const authClient = {
    auth: { getUser: vi.fn(async () => ({ data: { user: { id: ADMIN_ID } }, error: null })) },
  };
  mocks.createClient.mockImplementation((_url: string, key: string) =>
    key === "service-key" ? adminClient : authClient,
  );
  return { adminClient };
}

function request(origin: string | null = "https://rehbermax.net", secFetchSite?: string) {
  const headers = new Headers({ Authorization: "Bearer valid-admin-token" });
  if (origin) headers.set("Origin", origin);
  if (secFetchSite) headers.set("Sec-Fetch-Site", secFetchSite);
  return new Request("https://rehbermax.net/api/admin-staff-emails", { method: "GET", headers });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("SUPABASE_URL", "https://project.supabase.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "anon-key");
});

describe("admin-staff-emails Netlify Function", () => {
  it("farklı kaynağı reddeder", async () => {
    const response = await getStaffEmails(request("https://baska-site.example"));
    expect(response.status).toBe(403);
  });

  it("Origin olmayan aynı-kaynaklı tarayıcı isteğine izin verir", async () => {
    mockClients();
    const response = await getStaffEmails(request(null, "same-origin"));
    expect(response.status).toBe(200);
  });

  it("Origin ve same-origin tarayıcı işareti olmayan isteği reddeder", async () => {
    const response = await getStaffEmails(request(null));
    expect(response.status).toBe(403);
  });

  it("admin olmayan oturumu reddeder", async () => {
    mockClients("temsilci");
    const response = await getStaffEmails(request());
    expect(response.status).toBe(403);
  });

  it("Auth e-postasını yalnızca doğrulanmış personel eşleşmesi için döndürür", async () => {
    const { adminClient } = mockClients();
    const response = await getStaffEmails(request());
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(JSON.parse(body)).toEqual({ staff: [{ repId: REP_ID, email: "esat@example.test" }] });
    expect(adminClient.auth.admin.getUserById).toHaveBeenCalledWith(STAFF_UID);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(body).not.toContain("service-key");
  });
});
