"use strict";
/* ============ DAILY WHOLESALE PRICING ENGINE & ADMIN UI ============ */
const PR_KEY = "yk_pricing_v1";

const DEFAULT_MAP = {
  tomato:      { moag: "עגבניות אשכולות", plants: "עגבניות באשכולות" },
  cucumber:    { moag: "מלפפון", plants: "מלפפון חממה" },
  carrot:      { moag: "גזר תפזורת", plants: "גזר בשקים" },
  pepper:      { moag: "פלפל חריף ירוק", plants: "פלפל חריף" },
  lettuce:     { moag: "חסה ערבית יח' 1", plants: "חסה 8 יחידות" },
  onion:       { moag: "בצל ריברסייד", plants: "" },
  garlic:      { moag: "שום יבוא", plants: "שום" },
  eggplant:    { moag: "חציל חממה", plants: "חציל" },
  broccoli:    { moag: "ברוקולי ארוז", plants: "ברוקולי באריזה קמעונית" },
  apple:       { moag: "תפוח סטרקינג דל קוטר 7", plants: "" },
  banana:      { moag: "בננות", plants: "" },
  orange:      { moag: "תפוז טבורי", plants: "" },
  lemon:       { moag: "לימון קוטר 7", plants: "" },
  strawberry:  { moag: "", plants: "" },
  avocado:     { moag: "אבוקדו האס", plants: "" },
  grapes:      { moag: "ענב בהיר ביג פרל", plants: "" },
  mango:       { moag: "", plants: "" },
  pomegranate: { moag: "רימון", plants: "" },
  watermelon:  { moag: "אבטיח מיני", plants: "אבטיח" },
  pear:        { moag: "אגס ספדונה קוטר 6.5", plants: "" },
};

const SOURCE_LABELS = {
  moag: "משרד החקלאות",
  plants: "מועצת הצמחים",
  custom: "מחיר בסיס ידני",
};

const ROUND_LABELS = {
  "90": "סיומת .90 (למשל ₪9.90)",
  "50": "עיגול ל-₪0.50",
  "100": "שקל שלם",
  "10": "עיגול ל-₪0.10",
  "none": "מדויק (ללא עיגול)",
};

const TIER_LABELS = {
  premium: "מובחר",
  gradeA: "סוג א׳",
  avg: "ממוצע",
};

const PREF_LABELS = {
  moag: "משרד החקלאות (פירות וירקות)",
  plants: "מועצת הצמחים (ירקות, עדכני)",
  latest: "המקור העדכני ביותר לכל מוצר",
};

function defaultPricingState() {
  return {
    defaultMode: "pct",       // "pct" | "fix"
    defaultValue: 20,
    rounding: "90",           // "90" | "50" | "100" | "10" | "none"
    tier: "premium",          // "premium" | "gradeA" | "avg"
    sourcePref: "moag",       // "moag" | "plants" | "latest"
    feedUrl: "",
    rules: {},                // { [prodId]: { mode: "default"|"pct"|"fix"|"manual", value: number, mapKey: string, manualPrice: number|null, baseOverride: number|null } }
    history: [],              // [{ ts, label, count, changes: [{id, name, oldPrice, newPrice}] }]
    lastSnapshot: null,       // { ts, prices: { [id]: number } }
  };
}

let PR = loadPricingState();
let MARKET = { updatedAt: "", sources: {}, loaded: false, loading: false, err: "" };
let prUI = {
  q: "",
  filter: "all",              // "all" | "changed" | "veg" | "fruit" | "auto" | "manual" | "unmapped"
  sort: "changed",            // "changed" | "name" | "delta" | "pa" | "pd"
  selected: new Set(),
  selectedInit: false,
  applying: false,
  applyDone: 0,
  applyTotal: 0,
  modal: "",                  // "" | "import" | "settings" | "history"
  importSrc: "moag",
  importDate: "",
  importText: "",
  importParsed: [],
  modalMsg: "",
  modalErr: "",
  rulesOpen: true,
};

function loadPricingState() {
  const base = defaultPricingState();
  try {
    const raw = localStorage.getItem(PR_KEY);
    if (!raw) return base;
    const j = JSON.parse(raw);
    return {
      ...base,
      ...j,
      rules: j.rules && typeof j.rules === "object" ? j.rules : {},
      history: Array.isArray(j.history) ? j.history.slice(0, 30) : [],
    };
  } catch (e) {
    return base;
  }
}

function savePricingState() {
  try {
    localStorage.setItem(PR_KEY, JSON.stringify(PR));
  } catch (e) {}
}

function getRule(id) {
  const r = PR.rules[id];
  if (r && typeof r === "object") return r;
  return { mode: "default", value: PR.defaultValue, mapKey: "", manualPrice: null, baseOverride: null };
}

function setRule(id, patch) {
  PR.rules[id] = { ...getRule(id), ...patch };
  savePricingState();
}

function heDate(iso) {
  if (!iso) return "לא ידוע";
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return String(iso);
}

function roundPrice(n, rule = PR.rounding) {
  if (!Number.isFinite(n) || n <= 0) return 0;
  let r = n;
  if (rule === "90") {
    r = Math.max(0.9, Math.round(n - 0.9) + 0.9);
  } else if (rule === "50") {
    r = Math.max(0.5, Math.round(n * 2) / 2);
  } else if (rule === "100") {
    r = Math.max(1, Math.round(n));
  } else if (rule === "10") {
    r = Math.max(0.1, Math.round(n * 10) / 10);
  }
  return Math.round(r * 100) / 100;
}

function extractTierPrice(item, tier = PR.tier) {
  if (!item) return null;
  const a = typeof item.gradeA === "number" && item.gradeA > 0 ? item.gradeA : null;
  const p = typeof item.premium === "number" && item.premium > 0 ? item.premium : null;
  if (tier === "avg") {
    if (a !== null && p !== null) return { price: Math.round(((a + p) / 2) * 100) / 100, usedTier: "avg" };
    if (p !== null) return { price: p, usedTier: "premium" };
    if (a !== null) return { price: a, usedTier: "gradeA" };
    return null;
  }
  if (tier === "gradeA") {
    if (a !== null) return { price: a, usedTier: "gradeA" };
    if (p !== null) return { price: p, usedTier: "premium" };
    return null;
  }
  if (p !== null) return { price: p, usedTier: "premium" };
  if (a !== null) return { price: a, usedTier: "gradeA" };
  return null;
}

function allMarketItems() {
  const out = [];
  for (const [src, data] of Object.entries(MARKET.sources || {})) {
    for (const item of data.items || []) {
      out.push({
        key: `${src}:${item.name}`,
        source: src,
        sourceLabel: SOURCE_LABELS[src] || data.label || src,
        date: data.date || "",
        ...item,
      });
    }
  }
  return out;
}

function findMarketItemByKey(key) {
  if (!key) return null;
  const idx = key.indexOf(":");
  if (idx < 0) return null;
  const src = key.slice(0, idx);
  const name = key.slice(idx + 1);
  const data = MARKET.sources?.[src];
  if (!data) return null;
  const found = (data.items || []).find(i => i.name === name);
  if (!found) return null;
  return {
    key,
    source: src,
    sourceLabel: SOURCE_LABELS[src] || data.label || src,
    date: data.date || "",
    ...found,
  };
}

function resolveMarketMatch(p) {
  const rule = getRule(p.id);
  if (rule.mapKey === "__none__") return null;
  if (rule.mapKey) {
    const exact = findMarketItemByKey(rule.mapKey);
    if (exact) return exact;
  }
  const dm = DEFAULT_MAP[p.id];
  if (!dm) return null;
  const moagItem = dm.moag ? findMarketItemByKey(`moag:${dm.moag}`) : null;
  const plantsItem = dm.plants ? findMarketItemByKey(`plants:${dm.plants}`) : null;

  if (PR.sourcePref === "plants") {
    return plantsItem || moagItem;
  }
  if (PR.sourcePref === "latest") {
    if (plantsItem && moagItem) {
      return (plantsItem.date || "") >= (moagItem.date || "") ? plantsItem : moagItem;
    }
    return plantsItem || moagItem;
  }
  return moagItem || plantsItem;
}

function calcPricingRow(p) {
  const rule = getRule(p.id);
  const match = resolveMarketMatch(p);
  const tierInfo = match ? extractTierPrice(match) : null;
  const hasBaseOverride = typeof rule.baseOverride === "number" && rule.baseOverride > 0;
  const basePrice = hasBaseOverride ? rule.baseOverride : (tierInfo ? tierInfo.price : null);
  const baseSource = hasBaseOverride ? "custom" : (match ? match.source : "");

  const mode = rule.mode || "default";
  const effectiveMode = mode === "default" ? PR.defaultMode : mode;
  const effectiveVal = mode === "default" ? Number(PR.defaultValue) : Number(rule.value ?? PR.defaultValue);

  let nextPrice = p.price;
  let status = "ok"; // "ok" | "unmapped" | "manual"

  if (mode === "manual") {
    status = "manual";
    nextPrice = typeof rule.manualPrice === "number" && rule.manualPrice > 0 ? Math.round(rule.manualPrice * 100) / 100 : p.price;
  } else if (basePrice !== null && basePrice > 0) {
    const raw = effectiveMode === "fix" ? basePrice + effectiveVal : basePrice * (1 + effectiveVal / 100);
    nextPrice = roundPrice(raw);
    status = "ok";
  } else {
    status = "unmapped";
    nextPrice = p.price;
  }

  const delta = Math.round((nextPrice - p.price) * 100) / 100;
  const deltaPct = p.price > 0 ? (delta / p.price) * 100 : 0;
  const marginPct = basePrice && basePrice > 0 ? ((nextPrice - basePrice) / basePrice) * 100 : null;
  const changed = Math.abs(delta) >= 0.01;

  return {
    p,
    rule,
    match,
    tierInfo,
    hasBaseOverride,
    basePrice,
    baseSource,
    mode,
    effectiveMode,
    effectiveVal,
    nextPrice,
    delta,
    deltaPct,
    marginPct,
    changed,
    status,
  };
}

function fmtSigned(n) {
  const r = Math.round(n * 100) / 100;
  if (Math.abs(r) < 0.005) return "ללא שינוי";
  const s = r > 0 ? "+" : "−";
  return `<bdi dir="ltr">${s}${fmt(Math.abs(r))}</bdi>`;
}

function fmtSignedText(n) {
  const r = Math.round(n * 100) / 100;
  if (Math.abs(r) < 0.005) return "ללא שינוי";
  const s = r > 0 ? "+" : "−";
  return `${s}${fmt(Math.abs(r))}`;
}

function fmtFactorBadge(row) {
  if (row.mode === "manual") return "ידני";
  const v = row.effectiveVal;
  const sign = v >= 0 ? "+" : "−";
  const abs = Math.abs(Math.round(v * 100) / 100);
  if (row.effectiveMode === "fix") return `<bdi dir="ltr">${sign}₪${abs}</bdi>`;
  return `<bdi dir="ltr">${sign}${abs}%</bdi>`;
}

function productPricingBadge(p) {
  const row = calcPricingRow(p);
  if (row.mode === "manual") return `<span class="pr-chip manual">ידני</span>`;
  if (row.status === "unmapped") return `<span class="pr-chip unmapped">לא מקושר</span>`;
  return `<span class="pr-chip auto">${row.mode === "default" ? "ברירת מחדל " : ""}${fmtFactorBadge(row)}</span>`;
}

/* ============ MARKET DATA LOADER ============ */
function loadMarketData(force = false) {
  if (MARKET._promise && !force) return MARKET._promise;
  if (MARKET.loaded && !force) return Promise.resolve();
  MARKET.loading = true;
  MARKET.err = "";
  const url = (PR.feedUrl && PR.feedUrl.trim()) || `data/daily-prices.json?t=${Date.now()}`;
  MARKET._promise = (async () => {
    try {
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      if (!j || typeof j.sources !== "object") throw new Error("מבנה JSON לא תקין");
      MARKET.updatedAt = j.updatedAt || "";
      MARKET.sources = { ...j.sources };
      try {
        const savedFeed = JSON.parse(localStorage.getItem("yk_market_override") || "null");
        if (savedFeed && savedFeed.sources) {
          for (const [k, v] of Object.entries(savedFeed.sources)) {
            const curDate = MARKET.sources[k]?.date || "";
            if (!MARKET.sources[k] || (v.date && v.date >= curDate)) {
              MARKET.sources[k] = v;
            }
          }
        }
      } catch (e) {}
      MARKET.loaded = true;
      if (!prUI.selectedInit && DB.products.length) {
        syncDefaultSelection();
        prUI.selectedInit = true;
      }
    } catch (err) {
      MARKET.err = "לא ניתן לטעון את קובץ המחירון היומי: " + (err.message || err);
    } finally {
      MARKET.loading = false;
      MARKET._promise = null;
    }
  })();
  return MARKET._promise;
}

function syncDefaultSelection() {
  prUI.selected = new Set();
  for (const p of DB.products) {
    const row = calcPricingRow(p);
    if (row.changed && row.nextPrice > 0) {
      prUI.selected.add(p.id);
    }
  }
}

/* ============ SMART TABLE / CSV PASTE PARSER ============ */
function parsePastedPrices(text) {
  const lines = String(text || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const items = [];
  const seen = new Set();

  for (const line of lines) {
    // Split by tab, semicolon, pipe, or CSV comma (respecting quotes)
    let cols;
    if (line.includes("\t")) cols = line.split("\t");
    else if (line.includes("|")) cols = line.split("|");
    else if (line.includes(";")) cols = line.split(";");
    else cols = line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/);
    cols = cols.map(c => c.replace(/^"|"$/g, "").trim()).filter(c => c !== "" || cols.length >= 3);
    if (cols.length < 2) continue;

    // Skip date column if present (e.g. plants.moonsite.co.il: "21/12/26 | שם | סוג א' | מובחר")
    let nameIdx = 0;
    if (/^\d{2}[./]\d{2}[./]\d{2,4}$/.test(cols[0]) || /^\d{4}-\d{2}-\d{2}$/.test(cols[0])) {
      nameIdx = 1;
    }
    const name = (cols[nameIdx] || "").replace(/\s+/g, " ").trim();
    if (!name || !/[\u0590-\u05FF]/.test(name)) continue;
    if (/^(תוצרת|שם ירק|שם פרי|שם מוצר|מוצר|תאריך)$/.test(name)) continue;

    // Extract numeric prices from remaining columns
    const nums = [];
    for (let i = nameIdx + 1; i < cols.length && nums.length < 2; i++) {
      const cleaned = cols[i].replace(/[^\d.,]/g, "").replace(",", "");
      const n = parseFloat(cleaned);
      if (cleaned === "") nums.push(null);
      else if (Number.isFinite(n) && n > 0 && n < 500) nums.push(Math.round(n * 100) / 100);
      else nums.push(null);
    }
    const gradeA = nums[0] ?? null;
    const premium = nums[1] ?? null;
    if (gradeA === null && premium === null) continue;
    if (seen.has(name)) continue;
    seen.add(name);

    let unit = "kg";
    let divisor = 1;
    if (name.includes("8 יחידות")) { unit = "unit"; divisor = 8; }
    else if (name.includes("יחידה") || name.includes("יח'")) unit = "unit";
    items.push({
      name,
      gradeA: gradeA !== null ? Math.round((gradeA / divisor) * 100) / 100 : null,
      premium: premium !== null ? Math.round((premium / divisor) * 100) / 100 : null,
      unit,
      ...(divisor > 1 ? { packNote: `מחושב מאריזה של ${divisor} יח׳` } : {}),
    });
  }
  return items;
}

/* ============ ACTIONS ============ */
async function applySinglePrice(id) {
  const p = prod(id);
  if (!p) return;
  const row = calcPricingRow(p);
  if (!(row.nextPrice > 0)) { toast("מחיר חייב להיות גדול מ-0"); return; }
  const oldPrice = p.price;
  await api("PUT", "/api/admin/product/" + id, { price: row.nextPrice }, true);
  PR.history.unshift({
    ts: Date.now(),
    label: `עדכון ידני · ${p.name}`,
    count: 1,
    changes: [{ id, name: p.name, oldPrice, newPrice: row.nextPrice }],
  });
  PR.history = PR.history.slice(0, 30);
  savePricingState();
  prUI.selected.delete(id);
  await loadAdmin();
  toast(`${p.name} עודכן ל-${fmt(row.nextPrice)} ✓`);
  render();
}

async function applyBulkPrices() {
  const rows = DB.products.map(calcPricingRow).filter(r => prUI.selected.has(r.p.id) && r.changed && r.nextPrice > 0);
  if (!rows.length) { toast("אין מוצרים מסומנים עם שינוי מחיר"); return; }

  const snapshot = {};
  for (const p of DB.products) snapshot[p.id] = p.price;

  prUI.applying = true;
  prUI.applyDone = 0;
  prUI.applyTotal = rows.length;
  render();

  const changes = [];
  let failed = 0;
  for (const row of rows) {
    try {
      await api("PUT", "/api/admin/product/" + row.p.id, { price: row.nextPrice }, true);
      changes.push({ id: row.p.id, name: row.p.name, oldPrice: row.p.price, newPrice: row.nextPrice });
    } catch (e) {
      failed++;
    }
    prUI.applyDone++;
    const prog = $("#pr-prog-txt");
    const bar = $("#pr-prog-bar");
    if (prog) prog.textContent = `מעדכן ${prUI.applyDone}/${prUI.applyTotal}…`;
    if (bar) bar.style.width = `${(prUI.applyDone / prUI.applyTotal) * 100}%`;
  }

  prUI.applying = false;
  if (changes.length) {
    PR.lastSnapshot = { ts: Date.now(), prices: snapshot };
    PR.history.unshift({
      ts: Date.now(),
      label: `סנכרון מחירון יומי`,
      count: changes.length,
      changes,
    });
    PR.history = PR.history.slice(0, 30);
    savePricingState();
    await loadAdmin();
    syncDefaultSelection();
  }
  render();
  toast(failed ? `עודכנו ${changes.length}, נכשלו ${failed}` : `עודכנו ${changes.length} מחירים בחנות ✓`);
}

async function rollbackLastSnapshot() {
  const snap = PR.lastSnapshot;
  if (!snap || !snap.prices) return;
  const targets = DB.products.filter(p => typeof snap.prices[p.id] === "number" && Math.abs(snap.prices[p.id] - p.price) >= 0.01);
  if (!targets.length) { toast("המחירים כבר תואמים לשחזור"); return; }
  if (!confirm(`לשחזר ${targets.length} מחירים לפני העדכון האחרון?`)) return;

  prUI.applying = true;
  prUI.applyDone = 0;
  prUI.applyTotal = targets.length;
  render();
  const changes = [];
  for (const p of targets) {
    const oldP = p.price;
    const newP = snap.prices[p.id];
    try {
      await api("PUT", "/api/admin/product/" + p.id, { price: newP }, true);
      changes.push({ id: p.id, name: p.name, oldPrice: oldP, newPrice: newP });
    } catch (e) {}
    prUI.applyDone++;
  }
  prUI.applying = false;
  PR.lastSnapshot = null;
  if (changes.length) {
    PR.history.unshift({ ts: Date.now(), label: "שחזור מחירים קודמים", count: changes.length, changes });
    PR.history = PR.history.slice(0, 30);
  }
  savePricingState();
  await loadAdmin();
  syncDefaultSelection();
  render();
  toast(`שוחזרו ${changes.length} מחירים ✓`);
}

function exportRulesJson() {
  const blob = new Blob([JSON.stringify(PR, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `yarkania-pricing-rules-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  toast("הגדרות יוצאו ✓");
}

function handleImportRulesFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const j = JSON.parse(String(reader.result));
      if (typeof j !== "object" || !j) throw new Error("קובץ לא תקין");
      PR = { ...defaultPricingState(), ...j, rules: j.rules || {}, history: Array.isArray(j.history) ? j.history : [] };
      savePricingState();
      syncDefaultSelection();
      prUI.modalMsg = "הגדרות התמחור יובאו בהצלחה ✓";
      prUI.modalErr = "";
      render();
    } catch (err) {
      prUI.modalErr = "שגיאה בקריאת הקובץ: " + err.message;
      render();
    }
  };
  reader.readAsText(file, "utf-8");
}

/* ============ RENDER HELPERS ============ */
function marketOptionsHtml(selectedKey, allItems) {
  const groups = {};
  for (const it of allItems) {
    (groups[it.source] = groups[it.source] || []).push(it);
  }
  let html = `<option value="">אוטומטי (לפי ברירת מחדל)</option><option value="__none__" ${selectedKey === "__none__" ? "selected" : ""}>ללא קישור</option>`;
  for (const [src, list] of Object.entries(groups)) {
    const label = `${SOURCE_LABELS[src] || src} (${heDate(MARKET.sources[src]?.date)})`;
    html += `<optgroup label="${esc(label)}">`;
    for (const it of list) {
      const info = [it.gradeA !== null ? `א׳ ${fmt(it.gradeA)}` : "", it.premium !== null ? `מובחר ${fmt(it.premium)}` : ""].filter(Boolean).join(" / ");
      html += `<option value="${esc(it.key)}" ${selectedKey === it.key ? "selected" : ""}>${esc(it.name)} — ${info}</option>`;
    }
    html += `</optgroup>`;
  }
  return html;
}

function filteredPricingRows() {
  const rows = DB.products.map(calcPricingRow);
  const q = prUI.q.trim();
  const filtered = rows.filter(r => {
    if (q && !r.p.name.includes(q) && !(r.match?.name || "").includes(q)) return false;
    if (prUI.filter === "changed") return r.changed;
    if (prUI.filter === "veg") return r.p.cat === "veg";
    if (prUI.filter === "fruit") return r.p.cat === "fruit";
    if (prUI.filter === "auto") return r.mode !== "manual" && r.status === "ok";
    if (prUI.filter === "manual") return r.mode === "manual";
    if (prUI.filter === "unmapped") return r.status === "unmapped" && r.mode !== "manual";
    return true;
  });

  filtered.sort((a, b) => {
    if (prUI.sort === "name") return a.p.name.localeCompare(b.p.name, "he");
    if (prUI.sort === "delta") return Math.abs(b.delta) - Math.abs(a.delta);
    if (prUI.sort === "pa") return a.nextPrice - b.nextPrice;
    if (prUI.sort === "pd") return b.nextPrice - a.nextPrice;
    // default: changed first, then unmapped, then by name
    return (b.changed - a.changed) || (Math.abs(b.delta) - Math.abs(a.delta)) || a.p.name.localeCompare(b.p.name, "he");
  });
  return filtered;
}

function renderDeltaPill(row) {
  if (!row.changed) return `<span class="pr-delta eq">ללא שינוי</span>`;
  const cls = row.delta > 0 ? "up" : "dn";
  const arrow = row.delta > 0 ? "↑" : "↓";
  return `<span class="pr-delta ${cls}">${arrow} ${fmtSigned(row.delta)}</span>`;
}

function renderRowInlineValue(row) {
  if (row.mode === "manual") {
    const val = row.nextPrice;
    return `<div class="pr-val-wrap"><span class="pr-pfx">₪</span><input type="number" inputmode="decimal" step="0.1" min="0.1" value="${val}" data-pr-manual="${row.p.id}" aria-label="מחיר ידני ל${esc(row.p.name)}"></div>`;
  }
  if (row.mode === "default") {
    return `<div class="pr-val-ro">${fmtFactorBadge(row)}<small>ברירת מחדל</small></div>`;
  }
  const unit = row.mode === "pct" ? "%" : "₪";
  const val = row.rule.value ?? PR.defaultValue;
  return `<div class="pr-val-wrap"><span class="pr-pfx">${unit}</span><input type="number" inputmode="decimal" step="${row.mode === "pct" ? "1" : "0.5"}" min="-50" max="500" value="${val}" data-pr-val="${row.p.id}" aria-label="פקטור ל${esc(row.p.name)}"></div>`;
}

function renderModeSeg(row, compact = false) {
  const opts = [
    ["default", compact ? "אוטו׳" : "אוטומטי", "מחיר סיטונאי + פקטור ברירת המחדל"],
    ["pct", compact ? "%" : "% אישי", "פקטור באחוזים למוצר זה"],
    ["fix", compact ? "₪" : "₪ אישי", "תוספת קבועה בשקלים למוצר זה"],
    ["manual", "ידני", "מחיר קבוע ללא עדכון מהמחירון"],
  ];
  return `<div class="pr-seg" role="group" aria-label="מצב תמחור ל${esc(row.p.name)}">${opts.map(([k, l, tip]) =>
    `<button type="button" class="${row.mode === k ? "on" : ""}" data-pr-mode="${row.p.id}:${k}" title="${tip}">${l}</button>`
  ).join("")}</div>`;
}

function renderPricingTableRows(rows, allItems) {
  if (!rows.length) {
    return `<tr><td colspan="7" class="pr-empty-cell">לא נמצאו מוצרים בסינון הנוכחי</td></tr>`;
  }
  return rows.map(row => {
    const p = row.p;
    const chk = prUI.selected.has(p.id);
    const tierNote = row.match ? `${row.match.sourceLabel} · ${TIER_LABELS[row.tierInfo?.usedTier] || ""}` : "";
    const packNote = row.match?.packNote ? ` · ${row.match.packNote}` : "";
    return `<tr class="pr-row ${row.changed ? "is-chg" : ""} ${row.status === "unmapped" && row.mode !== "manual" ? "is-unmap" : ""}" data-pr-tr="${p.id}">
      <td class="pr-col-chk"><input type="checkbox" data-pr-chk="${p.id}" ${chk ? "checked" : ""} ${!row.changed ? "title=\"אין שינוי במחיר\"" : ""} aria-label="בחר ${esc(p.name)}"></td>
      <td class="pr-col-prod">
        <div class="pr-prod-cell">
          <img loading="lazy" decoding="async" src="${p.img}" alt="">
          <div>
            <a href="#/admin/products/${p.id}" class="pr-pname">${esc(p.name)}</a>
            <div class="pr-pmeta">${p.cat === "veg" ? "ירק" : "פרי"} · ${p.unit === "kg" ? "לק״ג" : "ליח׳"}${p.sale ? ` · <span class="pr-sale-tag">מבצע ${Math.round(p.sale * 100)}%</span>` : ""}</div>
          </div>
        </div>
      </td>
      <td class="pr-col-map">
        <select class="pr-map-sel" data-pr-map="${p.id}" aria-label="התאמה למחירון עבור ${esc(p.name)}">${marketOptionsHtml(row.rule.mapKey || "", allItems)}</select>
        <div class="pr-base-line">
          ${row.basePrice !== null
            ? `<span class="pr-base-num" data-pr-base-badge="${p.id}">${fmt(row.basePrice)}</span> <small>${esc(row.hasBaseOverride ? "מחיר בסיס ידני" : tierNote + packNote)}</small>`
            : `<small class="pr-warn-txt">אין התאמה במחירון היום</small>`}
          ${row.hasBaseOverride ? `<button type="button" class="pr-link-btn" data-pr-clrbase="${p.id}">איפוס</button>` : ""}
        </div>
      </td>
      <td class="pr-col-mode">
        ${renderModeSeg(row, true)}
      </td>
      <td class="pr-col-val">
        <div data-pr-valslot="${p.id}">${renderRowInlineValue(row)}</div>
        ${row.mode !== "manual" ? `<div class="pr-ov-wrap"><input type="number" inputmode="decimal" step="0.1" min="0" placeholder="עלות ₪" value="${row.hasBaseOverride ? row.rule.baseOverride : ""}" data-pr-base="${p.id}" title="דריסת מחיר סיטונאי (אופציונלי)"></div>` : ""}
      </td>
      <td class="pr-col-price">
        <div class="pr-price-cell">
          <b class="pr-next" data-pr-next="${p.id}">${fmt(row.nextPrice)}</b>
          <div class="pr-cur">כיום ${fmt(p.price)}</div>
          <div data-pr-delta="${p.id}">${renderDeltaPill(row)}</div>
          ${row.marginPct !== null ? `<small class="pr-mgn" data-pr-mgn="${p.id}">מרווח <bdi dir="ltr">${row.marginPct >= 0 ? "+" : ""}${Math.round(row.marginPct)}%</bdi></small>` : `<small class="pr-mgn" data-pr-mgn="${p.id}"></small>`}
        </div>
      </td>
      <td class="pr-col-act">
        <button type="button" class="btn ${row.changed ? "" : "alt"} pr-apply-one" data-pr-one="${p.id}" ${!row.changed || prUI.applying ? "disabled" : ""} title="עדכן מוצר זה בחנות">${row.changed ? "עדכן" : "מעודכן"}</button>
      </td>
    </tr>`;
  }).join("");
}

function renderPricingCards(rows, allItems) {
  if (!rows.length) {
    return `<div class="empty">לא נמצאו מוצרים בסינון הנוכחי</div>`;
  }
  return rows.map(row => {
    const p = row.p;
    const chk = prUI.selected.has(p.id);
    return `<article class="pr-card ${row.changed ? "is-chg" : ""} ${row.status === "unmapped" && row.mode !== "manual" ? "is-unmap" : ""}" data-pr-card="${p.id}">
      <div class="pr-card-top">
        <input type="checkbox" class="pr-big-chk" data-pr-chk="${p.id}" ${chk ? "checked" : ""} aria-label="בחר ${esc(p.name)}">
        <img loading="lazy" decoding="async" src="${p.img}" alt="">
        <div class="pr-card-title">
          <b>${esc(p.name)}</b>
          <small>${p.cat === "veg" ? "ירק" : "פרי"} · ${p.unit === "kg" ? "לק״ג" : "ליח׳"}${row.basePrice !== null ? ` · סיטונאי ${fmt(row.basePrice)}` : " · ללא התאמה"}</small>
        </div>
        <div class="pr-card-price">
          <b data-pr-next-m="${p.id}">${fmt(row.nextPrice)}</b>
          <small>כיום ${fmt(p.price)}</small>
          <div data-pr-delta-m="${p.id}">${renderDeltaPill(row)}</div>
        </div>
      </div>
      <div class="pr-card-mid">
        <select class="pr-map-sel" data-pr-map="${p.id}" aria-label="קישור למחירון עבור ${esc(p.name)}">${marketOptionsHtml(row.rule.mapKey || "", allItems)}</select>
        ${row.match?.packNote ? `<small class="pr-pack-note">ℹ ${esc(row.match.packNote)}</small>` : ""}
      </div>
      <div class="pr-card-bot">
        ${renderModeSeg(row, true)}
        <div class="pr-card-inputs">
          <div data-pr-valslot-m="${p.id}" class="pr-card-val">${renderRowInlineValue(row)}</div>
          <button type="button" class="btn ${row.changed ? "" : "alt"} pr-apply-one" data-pr-one="${p.id}" ${!row.changed || prUI.applying ? "disabled" : ""}>${row.changed ? "עדכן" : "מעודכן"}</button>
        </div>
      </div>
    </article>`;
  }).join("");
}

function renderPricingModal() {
  if (!prUI.modal) return "";
  const tabs = [
    ["import", "הדבקה / CSV"],
    ["settings", "מקור וגיבוי"],
    ["history", `היסטוריה (${PR.history.length})`],
  ];
  let body = "";
  if (prUI.modal === "import") {
    const matchedCount = prUI.importParsed.filter(it =>
      Object.values(DEFAULT_MAP).some(dm => dm[prUI.importSrc] === it.name)
    ).length;
    body = `
      <p class="pr-mhelp">העתיקו והדביקו טבלה מאתר <a href="https://plants.moonsite.co.il/" target="_blank" rel="noopener">מועצת הצמחים</a> או <a href="https://prices.moag.gov.il/" target="_blank" rel="noopener">משרד החקלאות (תוצרת הארץ)</a>, או העלו קובץ CSV/TXT. המערכת מזהה אוטומטית שמות, מחיר סוג א׳ ומחיר מובחר.</p>
      <div class="fl">
        <label>מקור המחירון
          <select id="pr-imp-src">
            <option value="moag" ${prUI.importSrc === "moag" ? "selected" : ""}>משרד החקלאות (תוצרת הארץ)</option>
            <option value="plants" ${prUI.importSrc === "plants" ? "selected" : ""}>מועצת הצמחים (תקליט ירקות)</option>
          </select>
        </label>
        <label>תאריך המחירון
          <input type="date" id="pr-imp-date" value="${esc(prUI.importDate || new Date().toISOString().slice(0, 10))}">
        </label>
        <label class="w">העלאת קובץ CSV / TXT (אופציונלי)
          <input type="file" id="pr-imp-file" accept=".csv,.tsv,.txt,text/csv,text/plain">
        </label>
        <label class="w">או הדביקו שורות מהטבלה כאן
          <textarea id="pr-imp-text" rows="5" placeholder="21/12/26&#9;מלפפון חממה&#9;15.00&#9;&#10;עגבניות אשכולות&#9;8.00&#9;9.05">${esc(prUI.importText)}</textarea>
        </label>
      </div>
      <div class="row2" style="margin-top:10px">
        <button type="button" class="btn alt" data-pr-act="parse-imp">ניתוח ותצוגה מקדימה</button>
        ${prUI.importParsed.length ? `<button type="button" class="btn" data-pr-act="save-imp">שמור ${prUI.importParsed.length} פריטים (${matchedCount} מותאמים)</button>` : ""}
      </div>
      ${prUI.importParsed.length ? `<div class="tw" style="margin-top:12px;max-height:220px"><table class="t"><tr><th>שם</th><th>סוג א׳</th><th>מובחר</th></tr>${prUI.importParsed.slice(0, 40).map(it => `<tr><td>${esc(it.name)}</td><td>${it.gradeA !== null ? fmt(it.gradeA) : "—"}</td><td>${it.premium !== null ? fmt(it.premium) : "—"}</td></tr>`).join("")}</table></div>` : ""}`;
  } else if (prUI.modal === "settings") {
    body = `
      <div class="fl">
        <label class="w">כתובת Feed JSON חיצונית (אופציונלי · ברירת מחדל: data/daily-prices.json)
          <input type="url" dir="ltr" id="pr-feed-url" placeholder="https://your-worker.workers.dev/daily-prices.json" value="${esc(PR.feedUrl || "")}">
        </label>
      </div>
      <p class="pr-mhelp">כדי שהמחירון יתעדכן אוטומטית כל בוקר ישירות מול השווקים הסיטונאיים, ניתן להריץ את הסקריפט <code>scripts/fetch-daily-prices.py</code> ב-cron / GitHub Actions, או לחבר כתובת Worker proxy שתחזיר JSON בפורמט תואם.</p>
      <div class="row2" style="margin-top:8px">
        <button type="button" class="btn" data-pr-act="save-feed">שמירת מקור</button>
      </div>
      <hr class="pr-hr">
      <h4 style="margin:0 0 8px">גיבוי ושחזור חוקי תמחור</h4>
      <p class="pr-mhelp">חוקי הפקטורים וההתאמות נשמרים בדפדפן הנוכחי. מומלץ לייצא גיבוי לפני מעבר למכשיר אחר.</p>
      <div class="row2">
        <button type="button" class="btn alt" data-pr-act="export-rules">ייצוא חוקים (JSON)</button>
        <label class="btn alt pr-file-btn">ייבוא חוקים<input type="file" id="pr-rules-file" accept=".json,application/json" hidden></label>
      </div>`;
  } else {
    body = PR.history.length
      ? `<div class="pr-hist">${PR.history.map(h => `
        <div class="pr-hist-item">
          <div class="row2" style="justify-content:space-between"><b>${esc(h.label)}</b><small>${dt(h.ts)}</small></div>
          <small style="color:var(--mut)">${h.count} מוצרים עודכנו:</small>
          <div class="pr-hist-list">${(h.changes || []).slice(0, 8).map(c => `<span>${esc(c.name)}: ${fmt(c.oldPrice)} → <b>${fmt(c.newPrice)}</b></span>`).join("")}${h.changes?.length > 8 ? `<span>+${h.changes.length - 8} נוספים</span>` : ""}</div>
        </div>`).join("")}</div>`
      : `<div class="empty">עדיין לא בוצעו עדכוני מחירים מהמסך הזה.</div>`;
  }

  return `<div class="pr-modal-ov" data-pr-ov="1">
    <div class="pr-modal">
      <header>
        <h3>ניהול מחירון יומי</h3>
        <button type="button" class="x" data-pr-act="close-modal" aria-label="סגור">×</button>
      </header>
      <div class="pr-mtabs">${tabs.map(([k, l]) => `<button type="button" class="${prUI.modal === k ? "on" : ""}" data-pr-modal="${k}">${l}</button>`).join("")}</div>
      <div class="pr-mbody">
        ${body}
        ${prUI.modalMsg ? `<div class="msg ok" style="margin-top:10px">${esc(prUI.modalMsg)}</div>` : ""}
        ${prUI.modalErr ? `<div class="msg err" style="margin-top:10px">${esc(prUI.modalErr)}</div>` : ""}
      </div>
    </div>
  </div>`;
}

function aPrices() {
  if (!MARKET.loaded && !MARKET.err) {
    loadMarketData().then(() => { if (location.hash.includes("/prices")) render(); });
  }

  const allItems = allMarketItems();
  const allRows = DB.products.map(calcPricingRow);
  const rows = filteredPricingRows();
  const changedRows = allRows.filter(r => r.changed);
  const linkedCount = allRows.filter(r => r.match || r.hasBaseOverride).length;
  const manualCount = allRows.filter(r => r.mode === "manual").length;
  const margins = allRows.filter(r => r.marginPct !== null).map(r => r.marginPct);
  const avgMargin = margins.length ? margins.reduce((a, b) => a + b, 0) / margins.length : null;
  const selectedChanged = allRows.filter(r => prUI.selected.has(r.p.id) && r.changed);
  const allVisibleSelected = rows.length > 0 && rows.every(r => prUI.selected.has(r.p.id));

  const moag = MARKET.sources.moag;
  const plants = MARKET.sources.plants;
  const moagDate = moag?.date;
  const plantsDate = plants?.date;
  const lastSyncStr = MARKET.updatedAt ? new Date(MARKET.updatedAt).toLocaleString("he-IL", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" }) : "";

  const sampleRow = allRows.find(r => r.p.id === "tomato" && r.basePrice) || allRows.find(r => r.basePrice && r.mode !== "manual");
  let sampleHtml = "";
  if (sampleRow && sampleRow.basePrice) {
    const rawDemo = PR.defaultMode === "fix"
      ? sampleRow.basePrice + Number(PR.defaultValue)
      : sampleRow.basePrice * (1 + Number(PR.defaultValue) / 100);
    const finDemo = roundPrice(rawDemo);
    const fTxt = PR.defaultMode === "fix" ? `+₪${PR.defaultValue}` : `+${PR.defaultValue}%`;
    sampleHtml = `<div class="pr-formula" id="pr-formula">
      <span class="pr-fl-lbl">דוגמה חיה:</span>
      <span>${esc(sampleRow.p.name)} (<bdi dir="ltr">${fmt(sampleRow.basePrice)}</bdi> סיטונאי${sampleRow.match ? ` · ${esc(sampleRow.match.sourceLabel)}` : ""})</span>
      <span class="pr-fl-op">←</span>
      <span class="pr-fl-chip"><bdi dir="ltr">${fTxt}</bdi></span>
      <span class="pr-fl-op">←</span>
      <span><bdi dir="ltr">${fmt(rawDemo)}</bdi></span>
      <span class="pr-fl-op">←</span>
      <b class="pr-fl-res"><bdi dir="ltr">${fmt(finDemo)}</bdi> באתר</b>
    </div>`;
  }

  return `
  <div class="pr-page">
    <div class="pr-head">
      <div>
        <h1>מחירון יומי</h1>
        <p class="pr-subtitle">מחירים מתעדכנים מול המחירונים הסיטונאיים של מועצת הצמחים ומשרד החקלאות, בתוספת הפקטור שהגדרת.</p>
      </div>
      <div class="pr-head-actions">
        <button type="button" class="btn alt" data-pr-modal="import">ייבוא טבלה</button>
        <button type="button" class="btn alt" data-pr-modal="history">היסטוריה</button>
        <button type="button" class="btn alt" data-pr-modal="settings" aria-label="הגדרות מקור">⚙</button>
        <button type="button" class="btn" data-pr-act="sync-market" ${MARKET.loading ? "disabled" : ""}>↻ רענון</button>
      </div>
    </div>

    <div class="pr-feed-strip" aria-label="מקורות נתונים סיטונאיים">
      <a class="pr-feed-card ${plantsDate ? "live" : ""}" href="https://plants.moonsite.co.il/" target="_blank" rel="noopener">
        <div class="pr-fc-top">
          <span class="pr-fc-dot ${plantsDate ? "live" : ""}"></span>
          <b>מועצת הצמחים · תקליט ירקות</b>
          <span class="pr-fc-ext">↖</span>
        </div>
        <div class="pr-fc-meta">${plantsDate ? `מחירון ${heDate(plantsDate)} · ${(plants.items || []).length} פריטים · משיכה אוטומטית יומית` : (MARKET.loading ? "טוען נתונים…" : "לא נטען")}</div>
      </a>
      <a class="pr-feed-card ${moagDate ? "snap" : ""}" href="https://prices.moag.gov.il/" target="_blank" rel="noopener">
        <div class="pr-fc-top">
          <span class="pr-fc-dot ${moagDate ? "snap" : ""}"></span>
          <b>משרד החקלאות · תוצרת הארץ</b>
          <span class="pr-fc-ext">↖</span>
        </div>
        <div class="pr-fc-meta">${moagDate ? `מחירון ${heDate(moagDate)} · ${(moag.items || []).length} פריטים (פירות וירקות) · עדכון דרך ייבוא/סקריפט` : (MARKET.loading ? "טוען נתונים…" : "לא נטען")}</div>
      </a>
    </div>
    ${MARKET.err ? `<div class="pr-src-badge err">${esc(MARKET.err)}</div>` : ""}
    ${lastSyncStr ? `<div class="pr-sync-note">קריאת קובץ מחירון אחרונה: <b>${esc(lastSyncStr)}</b> · <a href="data/daily-prices.json" target="_blank" rel="noopener">צפייה בנתונים הגולמיים (JSON)</a></div>` : ""}

    <div class="pr-kpis">
      <div class="kpi"><small>מקושרים למחירון</small><b><bdi dir="ltr">${linkedCount}<span class="pr-kpi-sub">/${allRows.length}</span></bdi></b></div>
      <div class="kpi"><small>מוצרים עם שינוי מחיר</small><b style="color:${changedRows.length ? "var(--o)" : "var(--g)"}">${changedRows.length}</b></div>
      <div class="kpi"><small>ממוצע מרווח</small><b>${avgMargin !== null ? `<bdi dir="ltr">+${Math.round(avgMargin * 10) / 10}%</bdi>` : "—"}</b></div>
      <div class="kpi"><small>במצב ידני</small><b>${manualCount}</b></div>
    </div>

    <section class="panel pr-global">
      <div class="pr-global-top" data-pr-act="toggle-rules">
        <div>
          <h3>הגדרת פקטור אוטומטי (ברירת מחדל לכל המוצרים)</h3>
          <small class="pr-gsum">כל שינוי כאן מחשב מחדש את כל המוצרים במצב <b>אוטו׳</b> · כרגע: <b id="pr-gsum-val"><bdi dir="ltr">${PR.defaultMode === "fix" ? `+₪${PR.defaultValue}` : `+${PR.defaultValue}%`}</bdi></b> · ${esc(ROUND_LABELS[PR.rounding])}</small>
        </div>
        <span class="pr-chev ${prUI.rulesOpen ? "open" : ""}">⌄</span>
      </div>
      <div class="pr-global-body ${prUI.rulesOpen ? "open" : ""}">
        <div class="pr-global-grid">
          <label>סוג פקטור
            <div class="pr-seg lg">
              <button type="button" class="${PR.defaultMode === "pct" ? "on" : ""}" data-pr-gmode="pct">% אחוזים</button>
              <button type="button" class="${PR.defaultMode === "fix" ? "on" : ""}" data-pr-gmode="fix">₪ שקלים</button>
            </div>
          </label>
          <label>ערך פקטור (${PR.defaultMode === "pct" ? "%" : "₪"})
            <div class="pr-def-input">
              <input type="number" inputmode="decimal" step="${PR.defaultMode === "pct" ? "1" : "0.5"}" min="-50" max="500" id="pr-def-val" value="${PR.defaultValue}">
              <div class="pr-presets">
                ${(PR.defaultMode === "pct" ? [15, 20, 25, 30, 40] : [2, 3, 4, 5]).map(n =>
                  `<button type="button" class="${Number(PR.defaultValue) === n ? "on" : ""}" data-pr-preset="${n}">${PR.defaultMode === "pct" ? n + "%" : "₪" + n}</button>`
                ).join("")}
              </div>
            </div>
          </label>
          <label>עיגול מחירים לצרכן
            <select id="pr-rounding">${Object.entries(ROUND_LABELS).map(([k, l]) => `<option value="${k}" ${PR.rounding === k ? "selected" : ""}>${l}</option>`).join("")}</select>
          </label>
          <label>רמת איכות במחירון
            <select id="pr-tier">${Object.entries(TIER_LABELS).map(([k, l]) => `<option value="${k}" ${PR.tier === k ? "selected" : ""}>${l}</option>`).join("")}</select>
          </label>
          <label>מקור מועדף
            <select id="pr-srcpref">${Object.entries(PREF_LABELS).map(([k, l]) => `<option value="${k}" ${PR.sourcePref === k ? "selected" : ""}>${l}</option>`).join("")}</select>
          </label>
        </div>
        ${sampleHtml}
        <div class="pr-global-foot">
          <button type="button" class="btn alt" data-pr-act="reset-all-default">איפוס כל המוצרים לברירת מחדל</button>
          <button type="button" class="btn alt" data-pr-act="select-changed">סמן את כל השינויים (${changedRows.length})</button>
          ${PR.lastSnapshot ? `<button type="button" class="btn alt" data-pr-act="rollback" style="color:var(--r)">↶ שחזר מחירים קודמים</button>` : ""}
        </div>
      </div>
    </section>

    <div class="pr-toolbar">
      <input type="search" id="pr-q" placeholder="🔍 חיפוש מוצר או פריט במחירון…" value="${esc(prUI.q)}">
      <select id="pr-sort" aria-label="מיון">
        <option value="changed" ${prUI.sort === "changed" ? "selected" : ""}>מיון: שינויים קודם</option>
        <option value="delta" ${prUI.sort === "delta" ? "selected" : ""}>מיון: פער גדול ביותר</option>
        <option value="name" ${prUI.sort === "name" ? "selected" : ""}>מיון: א׳–ת׳</option>
        <option value="pa" ${prUI.sort === "pa" ? "selected" : ""}>מחיר: מהזול ליקר</option>
        <option value="pd" ${prUI.sort === "pd" ? "selected" : ""}>מחיר: מהיקר לזול</option>
      </select>
    </div>

    <div class="tabs pr-ftabs">
      ${[
        ["all", `הכל (${allRows.length})`],
        ["changed", `לעדכון (${changedRows.length})`],
        ["veg", "ירקות"],
        ["fruit", "פירות"],
        ["auto", "אוטומטי"],
        ["manual", `ידני (${manualCount})`],
        ["unmapped", `ללא התאמה (${allRows.filter(r => r.status === "unmapped" && r.mode !== "manual").length})`],
      ].map(([k, l]) => `<button type="button" class="tab ${prUI.filter === k ? "on" : ""}" data-pr-flt="${k}">${l}</button>`).join("")}
    </div>

    <div class="pr-legend"><b>אוטו׳</b> = סיטונאי + פקטור ברירת מחדל · <b>%</b> / <b>₪</b> = פקטור אישי למוצר · <b>ידני</b> = מחיר קבוע ללא סנכרון</div>

    <div class="pr-desk tw">
      <table class="t pr-table">
        <thead>
          <tr>
            <th class="pr-col-chk"><input type="checkbox" id="pr-chk-all" ${allVisibleSelected ? "checked" : ""} aria-label="בחר הכל"></th>
            <th>מוצר</th>
            <th>פריט במחירון הסיטונאי</th>
            <th>מצב תמחור</th>
            <th>ערך / עלות</th>
            <th>מחיר סופי</th>
            <th></th>
          </tr>
        </thead>
        <tbody id="pr-tbody">${renderPricingTableRows(rows, allItems)}</tbody>
      </table>
    </div>

    <div class="pr-mob-list" id="pr-mob-list">${renderPricingCards(rows, allItems)}</div>

    <div class="pr-spacer"></div>
  </div>

  ${selectedChanged.length || prUI.applying ? `
  <div class="pr-bulkbar">
    ${prUI.applying ? `
      <div class="pr-bulk-prog">
        <b id="pr-prog-txt">מעדכן ${prUI.applyDone}/${prUI.applyTotal}…</b>
        <div class="bar"><i id="pr-prog-bar" style="width:${prUI.applyTotal ? (prUI.applyDone / prUI.applyTotal) * 100 : 0}%"></i></div>
      </div>
    ` : `
      <div class="pr-bulk-info">
        <b>${selectedChanged.length} מחירים מוכנים לעדכון</b>
        <small>שינוי ממוצע: ${fmtSigned(selectedChanged.reduce((a, r) => a + r.delta, 0) / selectedChanged.length)}</small>
      </div>
      <div class="pr-bulk-btns">
        <button type="button" class="btn alt" data-pr-act="clear-sel">נקה בחירה</button>
        <button type="button" class="btn" data-pr-act="apply-bulk">עדכון ${selectedChanged.length} בחנות</button>
      </div>
    `}
  </div>` : ""}

  ${renderPricingModal()}`;
}

/* ============ IN-PLACE ROW REFRESH (keeps focus!) ============ */
function refreshPricingRowLive(id) {
  const p = prod(id);
  if (!p) return;
  const row = calcPricingRow(p);
  if (row.changed) prUI.selected.add(id);
  else prUI.selected.delete(id);

  // Update desktop & mobile price/delta/margin slots without tearing down the active input
  const nextEl = document.querySelector(`[data-pr-next="${id}"]`);
  if (nextEl) nextEl.textContent = fmt(row.nextPrice);
  const nextElM = document.querySelector(`[data-pr-next-m="${id}"]`);
  if (nextElM) nextElM.textContent = fmt(row.nextPrice);
  const deltaEl = document.querySelector(`[data-pr-delta="${id}"]`);
  if (deltaEl) deltaEl.innerHTML = renderDeltaPill(row);
  const deltaElM = document.querySelector(`[data-pr-delta-m="${id}"]`);
  if (deltaElM) deltaElM.innerHTML = renderDeltaPill(row);
  const mgnEl = document.querySelector(`[data-pr-mgn="${id}"]`);
  if (mgnEl) mgnEl.innerHTML = row.marginPct !== null ? `מרווח <bdi dir="ltr">${row.marginPct >= 0 ? "+" : ""}${Math.round(row.marginPct)}%</bdi>` : "";
  const baseBadge = document.querySelector(`[data-pr-base-badge="${id}"]`);
  if (baseBadge && row.basePrice !== null) baseBadge.textContent = fmt(row.basePrice);

  const tr = document.querySelector(`[data-pr-tr="${id}"]`);
  if (tr) tr.classList.toggle("is-chg", row.changed);
  const card = document.querySelector(`[data-pr-card="${id}"]`);
  if (card) card.classList.toggle("is-chg", row.changed);

  document.querySelectorAll(`[data-pr-one="${id}"]`).forEach(btn => {
    btn.disabled = !row.changed || prUI.applying;
    btn.classList.toggle("alt", !row.changed);
    btn.textContent = row.changed ? "עדכן" : "מעודכן";
  });
  document.querySelectorAll(`[data-pr-chk="${id}"]`).forEach(cb => {
    cb.checked = prUI.selected.has(id);
  });

  // Update bulk bar live (count, avg delta, and visibility)
  const selectedChanged = DB.products.map(calcPricingRow).filter(r => prUI.selected.has(r.p.id) && r.changed);
  let bar = document.querySelector(".pr-bulkbar");
  if (!selectedChanged.length && !prUI.applying) {
    if (bar) bar.style.display = "none";
  } else if (selectedChanged.length && !prUI.applying) {
    const avg = fmtSignedText(selectedChanged.reduce((a, r) => a + r.delta, 0) / selectedChanged.length);
    if (!bar) {
      bar = document.createElement("div");
      bar.className = "pr-bulkbar";
      bar.innerHTML = `<div class="pr-bulk-info"><b></b><small></small></div><div class="pr-bulk-btns"><button type="button" class="btn alt" data-pr-act="clear-sel">נקה בחירה</button><button type="button" class="btn" data-pr-act="apply-bulk"></button></div>`;
      const main = document.querySelector(".main");
      if (main) main.appendChild(bar);
    }
    bar.style.display = "";
    const barInfo = bar.querySelector(".pr-bulk-info b");
    const barSub = bar.querySelector(".pr-bulk-info small");
    const barBtn = bar.querySelector(`[data-pr-act="apply-bulk"]`);
    if (barInfo) barInfo.textContent = `${selectedChanged.length} מחירים מוכנים לעדכון`;
    if (barSub) barSub.innerHTML = `שינוי ממוצע: <bdi dir="ltr">${avg}</bdi>`;
    if (barBtn) barBtn.textContent = `עדכון ${selectedChanged.length} בחנות`;
  }
}

/* ============ EVENTS ============ */
document.addEventListener("click", e => {
  if (e.target && e.target.dataset && e.target.dataset.prOv) {
    prUI.modal = "";
    render();
    return;
  }
  const t = e.target.closest("[data-pr-act],[data-pr-mode],[data-pr-one],[data-pr-gmode],[data-pr-preset],[data-pr-flt],[data-pr-modal],[data-pr-clrbase]");
  if (!t) return;
  const d = t.dataset;

  if (d.prMode) {
    const [id, mode] = d.prMode.split(":");
    const p = prod(id);
    if (!p) return;
    const cur = calcPricingRow(p);
    const patch = { mode };
    if (mode === "manual") {
      patch.manualPrice = cur.nextPrice || p.price;
    } else if (mode === "pct") {
      patch.value = cur.rule.mode === "pct" ? cur.rule.value : (PR.defaultMode === "pct" ? PR.defaultValue : 20);
    } else if (mode === "fix") {
      patch.value = cur.rule.mode === "fix" ? cur.rule.value : (PR.defaultMode === "fix" ? PR.defaultValue : 3);
    }
    setRule(id, patch);
    const r2 = calcPricingRow(p);
    if (r2.changed) prUI.selected.add(id); else prUI.selected.delete(id);
    render();
    return;
  }

  if (d.prOne) {
    run(() => applySinglePrice(d.prOne));
    return;
  }

  if (d.prGmode) {
    PR.defaultMode = d.prGmode;
    if (d.prGmode === "pct" && PR.defaultValue <= 10) PR.defaultValue = 20;
    if (d.prGmode === "fix" && PR.defaultValue >= 12) PR.defaultValue = 3;
    savePricingState();
    syncDefaultSelection();
    render();
    return;
  }

  if (d.prPreset !== undefined) {
    PR.defaultValue = Number(d.prPreset);
    savePricingState();
    syncDefaultSelection();
    render();
    return;
  }

  if (d.prFlt) {
    prUI.filter = d.prFlt;
    render();
    return;
  }

  if (d.prModal) {
    prUI.modal = d.prModal;
    prUI.modalMsg = "";
    prUI.modalErr = "";
    render();
    return;
  }

  if (d.prClrbase) {
    setRule(d.prClrbase, { baseOverride: null });
    syncDefaultSelection();
    render();
    return;
  }

  switch (d.prAct) {
    case "toggle-rules":
      prUI.rulesOpen = !prUI.rulesOpen;
      render();
      break;
    case "sync-market":
      run(async () => {
        await loadMarketData(true);
        syncDefaultSelection();
        render();
        toast(MARKET.err ? MARKET.err : "המחירון רוענן ✓");
      });
      break;
    case "select-changed":
      syncDefaultSelection();
      render();
      break;
    case "clear-sel":
      prUI.selected.clear();
      render();
      break;
    case "apply-bulk":
      run(applyBulkPrices);
      break;
    case "rollback":
      run(rollbackLastSnapshot);
      break;
    case "reset-all-default":
      if (!confirm("לאפס את כל הפקטורים האישיים והידניים לברירת המחדל?")) return;
      for (const id of Object.keys(PR.rules)) {
        PR.rules[id] = { ...PR.rules[id], mode: "default", baseOverride: null };
      }
      savePricingState();
      syncDefaultSelection();
      render();
      toast("אופס לברירת מחדל ✓");
      break;
    case "close-modal":
      prUI.modal = "";
      render();
      break;
    case "parse-imp": {
      const txt = $("#pr-imp-text")?.value || "";
      prUI.importText = txt;
      prUI.importSrc = $("#pr-imp-src")?.value || "moag";
      prUI.importDate = $("#pr-imp-date")?.value || new Date().toISOString().slice(0, 10);
      prUI.importParsed = parsePastedPrices(txt);
      prUI.modalErr = prUI.importParsed.length ? "" : "לא נמצאו שורות מחירים תקינות. ודאו שבכל שורה יש שם בעברית ומחיר.";
      prUI.modalMsg = prUI.importParsed.length ? `זוהו ${prUI.importParsed.length} פריטים לתצוגה מקדימה.` : "";
      render();
      break;
    }
    case "save-imp": {
      if (!prUI.importParsed.length) return;
      const src = prUI.importSrc;
      const date = prUI.importDate || new Date().toISOString().slice(0, 10);
      const entry = {
        label: SOURCE_LABELS[src] || src,
        url: src === "plants" ? "https://plants.moonsite.co.il/" : "https://prices.moag.gov.il/",
        date,
        scope: "יובא ידנית",
        items: prUI.importParsed,
      };
      MARKET.sources[src] = entry;
      MARKET.loaded = true;
      try {
        const cur = JSON.parse(localStorage.getItem("yk_market_override") || '{"sources":{}}');
        cur.sources = { ...(cur.sources || {}), [src]: entry };
        localStorage.setItem("yk_market_override", JSON.stringify(cur));
      } catch (e) {}
      syncDefaultSelection();
      prUI.modal = "";
      prUI.importParsed = [];
      prUI.importText = "";
      render();
      toast(`המחירון עודכן (${entry.items.length} פריטים) ✓`);
      break;
    }
    case "save-feed":
      PR.feedUrl = ($("#pr-feed-url")?.value || "").trim();
      savePricingState();
      prUI.modalMsg = "מקור הנתונים נשמר. לחצו 'רענון מחירון' לטעינה.";
      prUI.modalErr = "";
      render();
      break;
    case "export-rules":
      exportRulesJson();
      break;
  }
});

document.addEventListener("change", e => {
  const t = e.target;
  if (t.id === "pr-rounding") {
    PR.rounding = t.value;
    savePricingState();
    syncDefaultSelection();
    render();
  } else if (t.id === "pr-tier") {
    PR.tier = t.value;
    savePricingState();
    syncDefaultSelection();
    render();
  } else if (t.id === "pr-srcpref") {
    PR.sourcePref = t.value;
    savePricingState();
    syncDefaultSelection();
    render();
  } else if (t.id === "pr-sort") {
    prUI.sort = t.value;
    render();
  } else if (t.id === "pr-chk-all") {
    const visible = filteredPricingRows();
    if (t.checked) visible.forEach(r => prUI.selected.add(r.p.id));
    else visible.forEach(r => prUI.selected.delete(r.p.id));
    render();
  } else if (t.dataset.prChk) {
    const id = t.dataset.prChk;
    if (t.checked) prUI.selected.add(id); else prUI.selected.delete(id);
    render();
  } else if (t.dataset.prMap) {
    setRule(t.dataset.prMap, { mapKey: t.value, baseOverride: null });
    syncDefaultSelection();
    render();
  } else if (t.dataset.prBase) {
    const raw = t.value.trim();
    const num = raw === "" ? null : parseFloat(raw);
    setRule(t.dataset.prBase, { baseOverride: num && num > 0 ? num : null });
    syncDefaultSelection();
    render();
  } else if (t.id === "pr-imp-file" && t.files?.[0]) {
    const reader = new FileReader();
    reader.onload = () => {
      const txt = String(reader.result || "");
      prUI.importText = txt;
      prUI.importSrc = $("#pr-imp-src")?.value || "moag";
      prUI.importDate = $("#pr-imp-date")?.value || new Date().toISOString().slice(0, 10);
      prUI.importParsed = parsePastedPrices(txt);
      prUI.modalMsg = prUI.importParsed.length ? `נקראו ${prUI.importParsed.length} פריטים מהקובץ.` : "";
      prUI.modalErr = prUI.importParsed.length ? "" : "לא נמצאו שורות מחירים בקובץ.";
      render();
    };
    reader.readAsText(t.files[0], "utf-8");
  } else if (t.id === "pr-rules-file" && t.files?.[0]) {
    handleImportRulesFile(t.files[0]);
  }
});

document.addEventListener("input", e => {
  const t = e.target;
  if (t.id === "pr-q") {
    prUI.q = t.value;
    const rows = filteredPricingRows();
    const allItems = allMarketItems();
    const tb = $("#pr-tbody");
    const ml = $("#pr-mob-list");
    if (tb) tb.innerHTML = renderPricingTableRows(rows, allItems);
    if (ml) ml.innerHTML = renderPricingCards(rows, allItems);
  } else if (t.id === "pr-def-val") {
    const n = parseFloat(t.value);
    if (Number.isFinite(n)) {
      PR.defaultValue = n;
      savePricingState();
      DB.products.forEach(p => { if (getRule(p.id).mode === "default") refreshPricingRowLive(p.id); });
      const fTxt = PR.defaultMode === "fix" ? `+₪${PR.defaultValue}` : `+${PR.defaultValue}%`;
      const gval = $("#pr-gsum-val");
      if (gval) gval.innerHTML = `<bdi dir="ltr">${fTxt}</bdi>`;
      const formEl = $("#pr-formula");
      if (formEl) {
        const sr = DB.products.map(calcPricingRow).find(r => r.p.id === "tomato" && r.basePrice) || DB.products.map(calcPricingRow).find(r => r.basePrice && r.mode !== "manual");
        if (sr && sr.basePrice) {
          const rawDemo = PR.defaultMode === "fix" ? sr.basePrice + n : sr.basePrice * (1 + n / 100);
          const finDemo = roundPrice(rawDemo);
          formEl.innerHTML = `<span class="pr-fl-lbl">דוגמה חיה:</span><span>${esc(sr.p.name)} (<bdi dir="ltr">${fmt(sr.basePrice)}</bdi> סיטונאי${sr.match ? ` · ${esc(sr.match.sourceLabel)}` : ""})</span><span class="pr-fl-op">←</span><span class="pr-fl-chip"><bdi dir="ltr">${fTxt}</bdi></span><span class="pr-fl-op">←</span><span><bdi dir="ltr">${fmt(rawDemo)}</bdi></span><span class="pr-fl-op">←</span><b class="pr-fl-res"><bdi dir="ltr">${fmt(finDemo)}</bdi> באתר</b>`;
        }
      }
      document.querySelectorAll("[data-pr-preset]").forEach(btn => btn.classList.toggle("on", Number(btn.dataset.prPreset) === n));
    }
  } else if (t.dataset.prVal) {
    const id = t.dataset.prVal;
    const n = parseFloat(t.value);
    if (Number.isFinite(n)) {
      setRule(id, { value: n });
      refreshPricingRowLive(id);
    }
  } else if (t.dataset.prManual) {
    const id = t.dataset.prManual;
    const n = parseFloat(t.value);
    if (Number.isFinite(n) && n > 0) {
      setRule(id, { manualPrice: n });
      refreshPricingRowLive(id);
    }
  }
});
