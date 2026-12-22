// ─────────────────────────────────────────────────────────────
//  TICKZERO FREE — сервер анкет (Cloudflare Worker + D1).
//  Привязки:  DB              — база D1 (schema.sql)
//             BOT_TOKEN       — секрет, токен бота от @BotFather
//             APP_ORIGIN      — адрес приложения (через запятую, если их несколько)
// ─────────────────────────────────────────────────────────────

const MIN_AGE = 16;
const MAX_AUTH_AGE = 24 * 3600; // сколько секунд действует вход из Telegram
const CONTACTS_PER_DAY = 40;
const LIST_LIMIT = 500;

const TIMES = ['18:00', '21:00', '00:00'];
const ROLES = ['IGL', 'FRAGGER', 'SUPPORT'];
const DEVICES = ['Android', 'Apple'];
const FPS = ['60', '90', '120'];
const STAGES = ['1/8', '1/4', '1/2', '1/1'];
const LANGS = ['UA', 'RU', 'UZ', 'EN', 'BE', 'PL', 'CS', 'SK', 'BG', 'HU', 'RO'];
const YES_NO = ['YES', 'NO'];

class ApiError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    Object.assign(this, { status, code, fields });
  }
}

/* ───────── Вход: проверяем подпись Telegram ───────── */
const enc = new TextEncoder();

async function hmac(key, text) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(text)));
}

async function verifyUser(initData, token) {
  const bad = () => new ApiError(401, 'auth', 'Откройте приложение заново через бота в Telegram');
  const params = new URLSearchParams(initData);
  const hash = params.get('hash') || '';
  if (!/^[0-9a-f]{64}$/.test(hash)) throw bad();
  params.delete('hash');
  const text = [...params].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const sign = await hmac(await hmac(enc.encode('WebAppData'), token), text);
  const got = Uint8Array.from(hash.match(/../g), (h) => parseInt(h, 16));
  let diff = 0;
  for (let i = 0; i < 32; i++) diff |= sign[i] ^ got[i];
  if (diff) throw bad();
  const age = Date.now() / 1000 - Number(params.get('auth_date'));
  if (!(age < MAX_AUTH_AGE)) throw bad();
  let user;
  try {
    user = JSON.parse(params.get('user'));
  } catch {
    throw bad();
  }
  if (!Number.isSafeInteger(user?.id) || user.is_bot) throw bad();
  return { id: user.id, username: typeof user.username === 'string' ? user.username : '' };
}

/* ───────── Проверка анкеты: пропускаем только известные поля ───────── */
function cleanProfile(kind, raw) {
  const errors = {};
  const out = {};
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const text = (key, max, min = 0) => {
    const v = typeof src[key] === 'string' ? src[key].replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim() : '';
    if (v.length < min) errors[key] = `Минимум символов: ${min}`;
    else if (v.length > max) errors[key] = `Максимум символов: ${max}`;
    out[key] = v;
  };
  const one = (key, list) => {
    if (!list.includes(src[key])) errors[key] = 'Выберите вариант';
    out[key] = src[key];
  };
  const many = (key, list) => {
    const v = Array.isArray(src[key]) ? list.filter((x) => src[key].includes(x)) : [];
    if (!v.length) errors[key] = 'Выберите хотя бы один вариант';
    out[key] = v;
  };
  const range = (key, list) => {
    const v = src[key];
    const ok = Array.isArray(v) && v.length === 2 && list.includes(v[0]) && list.includes(v[1]) && list.indexOf(v[0]) <= list.indexOf(v[1]);
    if (!ok) errors[key] = 'Укажите диапазон';
    out[key] = ok ? [v[0], v[1]] : [];
  };

  if (kind === 'player') {
    text('nick', 20, 2);
    out.nick = out.nick.replace(/\n/g, ' ');
    const age = Number(src.age);
    if (!Number.isInteger(age) || age < MIN_AGE || age > 99) errors.age = `Анкету можно опубликовать с ${MIN_AGE} лет`;
    out.age = String(age);
    many('time', TIMES);
    one('role', ROLES);
    one('device', DEVICES);
    one('fps', FPS);
    range('exp', STAGES);
    text('teams', 200);
  } else {
    text('name', 30, 2);
    out.name = out.name.replace(/\n/g, ' ');
    range('stage', STAGES);
    one('coach', YES_NO);
    one('manager', YES_NO);
    many('devices', DEVICES);
    many('roles', ROLES);
    range('fps', FPS);
    if (out.fps.length) out.fps[1] = '120'; // верхний порог всегда 120
    range('exp', STAGES);
  }
  many('langs', LANGS);
  text('wins', 200);
  text('about', 400);
  if (Object.keys(errors).length) throw new ApiError(422, 'fields', 'Проверьте поля анкеты', errors);
  return out;
}

/* ───────── Что видят другие ───────── */
function publicView(row) {
  const data = JSON.parse(row.data);
  // точный возраст младше 18 с сервера не уходит
  if (row.kind === 'player' && Number(data.age) < 18) data.age = '<18';
  return { ...data, id: row.id, kind: row.kind, at: row.published_at };
}

const ownView = (row) => ({ ...JSON.parse(row.data), id: row.id, kind: row.kind, at: row.published_at, status: row.status });

/* ───────── Запросы ───────── */
async function listAll(db, user) {
  const list = (kind) =>
    db
      .prepare("SELECT * FROM profiles WHERE status = 'active' AND kind = ? ORDER BY published_at DESC LIMIT ?")
      .bind(kind, LIST_LIMIT);
  const count = db.prepare("SELECT kind, COUNT(*) AS n FROM profiles WHERE status = 'active' GROUP BY kind");
  const mine = db.prepare('SELECT * FROM profiles WHERE user_id = ?').bind(user.id);
  const [players, teams, counts, own] = await db.batch([list('player'), list('team'), count, mine]);
  const n = Object.fromEntries(counts.results.map((r) => [r.kind, r.n]));
  const me = Object.fromEntries(own.results.map((r) => [r.kind, ownView(r)]));
  // человек мог сменить username в Telegram — держим контакт свежим
  if (user.username && own.results.some((r) => r.username !== user.username)) {
    await db.prepare('UPDATE profiles SET username = ? WHERE user_id = ?').bind(user.username, user.id).run();
  }
  return {
    player: players.results.map(publicView),
    team: teams.results.map(publicView),
    counts: { player: n.player || 0, team: n.team || 0 },
    me: { player: me.player || null, team: me.team || null },
  };
}

async function saveMine(db, user, kind, body) {
  if (!user.username) {
    throw new ApiError(409, 'username', 'Создайте username в настройках Telegram: без него с вами не смогут связаться');
  }
  const data = JSON.stringify(cleanProfile(kind, body));
  const now = Date.now();
  // Повторная публикация обновляет свою анкету, а не создаёт вторую.
  await db
    .prepare(
      `INSERT INTO profiles (id, user_id, kind, data, username, status, created_at, updated_at, published_at)
       VALUES (?1, ?2, ?3, ?4, ?5, 'active', ?6, ?6, ?6)
       ON CONFLICT (user_id, kind) DO UPDATE SET data = ?4, username = ?5, updated_at = ?6`,
    )
    .bind(crypto.randomUUID(), user.id, kind, data, user.username, now)
    .run();
  return ownView(await db.prepare('SELECT * FROM profiles WHERE user_id = ? AND kind = ?').bind(user.id, kind).first());
}

async function setStatus(db, user, kind, status) {
  if (!['active', 'hidden', 'closed'].includes(status)) throw new ApiError(422, 'status', 'Неизвестный статус');
  const now = Date.now();
  const row = await db
    .prepare(
      `UPDATE profiles SET status = ?1, updated_at = ?2,
         published_at = CASE WHEN ?1 = 'active' AND status = 'closed' THEN ?2 ELSE published_at END
       WHERE user_id = ?3 AND kind = ?4 RETURNING *`,
    )
    .bind(status, now, user.id, kind)
    .first();
  if (!row) throw new ApiError(404, 'missing', 'Анкета не найдена');
  return ownView(row);
}

async function removeMine(db, user, kind) {
  const row = await db.prepare('DELETE FROM profiles WHERE user_id = ? AND kind = ? RETURNING id').bind(user.id, kind).first();
  if (!row) throw new ApiError(404, 'missing', 'Анкета не найдена');
  await db.prepare('DELETE FROM contacts WHERE profile_id = ?').bind(row.id).run();
  return { ok: true };
}

async function openContact(db, user, id) {
  const row = await db.prepare("SELECT username FROM profiles WHERE id = ? AND status = 'active'").bind(id).first();
  if (!row) throw new ApiError(404, 'missing', 'Анкета уже скрыта или удалена');
  const now = Date.now();
  const day = now - 86400e3;
  // Лимит не даёт одному человеку выкачать все контакты. Повторно открыть тот же можно всегда.
  const res = await db
    .prepare(
      `INSERT INTO contacts (user_id, profile_id, at)
       SELECT ?1, ?2, ?3
       WHERE (SELECT COUNT(*) FROM contacts WHERE user_id = ?1 AND at > ?4 AND profile_id <> ?2) < ?5
       ON CONFLICT (user_id, profile_id) DO UPDATE SET at = ?3`,
    )
    .bind(user.id, id, now, day, CONTACTS_PER_DAY)
    .run();
  if (!res.meta.changes) throw new ApiError(429, 'limit', 'Вы открыли много контактов за сутки. Попробуйте завтра');
  return { username: row.username };
}

async function readBody(request) {
  const text = await request.text();
  if (text.length > 8000) throw new ApiError(413, 'size', 'Анкета слишком большая');
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, 'json', 'Не удалось прочитать запрос');
  }
}

// Токен узнаём по формату «цифры:символы», поэтому подходит секрет с любым из двух имён
const botToken = (env) => [env.BOT_TOKEN, env.ALLOWED_ORIGIN].map((v) => (v || '').trim()).find((v) => /^\d{6,}:[\w-]{30,}$/.test(v)) || '';

async function route(request, env) {
  const token = botToken(env);
  const path = new URL(request.url).pathname.replace(/\/+$/, '');
  if (path === '/health') {
    await env.DB.prepare('SELECT 1 FROM profiles LIMIT 1').all();
    return { ok: true, token: !!token };
  }
  // Состав, турниры, новости и настройки. Открытые данные, вход не нужен.
  if (path === '/content' && request.method === 'GET') {
    const row = await env.DB.prepare('SELECT json FROM content WHERE id = 1').first();
    return row ? JSON.parse(row.json) : {};
  }
  if (!token) throw new ApiError(503, 'setup', 'Сервер ещё настраивается');

  const auth = request.headers.get('Authorization') || '';
  const user = await verifyUser(auth.startsWith('tma ') ? auth.slice(4) : '', token);
  const m = request.method;

  if (path === '/profiles' && m === 'GET') return listAll(env.DB, user);
  const contact = path.match(/^\/profiles\/([0-9a-f-]{36})\/contact$/);
  if (contact && m === 'POST') return openContact(env.DB, user, contact[1]);
  const mine = path.match(/^\/me\/(player|team)$/);
  if (mine && m === 'PUT') return saveMine(env.DB, user, mine[1], await readBody(request));
  if (mine && m === 'PATCH') return setStatus(env.DB, user, mine[1], (await readBody(request))?.status);
  if (mine && m === 'DELETE') return removeMine(env.DB, user, mine[1]);
  throw new ApiError(404, 'route', 'Нет такого запроса');
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = (env.APP_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      Vary: 'Origin',
    };
    if (allowed.includes(origin)) {
      headers['Access-Control-Allow-Origin'] = origin;
      headers['Access-Control-Allow-Methods'] = 'GET, PUT, PATCH, DELETE, POST';
      headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
      headers['Access-Control-Max-Age'] = '86400';
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    try {
      return new Response(JSON.stringify(await route(request, env)), { headers });
    } catch (e) {
      const known = e instanceof ApiError;
      if (!known) console.error(e?.stack || e);
      const body = known ? { error: e.code, message: e.message, fields: e.fields } : { error: 'server', message: 'Ошибка сервера. Попробуйте ещё раз' };
      return new Response(JSON.stringify(body), { status: known ? e.status : 500, headers });
    }
  },
};
