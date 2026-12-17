/**
 * ADMIN — PERSONEL AUTH E-POSTA LİSTESİ
 *
 * Yalnızca Rehbermax yöneticisine, sales_reps kaydıyla tekil profiles/Auth
 * UID eşleşmesi doğrulanmış personelin e-posta adreslerini verir. Service
 * role hiçbir koşulda istemciye dönmez.
 */
import { createClient } from "@supabase/supabase-js";

declare const process: { env: Record<string, string | undefined> };

export const config = { path: "/api/admin-staff-emails" };

/** Sunucu fonksiyonları Realtime kullanmaz; Node 20'de WebSocket zorunluluğu olmasın. */
const serverRealtime = { transport: class {} as never };

const json = (body: unknown, status: number): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

export default async (req: Request): Promise<Response> => {
  if (req.method !== "GET") return json({ message: "Yalnızca GET." }, 405);

  const origin = req.headers.get("origin");
  if (origin) {
    let originUrl: URL;
    try {
      originUrl = new URL(origin);
    } catch {
      return json({ message: "İstek kaynağı doğrulanamadı." }, 403);
    }
    const local =
      originUrl.protocol === "http:" &&
      (originUrl.hostname === "localhost" || originUrl.hostname === "127.0.0.1");
    const rehbermax =
      originUrl.protocol === "https:" &&
      (originUrl.hostname === "rehbermax.net" || originUrl.hostname === "www.rehbermax.net");
    if (!local && !rehbermax) {
      return json({ message: "Bu işlem yalnızca Rehbermax yönetim panelinden yapılabilir." }, 403);
    }
  } else if (req.headers.get("sec-fetch-site") !== "same-origin") {
    // Tarayıcılar aynı-kaynaklı GET isteklerinde Origin başlığını göndermeyebilir.
    // Origin yoksa yalnız tarayıcının same-origin işareti ve aşağıdaki admin JWT
    // doğrulaması birlikte kabul edilir.
    return json({ message: "İstek kaynağı doğrulanamadı." }, 403);
  }

  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "";
  if (!serviceRole || !supabaseUrl || !anonKey) {
    return json({ message: "Sunucu Supabase yapılandırması eksik." }, 503);
  }

  const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!bearer) return json({ message: "Yönetici oturumu gerekli." }, 401);

  try {
    const authClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      realtime: serverRealtime,
    });
    const authenticated = await authClient.auth.getUser(bearer);
    if (authenticated.error || !authenticated.data.user) {
      return json({ message: "Oturum doğrulanamadı. Yeniden giriş yapın." }, 403);
    }

    const adminClient = createClient(supabaseUrl, serviceRole, {
      auth: { persistSession: false, autoRefreshToken: false },
      realtime: serverRealtime,
    });
    const adminProfile = await adminClient
      .from("profiles")
      .select("role")
      .eq("id", authenticated.data.user.id)
      .maybeSingle();
    if (adminProfile.error) return json({ message: "Yönetici yetkisi doğrulanamadı." }, 500);
    if (adminProfile.data?.role !== "admin") {
      return json({ message: "Bu işlem yalnızca yetkili yönetici tarafından yapılabilir." }, 403);
    }

    const [repRows, profileRows] = await Promise.all([
      adminClient.from("sales_reps").select("id"),
      adminClient
        .from("profiles")
        .select("id, sales_rep_id")
        .eq("role", "temsilci")
        .not("sales_rep_id", "is", null),
    ]);
    if (repRows.error || profileRows.error) {
      return json({ message: "Personel hesap bağlantıları okunamadı." }, 500);
    }

    const repIds = new Set(((repRows.data ?? []) as { id: string }[]).map((rep) => rep.id));
    const assignments = ((profileRows.data ?? []) as {
      id: string;
      sales_rep_id: string | null;
    }[]).filter((profile) => Boolean(profile.sales_rep_id && repIds.has(profile.sales_rep_id)));
    const assignmentCount = new Map<string, number>();
    for (const assignment of assignments) {
      const repId = assignment.sales_rep_id!;
      assignmentCount.set(repId, (assignmentCount.get(repId) ?? 0) + 1);
    }

    const uniqueAssignments = assignments.filter(
      (profile) => profile.sales_rep_id && assignmentCount.get(profile.sales_rep_id) === 1,
    );
    const resolved = await Promise.all(uniqueAssignments.map(async (profile) => {
      const repId = profile.sales_rep_id!;
      const authUser = await adminClient.auth.admin.getUserById(profile.id);
      const user = authUser.data?.user;
      if (authUser.error || !user || user.id !== profile.id || typeof user.email !== "string") {
        return null;
      }
      return { repId, email: user.email };
    }));

    return json({ staff: resolved.filter((row): row is { repId: string; email: string } => row !== null) }, 200);
  } catch {
    return json({ message: "Personel e-posta adresleri alınamadı." }, 500);
  }
};
