import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));

import resetStaffPassword from "../../netlify/functions/admin-reset-staff-password.mts";

const ADMIN_ID = "admin-uid";
const REP_ID = "rep-123";
const STAFF_UID = "staff-auth-uid";
const PASSWORD = "new-secure-password";

function query(result: unknown) {
  return {
    select() { return this; },
    eq() { return this; },
    maybeSingle() { return Promise.resolve(result); },
    then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
      return Promise.resolve(result).then(resolve, reject);
    },
  };
}

function mockClients({ role = "admin", linkedProfiles = [{ id: STAFF_UID, role: "temsilci" }] } = {}) {
  let profileReads = 0;
  const updateUserById = vi.fn(async () => ({ data: { user: { id: STAFF_UID } }, error: null }));
  const adminClient = {
    from: vi.fn((table: string) => ({
      select: () => {
        if (table === "profiles") {
          profileReads += 1;
          return query(profileReads === 1
            ? { data: { role }, error: null }
            : { data: linkedProfiles, error: null });
        }
        return query({ data: { id: REP_ID }, error: null });
      },
    })),
    auth: {
      admin: {
        getUserById: vi.fn(async (id: string) => ({ data: { user: { id } }, error: null })),
        updateUserById,
      },
    },
  };
  const authClient = { auth: { getUser: vi.fn(async () => ({ data: { user: { id: ADMIN_ID } }, error: null })) } };
  mocks.createClient.mockImplementation((_url: string, key: string) =>
    key === "service-key" ? adminClient : authClient,
  );
  return { adminClient, authClient, updateUserById };
}

function request({
  method = "POST",
  origin = "https://rehbermax.net",
  body = { repId: REP_ID, newPassword: PASSWORD, confirmPassword: PASSWORD },
  withToken = true,
}: {
  method?: string;
  origin?: string;
  body?: unknown;
  withToken?: boolean;
} = {}) {
  const headers = new Headers({ Origin: origin, "Content-Type": "application/json" });
  if (withToken) headers.set("Authorization", "Bearer valid-admin-token");
  return new Request("https://rehbermax.net/api/admin-reset-staff-password", {
    method,
    headers,
    ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("SUPABASE_URL", "https://project.supabase.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "anon-key");
});

describe("admin-reset-staff-password Netlify Function", () => {
  it("farklı kaynağı reddeder", async () => {
    const { updateUserById } = mockClients();
    const response = await resetStaffPassword(request({ origin: "https://baska-site.example" }));
    expect(response.status).toBe(403);
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it("admin olmayan oturumu reddeder ve Auth şifresine dokunmaz", async () => {
    const { updateUserById } = mockClients({ role: "temsilci" });
    const response = await resetStaffPassword(request());
    expect(response.status).toBe(403);
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it("tekil temsilci profili/Auth UID bağlantısı yoksa reddeder", async () => {
    const { updateUserById } = mockClients({ linkedProfiles: [] });
    const response = await resetStaffPassword(request());
    expect(response.status).toBe(409);
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it("doğrulanmış Auth UID için yalnızca şifreyi günceller ve açık şifreyi yanıtta döndürmez", async () => {
    const { adminClient, updateUserById } = mockClients();
    const response = await resetStaffPassword(request());
    expect(response.status).toBe(200);
    expect(adminClient.auth.admin.getUserById).toHaveBeenCalledWith(STAFF_UID);
    expect(updateUserById).toHaveBeenCalledWith(STAFF_UID, { password: PASSWORD });
    expect(await response.text()).not.toContain(PASSWORD);
  });
});
