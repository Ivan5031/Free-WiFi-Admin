const $ = id => document.getElementById(id);
const configured = window.SUPABASE_URL && window.SUPABASE_ANON_KEY &&
  !window.SUPABASE_URL.includes("ВСТАВЬТЕ") &&
  !window.SUPABASE_ANON_KEY.includes("ВСТАВЬТЕ");
const db = configured ? window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY) : null;

let all = [];
let authorized = false;

function msg(id, text, ok = false) {
  const el = $(id);
  el.textContent = text;
  el.className = "status " + (ok ? "ok" : "err");
}
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  })[c]);
}
function showLogin(message = "") {
  authorized = false;
  $("login").classList.remove("hidden");
  $("dashboard").classList.add("hidden");
  if (message) msg("loginStatus", message);
}
function showDashboard() {
  authorized = true;
  $("login").classList.add("hidden");
  $("dashboard").classList.remove("hidden");
}

// Проверяем UUID вошедшего пользователя по таблице admin_users.
async function verifyAdmin(session) {
  if (!session?.user?.id) return false;
  const { data, error } = await db
    .from("admin_users")
    .select("user_id")
    .eq("user_id", session.user.id)
    .maybeSingle();

  if (error) {
    console.error("admin_users:", error);
    msg("loginStatus", "Не удалось проверить admin_users: " + error.message);
    return false;
  }
  return Boolean(data?.user_id);
}

async function sync() {
  if (!db || !authorized) return;
  msg("dashStatus", "Загружаем заявки…", true);
  const { data, error } = await db.from("registrations").select("*").order("created_at", { ascending: false });
  if (error) {
    msg("dashStatus", "Ошибка загрузки: " + error.message);
    return;
  }
  all = data || [];
  render();
  $("dashStatus").className = "status";
}

function render() {
  if (!authorized) return;
  const q = $("search").value.trim().toLowerCase();
  const f = $("filter").value;
  const list = all.filter(r =>
    (f === "all" || r.kind === f) &&
    [r.first_name, r.last_name, r.phone, r.apartment_no, r.entrance_no].join(" ").toLowerCase().includes(q)
  );

  $("count").textContent = "Записей: " + list.length;
  $("rows").innerHTML = list.map(r => {
    const date = r.created_at ? new Date(r.created_at).toLocaleString("ru-RU") : "—";
    return `<tr style="border-top:1px solid #26364a">
      <td style="padding:12px">${r.kind === "guest" ? "Гость" : "Жилец"}</td>
      <td>${r.kind === "guest" ? "—" : esc(r.first_name) + " " + esc(r.last_name)}</td>
      <td>${esc(r.apartment_no ?? "—")}</td>
      <td>${esc(r.entrance_no ?? "—")}</td>
      <td>${esc(r.phone || "—")}</td>
      <td>${esc(date)}</td>
      <td><button class="btn secondary" style="padding:8px 10px;width:auto" data-delete="${esc(r.id)}">Удалить</button></td>
    </tr>`;
  }).join("") || '<tr><td colspan="7" style="padding:22px;color:#91a2b7">Записей нет</td></tr>';
}

async function checkSession() {
  if (!db) {
    showLogin("Проверьте настройки config.js.");
    return;
  }
  const { data, error } = await db.auth.getSession();
  if (error || !data.session) {
    showLogin();
    return;
  }
  const allowed = await verifyAdmin(data.session);
  if (!allowed) {
    await db.auth.signOut();
    showLogin("Доступ запрещён: UUID пользователя отсутствует в admin_users либо таблица недоступна.");
    return;
  }
  showDashboard();
  await sync();
}

$("loginForm").addEventListener("submit", async e => {
  e.preventDefault();
  if (!db) return msg("loginStatus", "Настройте config.js.");
  const button = $("loginForm").querySelector("button");
  button.disabled = true;
  button.textContent = "Проверяем…";
  try {
    const { data, error } = await db.auth.signInWithPassword({
      email: $("email").value.trim(),
      password: $("password").value
    });
    if (error) return msg("loginStatus", "Ошибка входа: " + error.message);
    if (!await verifyAdmin(data.session)) {
      await db.auth.signOut();
      return showLogin("Вход запрещён: аккаунт не найден в admin_users.");
    }
    $("loginStatus").className = "status";
    showDashboard();
    await sync();
  } finally {
    button.disabled = false;
    button.textContent = "Войти";
  }
});

$("logout").addEventListener("click", async () => {
  if (db) await db.auth.signOut();
  all = [];
  $("rows").innerHTML = "";
  $("count").textContent = "";
  showLogin();
});
$("refresh").addEventListener("click", sync);
$("search").addEventListener("input", render);
$("filter").addEventListener("change", render);

$("rows").addEventListener("click", async e => {
  const button = e.target.closest("[data-delete]");
  if (!button || !authorized) return;
  const id = button.dataset.delete;
  if (!id || !confirm("Удалить эту заявку?")) return;
  button.disabled = true;
  const { error } = await db.from("registrations").delete().eq("id", id);
  if (error) {
    msg("dashStatus", "Ошибка удаления: " + error.message);
    button.disabled = false;
  } else {
    await sync();
  }
});

if (db) {
  checkSession();
  db.auth.onAuthStateChange(() => setTimeout(checkSession, 0));
} else {
  showLogin("Настройте URL и anon/public key в config.js.");
}
