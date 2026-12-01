// 菜奈ちゃんのきろく — Scriptable 用ホーム画面ウィジェット
// ぴよログのデータフィード（https://feed.piyolog.com/...）から
// 最後のミルクとうんちの時刻、きょうの合計を表示します。
//
// 使い方
//  1. このスクリプトを Scriptable アプリで一度実行し、データフィードURLを貼り付けて保存
//     （URL はこの端末のキーチェーンにだけ保存されます）
//  2. ホーム画面を長押し →「＋」→ Scriptable → 小・中・大のどれかを追加
//  3. 追加したウィジェットを長押し →「ウィジェットを編集」→ Script でこのスクリプトを選ぶ

const NAME = "菜奈ちゃんのきろく";
const BOARD_URL = "https://arnoldyosh.github.io/piyolog-board/";
const KEY = "piyolog.feedUrl";
const CACHE_FILE = "piyolog-widget-cache.json";
const FEED_RE = /^https:\/\/feed\.piyolog\.com\/v1\/feed\/(24h|3d|7d|28d)\/[^\s?#]+$/;
const FEED_TYPES = ["BreastFeeding", "Formula", "ExpressedBreastMilk"];
const MIN = 60000, HOUR = 3600000;

const C = {
  bg: Color.dynamic(new Color("#f6f4ee"), new Color("#11151d")),
  fg: Color.dynamic(new Color("#2a2b31"), new Color("#ece8dc")),
  muted: Color.dynamic(new Color("#747886"), new Color("#8e95a6")),
  accent: Color.dynamic(new Color("#c98a0c"), new Color("#f2c14e")),
  feed: Color.dynamic(new Color("#c66f1f"), new Color("#eba15a")),
  poop: Color.dynamic(new Color("#8a6236"), new Color("#b8915e")),
  warn: Color.dynamic(new Color("#b9780b"), new Color("#f0b24a")),
  crit: Color.dynamic(new Color("#c8402f"), new Color("#ef6f61")),
};

/* ---------- データ ---------- */
function feedUrl() {
  if (!Keychain.contains(KEY)) return null;
  const u = Keychain.get(KEY);
  return FEED_RE.test(u) ? u : null;
}

function cachePath() {
  const fm = FileManager.local();
  return fm.joinPath(fm.documentsDirectory(), CACHE_FILE);
}
function readCache() {
  try {
    const fm = FileManager.local(), p = cachePath();
    return fm.fileExists(p) ? JSON.parse(fm.readString(p)) : null;
  } catch (e) { return null; }
}
function writeCache(obj) {
  try { FileManager.local().writeString(cachePath(), JSON.stringify(obj)); } catch (e) {}
}

async function load() {
  const url = feedUrl();
  if (!url) return { error: "nourl" };
  const cache = readCache();
  try {
    const req = new Request(url);
    req.timeoutInterval = 20;
    const body = await req.loadJSON();
    const status = req.response && req.response.statusCode;
    if (status !== 200 || !body || !Array.isArray(body.records)) {
      const code = (body && body.error && body.error.code) || ("http_" + status);
      throw new Error(code);
    }
    const slim = {
      fetchedAt: Date.now(),
      records: body.records
        .filter((r) => r && (FEED_TYPES.includes(r.type) || r.type === "Poop"))
        .map((r) => ({ t: Date.parse(r.datetime), type: r.type, value: r.value, leftTime: r.leftTime, rightTime: r.rightTime, details: r.details }))
        .filter((r) => isFinite(r.t)),
    };
    writeCache(slim);
    return { data: slim };
  } catch (e) {
    // 失敗したら前回の内容を使う（エラーを0件扱いにしない）
    return cache ? { data: cache, error: String(e.message || e), stale: true } : { error: String(e.message || e) };
  }
}

function summarize(data) {
  const now = Date.now();
  const recs = data.records.filter((r) => r.t <= now).sort((a, b) => a.t - b.t);
  const feeds = recs.filter((r) => FEED_TYPES.includes(r.type));
  const poops = recs.filter((r) => r.type === "Poop");
  const d0 = new Date(); d0.setHours(0, 0, 0, 0);
  const todayFeeds = feeds.filter((r) => r.t >= d0.getTime());
  const ml = todayFeeds.reduce((s, r) => s + (r.type !== "BreastFeeding" && r.value && r.value.unit === "ml" ? (+r.value.value || 0) : 0), 0);
  return {
    lastFeed: feeds[feeds.length - 1] || null,
    lastPoop: poops[poops.length - 1] || null,
    todayFeeds: todayFeeds.length,
    todayMl: ml,
    todayPoops: poops.filter((r) => r.t >= d0.getTime()).length,
    recent: recs.slice(-6).reverse(),
  };
}

/* ---------- 表示用 ---------- */
const pad = (n) => String(n).padStart(2, "0");
function hhmm(t) {
  const d = new Date(t), today = new Date(); today.setHours(0, 0, 0, 0);
  const prefix = t < today.getTime() ? (t >= today.getTime() - 86400000 ? "昨日 " : `${d.getMonth() + 1}/${d.getDate()} `) : "";
  return `${prefix}${d.getHours()}:${pad(d.getMinutes())}`;
}
function detail(r) {
  if (r.type === "BreastFeeding") {
    const m = Math.round(((+r.leftTime || 0) + (+r.rightTime || 0)) / 60);
    return m ? `母乳 ${m}分` : "母乳";
  }
  if (r.type === "Poop") {
    const ja = { minimum: "ほんの少し", small: "少なめ", normal: "ふつう", large: "多め", diarrhea: "下痢", soft: "やわらかめ", hard: "かため" };
    const d = r.details ? [r.details.amount, r.details.hardness].filter(Boolean).map((v) => ja[v] || v) : [];
    return d.length ? `うんち（${d.join("・")}）` : "うんち";
  }
  const label = r.type === "ExpressedBreastMilk" ? "搾母乳" : "ミルク";
  return r.value && r.value.value ? `${label} ${r.value.value}ml` : label;
}
function feedColor(t) {
  const el = Date.now() - t;
  return el >= 4 * HOUR ? C.crit : el >= 3 * HOUR ? C.warn : C.fg;
}

function block(stack, label, color, rec, bigSize, valueColor) {
  const s = stack.addStack();
  s.layoutVertically();
  s.spacing = 1;
  const top = s.addStack();
  top.centerAlignContent();
  const dot = top.addText("●");
  dot.font = Font.systemFont(9); dot.textColor = color;
  top.addSpacer(4);
  const l = top.addText(label);
  l.font = Font.mediumSystemFont(12); l.textColor = C.muted;
  if (!rec) {
    const n = s.addText("記録なし");
    n.font = Font.boldRoundedSystemFont(bigSize * 0.7); n.textColor = C.muted;
    return s;
  }
  // 経過時間は端末側で自動で進む（ウィジェットの更新を待たない）
  const row = s.addStack();
  row.bottomAlignContent();
  const d = row.addDate(new Date(rec.t));
  d.applyRelativeStyle();
  d.font = Font.boldRoundedSystemFont(bigSize);
  d.textColor = valueColor || C.fg;
  d.minimumScaleFactor = 0.5;
  d.lineLimit = 1;
  const ago = row.addText(" 前");
  ago.font = Font.mediumSystemFont(bigSize * 0.45); ago.textColor = C.muted;
  const sub = s.addText(`${hhmm(rec.t)}　${detail(rec)}`);
  sub.font = Font.systemFont(11); sub.textColor = C.muted; sub.lineLimit = 1;
  return s;
}

function header(w, family) {
  const h = w.addStack();
  h.centerAlignContent();
  const t = h.addText(NAME);
  t.font = Font.boldRoundedSystemFont(family === "small" ? 13 : 15);
  t.textColor = C.accent;
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.7;
}

function footer(w, res, sm) {
  const f = w.addStack();
  if (sm && sm.todayFeeds != null) {
    const t = f.addText(`きょう ミルク${sm.todayFeeds}回${sm.todayMl ? " " + sm.todayMl + "ml" : ""}・うんち${sm.todayPoops}回`);
    t.font = Font.systemFont(11); t.textColor = C.muted; t.lineLimit = 1; t.minimumScaleFactor = 0.7;
  }
  f.addSpacer();
  const upd = res.data ? new Date(res.data.fetchedAt) : null;
  const u = f.addText(res.stale ? `⚠︎ ${upd ? hhmm(upd.getTime()) : ""}` : upd ? `${upd.getHours()}:${pad(upd.getMinutes())} 更新` : "");
  u.font = Font.systemFont(10); u.textColor = res.stale ? C.warn : C.muted;
}

function buildWidget(res, family) {
  const w = new ListWidget();
  w.backgroundColor = C.bg;
  w.url = BOARD_URL;
  w.refreshAfterDate = new Date(Date.now() + 5 * MIN); // iOS 側の都合で実際は15分前後になることがあります
  const pd = family === "small" ? 12 : 14;
  w.setPadding(pd, pd + 2, pd, pd + 2);

  header(w, family);
  w.addSpacer(family === "small" ? 6 : 8);

  if (!res.data) {
    const msg = res.error === "nourl"
      ? "Scriptable アプリでこのスクリプトを実行し、データフィードURLを設定してください"
      : res.error === "feed_unavailable"
        ? "フィードが見つかりません。URLの期限切れ・失効を確認してください"
        : `読み込めませんでした（${res.error}）`;
    const t = w.addText(msg);
    t.font = Font.systemFont(12); t.textColor = C.muted;
    w.addSpacer();
    return w;
  }

  const sm = summarize(res.data);
  const big = family === "small" ? 22 : family === "medium" ? 28 : 34;

  if (family === "small") {
    block(w, "ミルク", C.feed, sm.lastFeed, big, sm.lastFeed && feedColor(sm.lastFeed.t));
    w.addSpacer(6);
    block(w, "うんち", C.poop, sm.lastPoop, big);
    w.addSpacer();
    return w;
  }

  const row = w.addStack();
  row.layoutHorizontally();
  block(row, "最後のミルク", C.feed, sm.lastFeed, big, sm.lastFeed && feedColor(sm.lastFeed.t));
  row.addSpacer();
  block(row, "最後のうんち", C.poop, sm.lastPoop, big);
  row.addSpacer();

  if (family === "large") {
    w.addSpacer(12);
    const ttl = w.addText("直近の記録");
    ttl.font = Font.mediumSystemFont(12); ttl.textColor = C.muted;
    w.addSpacer(4);
    for (const r of sm.recent) {
      const line = w.addStack();
      line.centerAlignContent();
      const dot = line.addText("●");
      dot.font = Font.systemFont(8); dot.textColor = r.type === "Poop" ? C.poop : C.feed;
      line.addSpacer(6);
      const tm = line.addText(hhmm(r.t));
      tm.font = Font.regularMonospacedSystemFont(13); tm.textColor = C.muted;
      line.addSpacer(8);
      const d = line.addText(detail(r));
      d.font = Font.systemFont(14); d.textColor = C.fg; d.lineLimit = 1;
      w.addSpacer(3);
    }
  }

  w.addSpacer();
  footer(w, res, sm);
  return w;
}

/* ---------- 設定（アプリ内で実行したとき） ---------- */
async function askUrl() {
  const a = new Alert();
  a.title = "データフィードURL";
  a.message = "ぴよログ（設定 → データフィード）でコピーしたURLを貼り付けてください。この端末のキーチェーンにだけ保存されます。";
  a.addTextField("https://feed.piyolog.com/v1/feed/…", Keychain.contains(KEY) ? Keychain.get(KEY) : "");
  a.addAction("保存");
  a.addCancelAction("キャンセル");
  if ((await a.present()) === -1) return false;
  const v = a.textFieldValue(0).trim();
  if (!FEED_RE.test(v)) {
    const e = new Alert();
    e.title = "URLの形が違います";
    e.message = "https://feed.piyolog.com/v1/feed/… で始まるURLを貼り付けてください。";
    e.addAction("OK");
    await e.present();
    return false;
  }
  Keychain.set(KEY, v);
  return true;
}

async function menu() {
  if (!feedUrl()) { if (!(await askUrl())) return; }
  const a = new Alert();
  a.title = NAME;
  a.message = "ウィジェットのプレビューと設定";
  a.addAction("プレビュー（小）");
  a.addAction("プレビュー（中）");
  a.addAction("プレビュー（大）");
  a.addAction("データフィードURLを変更");
  a.addDestructiveAction("データフィードURLを削除");
  a.addCancelAction("閉じる");
  const i = await a.presentSheet();
  if (i >= 0 && i <= 2) {
    const fam = ["small", "medium", "large"][i];
    const w = buildWidget(await load(), fam);
    if (fam === "small") await w.presentSmall(); else if (fam === "medium") await w.presentMedium(); else await w.presentLarge();
  } else if (i === 3) {
    await askUrl();
  } else if (i === 4) {
    if (Keychain.contains(KEY)) Keychain.remove(KEY);
    try { FileManager.local().remove(cachePath()); } catch (e) {}
  }
}

if (config.runsInWidget) {
  Script.setWidget(buildWidget(await load(), config.widgetFamily || "small"));
} else {
  await menu();
}
Script.complete();
