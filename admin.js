const $ = id => document.getElementById(id);
const db = window.SUPABASE_URL && window.SUPABASE_ANON_KEY
  ? window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY)
  : null;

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

async function verifyAdmin(session) {
  if (!session?.user?.id) return false;
  const { data, error } = await db.from("admin_users")
    .select("user_id").eq("user_id", session.user.id).maybeSingle();
  if (error) {
    console.error("admin_users:", error);
    msg("loginStatus", "Не удалось проверить права: " + error.message);
    return false;
  }
  return Boolean(data?.user_id);
}

async function sync() {
  if (!db || !authorized) return;
  msg("dashStatus", "Загружаем заявки…", true);
  const { data, error } = await db.from("registrations")
    .select("id,kind,first_name,last_name,apartment_no,entrance_no,phone,status,created_at")
    .order("created_at", { ascending: false }).limit(500);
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
    [r.first_name,r.last_name,r.phone,r.apartment_no,r.entrance_no,r.status]
      .join(" ").toLowerCase().includes(q)
  );
  $("count").textContent = "Заявок: " + list.length;
  $("rows").innerHTML = list.map(r => {
    const date = r.created_at ? new Date(r.created_at).toLocaleString("ru-RU") : "—";
    const status = r.status === "approved" ? "Одобрена" : r.status === "rejected" ? "Отклонена" : "Ожидает";
    return `<tr style="border-top:1px solid #26364a">
      <td style="padding:12px">${r.kind === "guest" ? "Гость" : "Жилец"}</td>
      <td>${r.kind === "guest" ? "—" : esc(r.first_name) + " " + esc(r.last_name)}</td>
      <td>${esc(r.apartment_no ?? "—")}</td><td>${esc(r.entrance_no ?? "—")}</td>
      <td>${esc(r.phone || "—")}</td><td>${status}</td><td>${esc(date)}</td>
      <td style="white-space:nowrap">
        <button class="btn secondary" style="padding:7px 9px;width:auto" data-status="approved" data-id="${esc(r.id)}">Одобрить</button>
        <button class="btn secondary" style="padding:7px 9px;width:auto" data-status="rejected" data-id="${esc(r.id)}">Отклонить</button>
        <button class="btn secondary" style="padding:7px 9px;width:auto" data-delete="${esc(r.id)}">Удалить</button>
      </td></tr>`;
  }).join("") || '<tr><td colspan="8" style="padding:22px;color:#91a2b7">Заявок пока нет</td></tr>';
}

async function checkSession() {
  if (!db) return showLogin("Проверьте config.js.");
  const { data, error } = await db.auth.getSession();
  if (error || !data.session) return showLogin();
  if (!await verifyAdmin(data.session)) {
    await db.auth.signOut();
    return showLogin("Доступ пока не выдан этому аккаунту.");
  }
  showDashboard();
  await sync();
}

$("loginForm").addEventListener("submit", async e => {
  e.preventDefault();
  if (!db) return msg("loginStatus", "Нет подключения к Supabase.");
  const button = $("loginForm").querySelector('button[type="submit"]');
  button.disabled = true; button.textContent = "Проверяем…";
  try {
    const { data, error } = await db.auth.signInWithPassword({
      email: $("email").value.trim(), password: $("password").value
    });
    if (error) return msg("loginStatus", "Ошибка входа: " + error.message);
    if (!await verifyAdmin(data.session)) {
      await db.auth.signOut();
      return showLogin("Аккаунт создан, но права администратора ещё не выданы.");
    }
    $("loginStatus").className = "status";
    showDashboard(); await sync();
  } finally {
    button.disabled = false; button.textContent = "Войти";
  }
});

$("signup").addEventListener("click", async () => {
  if (!db) return msg("loginStatus", "Нет подключения к Supabase.");
  const email = $("email").value.trim();
  const password = $("password").value;
  if (!email || password.length < 8) return msg("loginStatus", "Укажи email и пароль минимум из 8 символов.");
  const button = $("signup"); button.disabled = true; button.textContent = "Создаём аккаунт…";
  try {
    const { data, error } = await db.auth.signUp({ email, password });
    if (error) return msg("loginStatus", "Не удалось создать аккаунт: " + error.message);
    if (data.session) await db.auth.signOut();
    msg("loginStatus", "Аккаунт создан. Если Supabase попросил подтвердить email — открой письмо. Затем сообщи мне email этого аккаунта, чтобы я выдал права администратора.", true);
  } finally {
    button.disabled = false; button.textContent = "Создать аккаунт администратора";
  }
});

$("logout").addEventListener("click", async () => {
  if (db) await db.auth.signOut();
  all = []; $("rows").innerHTML = ""; $("count").textContent = ""; showLogin();
});
$("refresh").addEventListener("click", sync);
$("search").addEventListener("input", render);
$("filter").addEventListener("change", render);

$("rows").addEventListener("click", async e => {
  const button = e.target.closest("button");
  if (!button || !authorized) return;
  const id = button.dataset.id || button.dataset.delete;
  if (!id) return;
  button.disabled = true;
  if (button.dataset.delete) {
    if (!confirm("Удалить эту заявку без возможности восстановления?")) { button.disabled = false; return; }
    const { error } = await db.from("registrations").delete().eq("id", id);
    if (error) msg("dashStatus", "Ошибка удаления: " + error.message);
  } else {
    const next = button.dataset.status;
    const { error } = await db.from("registrations").update({ status: next }).eq("id", id);
    if (error) msg("dashStatus", "Не удалось изменить статус: " + error.message);
  }
  await sync();
});

if (db) {
  checkSession();
  db.auth.onAuthStateChange((_event, session) => {
    setTimeout(() => {
      if (!session) showLogin();
      else checkSession();
    }, 0);
  });
} else showLogin("Проверьте настройки Supabase.");
