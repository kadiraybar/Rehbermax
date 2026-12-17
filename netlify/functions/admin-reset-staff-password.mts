/**
 * ADMIN — PERSONEL ŞİFRESİ SIFIRLAMA
 *
 * Service role yalnız bu sunucu fonksiyonunda bulunur. Her istekte Auth
 * oturumu ve profiles.role doğrulanır; hedef sales_reps kaydının tek bir
 * profiles.sales_rep_id bağlantısı ve karşılık gelen Auth kullanıcısı aranır.
 * Personel/profil/satış tablolarına yazılmaz.
 */
import { createClient } from "@supabase/supabase-js";

declare const process: { env: Record<string, string | undefined> };

export const config = { path: "/api/admin-reset-staff-password" };

/** Sunucu fonksiyonları Realtime kullanmaz; Node 20'de WebSocket zorunluluğu olmasın. */
const serverRealtime = { transport: class {} as never };

const json = (body: unknown, status: number): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

interface ResetBody {
  repId?: unknown;
  newPassword?: unknown;
  confirmPassword?: unknown;
}

export default async (req: Request): Promise<Response> => {
  if (req.method !== "POST") return json({ message: "Yalnızca POST." }, 405);

  const origin = req.headers.get("origin");
  if (!origin) return json({ message: "İstek kaynağı doğrulanamadı." }, 403);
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

  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "";
  if (!serviceRole || !supabaseUrl || !anonKey) {
    return json({ message: "Sunucu Supabase yapılandırması eksik." }, 503);
  }

  const authHeader = req.headers.get("authorization") || "";
  const bearer = authHeader.match(/^Bearer\s+(.+)$/i)?.[1];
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

    let body: ResetBody;
    try {
      body = (await req.json()) as ResetBody;
    } catch {
      return json({ message: "İstek gövdesi geçersiz." }, 400);
    }
    const repId = typeof body.repId === "string" ? body.repId.trim() : "";
    const newPassword = typeof body.newPassword === "string" ? body.newPassword.trim() : "";
    const confirmPassword = typeof body.confirmPassword === "string" ? body.confirmPassword.trim() : "";
    if (!repId) return json({ message: "Personel kaydı belirtilmedi." }, 400);
    if (newPassword.length < 10 || newPassword.length > 128) {
      return json({ message: "Yeni şifre 10–128 karakter arasında olmalıdır." }, 400);
    }
    if (confirmPassword !== newPassword) {
      return json({ message: "Şifre alanları eşleşmiyor." }, 400);
    }

    const rep = await adminClient.from("sales_reps").select("id").eq("id", repId).maybeSingle();
    if (rep.error) return json({ message: "Personel kaydı doğrulanamadı." }, 500);
    if (!rep.data) return json({ message: "Personel kaydı bulunamadı." }, 404);

    const profiles = await adminClient
      .from("profiles")
      .select("id, role")
      .eq("sales_rep_id", repId);
    if (profiles.error) return json({ message: "Personel hesabı bağlantısı doğrulanamadı." }, 500);
    if (profiles.data.length !== 1 || profiles.data[0].role !== "temsilci") {
      return json({ message: "Bu personel kaydı tek bir temsilci hesabıyla eşleşmiyor." }, 409);
    }

    const authUserId = profiles.data[0].id;
    const targetUser = await adminClient.auth.admin.getUserById(authUserId);
    if (targetUser.error || !targetUser.data.user || targetUser.data.user.id !== authUserId) {
      return json({ message: "Personel Auth hesabı doğrulanamadı; şifre değiştirilmedi." }, 409);
    }

    const updated = await adminClient.auth.admin.updateUserById(authUserId, { password: newPassword });
    if (updated.error) {
      // Auth hata mesajları geri döndürülmez; istek gövdesi/şifre hiçbir zaman loglanmaz.
      return json({ message: "Supabase şifreyi güncelleyemedi. Şifre koşullarını kontrol edip tekrar deneyin." }, 400);
    }

    return json({ message: "Personel şifresi başarıyla sıfırlandı." }, 200);
  } catch {
    return json({ message: "Şifre sıfırlama işlemi tamamlanamadı." }, 500);
  }
};
