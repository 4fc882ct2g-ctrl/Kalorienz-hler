import { Anthropic } from "./vendor/anthropic.js";

// ---------- Speicher (nur auf diesem Gerät) ----------
const LS_ENTRIES = "kz.entries";
const LS_SETTINGS = "kz.settings";

const MEALS = [
  { id: "fruehstueck", label: "Frühstück" },
  { id: "mittag", label: "Mittagessen" },
  { id: "abend", label: "Abendessen" },
  { id: "snack", label: "Snacks" },
];
const MACROS = [
  { key: "protein", label: "Eiweiß", color: "var(--protein)", kcalPerG: 4 },
  { key: "fat", label: "Fett", color: "var(--fat)", kcalPerG: 9 },
  { key: "carbs", label: "Kohlenhydrate", color: "var(--carbs)", kcalPerG: 4 },
];
const DEFAULT_SETTINGS = {
  apiKey: "",
  model: "claude-opus-5-5",
  goals: {
    kcal: { value: 2000, type: "max" },
    protein: { value: 100, type: "min" },
    fat: { value: 70, type: "max" },
    carbs: { value: 230, type: "max" },
  },
};
const GOAL_FIELDS = [
  { key: "kcal", label: "Kalorien", unit: "kcal" },
  { key: "protein", label: "Eiweiß", unit: "g" },
  { key: "fat", label: "Fett", unit: "g" },
  { key: "carbs", label: "Kohlenhydrate", unit: "g" },
];
// Ältere Versionen speicherten nur Zahlen: in {value, type} umwandeln.
function normalizeGoals(raw = {}) {
  const out = {};
  for (const f of GOAL_FIELDS) {
    const d = DEFAULT_SETTINGS.goals[f.key], r = raw[f.key];
    if (typeof r === "number") out[f.key] = { value: r, type: d.type };
    else if (r && typeof r === "object") out[f.key] = { value: +r.value || 0, type: r.type === "min" ? "min" : "max" };
    else out[f.key] = { ...d };
  }
  return out;
}
// Bewertung eines Werts gegenüber seinem Ziel.
function goalState(key, v) {
  const g = settings.goals[key];
  if (!g || !g.value) return { has: false };
  const diff = v - g.value;
  if (g.type === "max") return { has: true, type: "max", goal: g.value, pct: v / g.value, bad: diff > 0, diff,
    text: diff > 0 ? `${fmt(diff)} über dem Maximum` : `noch ${fmt(-diff)} bis zum Maximum` };
  return { has: true, type: "min", goal: g.value, pct: v / g.value, bad: false, reached: diff >= 0, diff,
    text: diff >= 0 ? "Minimum erreicht ✓" : `noch ${fmt(-diff)} bis zum Minimum` };
}

function loadEntries() {
  try { return JSON.parse(localStorage.getItem(LS_ENTRIES)) || []; } catch { return []; }
}
function saveEntries(list) {
  try {
    localStorage.setItem(LS_ENTRIES, JSON.stringify(list));
    return true;
  } catch (e) {
    alert("Der Speicher auf dem Handy ist voll. Bitte lade eine Sicherung herunter und lösche alte Einträge.");
    return false;
  }
}
function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(LS_SETTINGS)) || {};
    return { ...DEFAULT_SETTINGS, ...s, goals: normalizeGoals(s.goals) };
  } catch { return { ...DEFAULT_SETTINGS, goals: normalizeGoals() }; }
}
function saveSettings(s) { localStorage.setItem(LS_SETTINGS, JSON.stringify(s)); }

let entries = loadEntries();
let settings = loadSettings();

// ---------- Hilfsfunktionen ----------
const $ = (sel) => document.querySelector(sel);
const fmt = (n) => Math.round(n || 0).toLocaleString("de-AT");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function dayKey(d) {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, "0"), dd = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
}
function parseKey(k) { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); }
function addDays(k, n) { const d = parseKey(k); d.setDate(d.getDate() + n); return dayKey(d); }
function dayLabel(k) {
  const today = dayKey(new Date());
  if (k === today) return "Heute";
  if (k === addDays(today, -1)) return "Gestern";
  return parseKey(k).toLocaleDateString("de-AT", { weekday: "short", day: "numeric", month: "short" });
}
function defaultMeal() {
  const h = new Date().getHours();
  if (h < 10) return "fruehstueck";
  if (h < 15) return "mittag";
  if (h >= 17) return "abend";
  return "snack";
}
function sumItems(items) {
  return items.reduce((a, it) => ({
    kcal: a.kcal + (+it.kcal || 0),
    protein: a.protein + (+it.protein || 0),
    fat: a.fat + (+it.fat || 0),
    carbs: a.carbs + (+it.carbs || 0),
  }), { kcal: 0, protein: 0, fat: 0, carbs: 0 });
}
function totalsFor(list) { return sumItems(list.map((e) => e.totals)); }

// ---------- Navigation ----------
let currentDay = dayKey(new Date());
let currentView = "today";

function showView(v) {
  currentView = v;
  document.querySelectorAll(".view").forEach((el) => el.classList.toggle("active", el.id === `view-${v}`));
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.view === v));
  const showDayNav = v === "today";
  $("#prevDay").style.visibility = showDayNav ? "visible" : "hidden";
  $("#nextDay").style.visibility = showDayNav ? "visible" : "hidden";
  $("#dayTitle").textContent = v === "today" ? dayLabel(currentDay) : v === "stats" ? "Auswertung" : "Einstellungen";
  const picker = $("#dayPicker");
  picker.hidden = !showDayNav;
  picker.closest(".day-title").classList.toggle("no-pick", !showDayNav);
  picker.value = currentDay;
  picker.max = dayKey(new Date());
  if (v === "today") renderToday();
  if (v === "stats") renderStats();
  if (v === "settings") renderSettings();
}
document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => showView(t.dataset.view)));
$("#dayPicker").addEventListener("change", (e) => {
  const v = e.target.value;
  if (v && v <= dayKey(new Date())) { currentDay = v; showView("today"); }
});
$("#prevDay").addEventListener("click", () => { currentDay = addDays(currentDay, -1); showView("today"); });
$("#nextDay").addEventListener("click", () => {
  if (currentDay < dayKey(new Date())) { currentDay = addDays(currentDay, 1); showView("today"); }
});

// ---------- Tagesansicht ----------
function renderToday() {
  const dayEntries = entries.filter((e) => e.date === currentDay);
  const t = totalsFor(dayEntries);
  $("#kcalEaten").textContent = fmt(t.kcal);
  const ks = goalState("kcal", t.kcal);
  $("#kcalGoalText").textContent = ks.has ? `${ks.type === "max" ? "max." : "mind."} ${fmt(ks.goal)} · ${ks.text}` : "";
  const bar = $("#kcalBar");
  bar.style.width = `${ks.has ? Math.min(100, ks.pct * 100) : 0}%`;
  bar.classList.toggle("over", !!ks.bad);
  bar.classList.toggle("ok", !!ks.reached);

  $("#macroBars").innerHTML = MACROS.map((m) => {
    const st = goalState(m.key, t[m.key]);
    const pct = st.has ? Math.min(100, st.pct * 100) : 0;
    const color = st.bad ? "var(--over)" : m.color;
    const goalTxt = st.has ? ` / ${st.type === "max" ? "max." : "mind."} ${fmt(st.goal)}` : "";
    const flag = st.bad ? " ⚠️" : st.reached ? " ✓" : "";
    return `<div class="macro-row" title="${st.has ? esc(st.text) : ""}">
      <span><span class="swatch" style="background:${m.color}"></span>${m.label}</span>
      <div class="progress"><div class="progress-fill" style="width:${pct}%;background:${color}"></div></div>
      <span class="${st.bad ? "over-text" : "muted"}">${fmt(t[m.key])}${goalTxt} g${flag}</span>
    </div>`;
  }).join("");
  const warn = GOAL_FIELDS.map((f) => ({ f, st: goalState(f.key, t[f.key]) })).filter((x) => x.st.bad);
  $("#goalWarn").hidden = !warn.length;
  $("#goalWarn").textContent = warn.length ? "⚠️ Über dem Maximum: " + warn.map((x) => `${x.f.label} (+${fmt(x.st.diff)} ${x.f.unit})`).join(", ") : "";

  $("#mealList").innerHTML = MEALS.map((meal) => {
    const list = dayEntries.filter((e) => e.meal === meal.id);
    if (meal.id === "snack" && !list.length) return "";
    const mt = totalsFor(list);
    return `<div class="card meal">
      <div class="meal-head"><span>${meal.label}</span><span>${list.length ? fmt(mt.kcal) + " kcal" : ""}</span></div>
      ${list.length ? list.map((e) => `
        <div class="entry" data-id="${e.id}">
          ${e.thumb ? `<img src="${e.thumb}" alt="">` : `<div class="noimg">🍽️</div>`}
          <div class="entry-main">
            <div class="entry-name">${esc(e.name)}</div>
            <div class="entry-macros">E ${fmt(e.totals.protein)} g · F ${fmt(e.totals.fat)} g · KH ${fmt(e.totals.carbs)} g</div>
          </div>
          <div class="entry-kcal">${fmt(e.totals.kcal)}</div>
        </div>`).join("") : `<div class="empty">Noch nichts eingetragen</div>`}
    </div>`;
  }).join("");

  document.querySelectorAll(".entry").forEach((el) =>
    el.addEventListener("click", () => openEntry(entries.find((e) => e.id === el.dataset.id))));
}

// ---------- Bilder verkleinern ----------
function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Bild konnte nicht gelesen werden")); };
    img.src = url;
  });
}
function resizeToDataUrl(img, maxSide, quality, square = false) {
  const c = document.createElement("canvas");
  let { width: w, height: h } = img;
  let sx = 0, sy = 0, sw = w, sh = h;
  if (square) {
    const s = Math.min(w, h); sx = (w - s) / 2; sy = (h - s) / 2; sw = sh = s; w = h = s;
  }
  const scale = Math.min(1, maxSide / Math.max(w, h));
  c.width = Math.round(w * scale); c.height = Math.round(h * scale);
  c.getContext("2d").drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", quality);
}

// ---------- Claude: Foto- bzw. Textanalyse ----------
const NUTRITION_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["ist_essen", "name", "beschreibung", "lebensmittel", "sicherheit"],
  properties: {
    ist_essen: { type: "boolean", description: "false, wenn auf dem Bild kein Essen oder Getränk zu sehen ist" },
    name: { type: "string", description: "Kurzer Name der Mahlzeit, z. B. 'Spaghetti Bolognese'" },
    beschreibung: { type: "string", description: "Ein Satz: was erkannt wurde und wie die Menge geschätzt wurde" },
    sicherheit: { type: "string", enum: ["hoch", "mittel", "niedrig"] },
    lebensmittel: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "menge_g", "kcal", "eiweiss_g", "fett_g", "kohlenhydrate_g"],
        properties: {
          name: { type: "string" },
          menge_g: { type: "number" },
          kcal: { type: "number" },
          eiweiss_g: { type: "number" },
          fett_g: { type: "number" },
          kohlenhydrate_g: { type: "number" },
        },
      },
    },
  },
};

const SYSTEM_PROMPT = `Du bist ein erfahrener Ernährungsberater. Du schätzt Kalorien und Nährwerte von Mahlzeiten anhand eines Fotos oder einer Beschreibung.
- Zerlege die Mahlzeit in ihre sichtbaren Bestandteile und schätze für jeden die Menge in Gramm (bzw. ml bei Getränken). Nutze Teller, Besteck oder Hände als Größenvergleich.
- Rechne die Nährwerte mit üblichen Werten aus Nährwerttabellen (z. B. BLS, USDA). Denk an verstecktes Fett wie Öl, Butter oder Soßen und schätze es realistisch.
- Die Summe der kcal pro Lebensmittel soll ungefähr zu Eiweiß × 4 + Kohlenhydrate × 4 + Fett × 9 passen.
- Berücksichtige den Hinweis des Nutzers, falls vorhanden; er hat Vorrang vor dem, was du auf dem Bild siehst.
- Antworte auf Deutsch. Lebensmittelnamen kurz halten.`;

function getClient() {
  if (!settings.apiKey) throw new Error("Bitte trag zuerst deinen API-Schlüssel unter Einstellungen ein.");
  return new Anthropic({ apiKey: settings.apiKey, dangerouslyAllowBrowser: true });
}

async function analyze({ imageDataUrl, note }) {
  const client = getClient();
  const content = [];
  if (imageDataUrl) {
    content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: imageDataUrl.split(",")[1] } });
  }
  let text = imageDataUrl ? "Schätze die Nährwerte dieser Mahlzeit." : "Schätze die Nährwerte dieser Mahlzeit anhand der Beschreibung.";
  if (note) text += `\nHinweis des Nutzers: ${note}`;
  content.push({ type: "text", text });

  const params = {
    model: settings.model,
    max_tokens: 16000,
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content }],
    output_config: { format: { type: "json_schema", schema: NUTRITION_SCHEMA } },
  };

  let msg;
  // Haiku hat keine serverseitigen Fallbacks; bei Opus/Sonnet springt bei einer
  // Ablehnung automatisch ein anderes Modell ein.
  const useFallback = !settings.model.startsWith("claude-haiku");
  try {
    msg = useFallback
      ? await client.beta.messages.create({ ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" })
      : await client.messages.create(params);
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new Error("Der API-Schlüssel stimmt nicht. Bitte prüfe ihn unter Einstellungen.");
    if (err instanceof Anthropic.PermissionDeniedError) throw new Error("Kein Zugriff mit diesem Schlüssel. Prüfe dein Guthaben in der Anthropic Console.");
    if (err instanceof Anthropic.RateLimitError) throw new Error("Zu viele Anfragen gerade. Bitte in einer Minute nochmal versuchen.");
    if (err instanceof Anthropic.BadRequestError) {
      if (/credit|balance/i.test(err.message)) throw new Error("Dein Guthaben ist aufgebraucht. Lade es in der Anthropic Console auf.");
      if (useFallback) {
        // Falls die Fallback-Option nicht akzeptiert wird: einmal ohne versuchen.
        msg = await client.messages.create(params);
      } else throw err;
    } else if (err instanceof Anthropic.APIConnectionError) {
      throw new Error("Keine Verbindung. Bist du online?");
    } else throw err;
  }

  if (msg.stop_reason === "refusal") throw new Error("Claude konnte dieses Bild nicht auswerten. Versuch es mit einem anderen Foto oder einer Beschreibung.");
  if (msg.stop_reason === "max_tokens") throw new Error("Die Antwort war zu lang. Bitte nochmal versuchen.");
  const textBlock = msg.content.filter((b) => b.type === "text").pop();
  if (!textBlock) throw new Error("Keine Antwort erhalten. Bitte nochmal versuchen.");
  const data = JSON.parse(textBlock.text);
  if (!data.ist_essen) throw new Error("Auf dem Bild ist kein Essen zu erkennen.");
  return data;
}

// ---------- Dialog: Eintrag erfassen und korrigieren ----------
let draft = null; // { id?, date, meal, name, items, imageDataUrl?, thumb?, isNew }

function openEntry(existing, { imageDataUrl, thumb, manual = false } = {}) {
  if (existing) {
    draft = structuredClone(existing);
    draft.isNew = false;
  } else {
    const meal = currentDay === dayKey(new Date()) ? defaultMeal() : "mittag";
    draft = { date: currentDay, meal, name: "", items: [], imageDataUrl, thumb, isNew: true };
    if (manual) draft.items.push({ name: "", kcal: 0, protein: 0, fat: 0, carbs: 0 });
  }
  $("#entryTitle").textContent = existing ? existing.name : (imageDataUrl ? "Neues Foto" : manual ? "Selbst eintragen" : "Essen beschreiben");
  $("#entryDate").value = draft.date;
  $("#entryDate").max = dayKey(new Date());
  $("#entryName").value = draft.name || "";
  $("#claudeBox").hidden = manual;
  const photo = $("#entryPhoto");
  photo.hidden = !(draft.imageDataUrl || draft.thumb);
  photo.src = draft.imageDataUrl || draft.thumb || "";
  $("#entryNote").value = draft.note || "";
  $("#entryNote").placeholder = imageDataUrl || draft.thumb
    ? "z. B. große Portion, mit Olivenöl gebraten"
    : "Was hast du gegessen? z. B. 2 Semmeln mit Butter und Schinken";
  $("#analyzeStatus").textContent = "";
  $("#deleteBtn").hidden = !existing;
  $("#analyzeBtn").textContent = existing ? "🔍 Neu schätzen" : "🔍 Werte schätzen";
  $("#analyzeBtn").hidden = false;
  renderMealPicker();
  renderItems();
  $("#entryDialog").showModal();
}

function renderMealPicker() {
  document.querySelectorAll("#mealPicker .seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.meal === draft.meal));
}
document.querySelectorAll("#mealPicker .seg-btn").forEach((b) =>
  b.addEventListener("click", () => { draft.meal = b.dataset.meal; renderMealPicker(); }));

function renderItems() {
  const box = $("#itemsBox");
  box.hidden = !draft.items.length;
  $("#saveEntryBtn").disabled = !draft.items.length;
  $("#entryDesc").textContent = draft.description || "";
  $("#itemsBody").innerHTML = draft.items.map((it, i) => `
    <tr data-i="${i}">
      <td><input data-f="name" value="${esc(it.name)}" placeholder="z. B. Semmel" aria-label="Lebensmittel"></td>
      <td><input data-f="kcal" type="number" inputmode="decimal" value="${Math.round(it.kcal)}" aria-label="kcal"></td>
      <td><input data-f="protein" type="number" inputmode="decimal" value="${Math.round(it.protein)}" aria-label="Eiweiß"></td>
      <td><input data-f="fat" type="number" inputmode="decimal" value="${Math.round(it.fat)}" aria-label="Fett"></td>
      <td><input data-f="carbs" type="number" inputmode="decimal" value="${Math.round(it.carbs)}" aria-label="Kohlenhydrate"></td>
      <td><button type="button" class="rm" aria-label="Zeile löschen">✕</button></td>
    </tr>`).join("");
  renderItemTotal();
  $("#itemsBody").querySelectorAll("input").forEach((inp) => inp.addEventListener("input", () => {
    const i = +inp.closest("tr").dataset.i, f = inp.dataset.f;
    draft.items[i][f] = f === "name" ? inp.value : parseFloat(inp.value.replace(",", ".")) || 0;
    renderItemTotal();
  }));
  $("#itemsBody").querySelectorAll(".rm").forEach((b) => b.addEventListener("click", () => {
    draft.items.splice(+b.closest("tr").dataset.i, 1); renderItems();
  }));
}
function renderItemTotal() {
  const t = sumItems(draft.items);
  $("#itemsTotal").innerHTML = `<td>Summe</td><td>${fmt(t.kcal)}</td><td>${fmt(t.protein)}</td><td>${fmt(t.fat)}</td><td>${fmt(t.carbs)}</td><td></td>`;
}
$("#manualBtn").addEventListener("click", () => {
  if (!draft.items.length) draft.items.push({ name: "", kcal: 0, protein: 0, fat: 0, carbs: 0 });
  renderItems();
  const first = $("#itemsBody input");
  if (first) first.focus();
});
$("#entryDate").addEventListener("change", (e) => { if (e.target.value) draft.date = e.target.value; });
$("#entryName").addEventListener("input", (e) => { draft.name = e.target.value; });
$("#addItemBtn").addEventListener("click", () => {
  draft.items.push({ name: "", kcal: 0, protein: 0, fat: 0, carbs: 0 }); renderItems();
});
document.querySelectorAll("[data-factor]").forEach((b) => b.addEventListener("click", () => {
  const f = parseFloat(b.dataset.factor);
  draft.items.forEach((it) => { for (const k of ["kcal", "protein", "fat", "carbs", "grams"]) if (it[k] != null) it[k] *= f; });
  renderItems();
}));

$("#analyzeBtn").addEventListener("click", async () => {
  const note = $("#entryNote").value.trim();
  const image = draft.imageDataUrl || null;
  if (!image && !note) { $("#analyzeStatus").textContent = "Bitte beschreib kurz, was du gegessen hast."; return; }
  if (!image && draft.thumb && !note) return;
  const btn = $("#analyzeBtn");
  btn.disabled = true;
  $("#analyzeStatus").innerHTML = `<span class="spinner"></span>Claude schätzt die Werte …`;
  try {
    const data = await analyze({ imageDataUrl: image, note });
    draft.note = note;
    draft.name = data.name;
    $("#entryName").value = data.name;
    draft.description = `${data.beschreibung} (Sicherheit: ${data.sicherheit})`;
    draft.items = data.lebensmittel.map((l) => ({
      name: `${l.name} (${Math.round(l.menge_g)} g)`, grams: l.menge_g,
      kcal: l.kcal, protein: l.eiweiss_g, fat: l.fett_g, carbs: l.kohlenhydrate_g,
    }));
    $("#entryTitle").textContent = data.name;
    $("#analyzeStatus").textContent = "";
    renderItems();
  } catch (err) {
    console.error(err);
    $("#analyzeStatus").textContent = `⚠️ ${err.message || err}`;
  } finally {
    btn.disabled = false;
  }
});

$("#saveEntryBtn").addEventListener("click", () => {
  const items = draft.items.filter((it) => it.name.trim() || it.kcal || it.protein || it.fat || it.carbs);
  if (!items.length) { alert("Bitte trag mindestens einen Wert ein."); return; }
  const date = $("#entryDate").value || draft.date;
  if (date > dayKey(new Date())) { alert("Das Datum liegt in der Zukunft."); return; }
  items.forEach((it, i) => { if (!it.name.trim()) it.name = ($("#entryName").value.trim() || "Eintrag") + (items.length > 1 ? ` ${i + 1}` : ""); });
  const entry = {
    id: draft.id || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())),
    date,
    meal: draft.meal,
    name: $("#entryName").value.trim() || items.map((i) => i.name).join(", "),
    note: draft.note || "",
    description: draft.description || "",
    items,
    totals: sumItems(items),
    thumb: draft.thumb || null,
    createdAt: draft.createdAt || Date.now(),
  };
  const next = entries.filter((e) => e.id !== entry.id).concat(entry);
  if (!saveEntries(next)) return;
  entries = next;
  $("#entryDialog").close();
  if (date !== currentDay) currentDay = date; // zum nachgetragenen Tag springen
  showView("today");
});

$("#deleteBtn").addEventListener("click", () => {
  if (!confirm("Diesen Eintrag löschen?")) return;
  entries = entries.filter((e) => e.id !== draft.id);
  saveEntries(entries);
  $("#entryDialog").close();
  renderToday();
});

$("#photoInput").addEventListener("change", async (ev) => {
  const file = ev.target.files[0];
  ev.target.value = "";
  if (!file) return;
  try {
    const img = await loadImage(file);
    const imageDataUrl = resizeToDataUrl(img, 1280, 0.85);
    const thumb = resizeToDataUrl(img, 120, 0.6, true);
    openEntry(null, { imageDataUrl, thumb });
    if (settings.apiKey) $("#analyzeBtn").click();
    else $("#analyzeStatus").textContent = "⚠️ Bitte trag zuerst deinen API-Schlüssel unter Einstellungen ein.";
  } catch (err) {
    alert(err.message);
  }
});
$("#textAddBtn").addEventListener("click", () => openEntry(null));
$("#manualAddBtn").addEventListener("click", () => openEntry(null, { manual: true }));

// ---------- Auswertung ----------
let statsRange = 7;
document.querySelectorAll("#view-stats .seg-btn").forEach((b) => b.addEventListener("click", () => {
  statsRange = +b.dataset.range;
  document.querySelectorAll("#view-stats .seg-btn").forEach((x) => x.classList.toggle("active", x === b));
  renderStats();
}));

const tip = $("#tooltip");
function showTip(html, x, y) {
  tip.innerHTML = html; tip.hidden = false;
  const r = tip.getBoundingClientRect();
  tip.style.left = `${Math.max(6, Math.min(window.innerWidth - r.width - 6, x - r.width / 2))}px`;
  tip.style.top = `${Math.max(6, y - r.height - 12)}px`;
}
function hideTip() { tip.hidden = true; }
document.addEventListener("scroll", hideTip, true);

function renderStats() {
  const today = dayKey(new Date());
  const days = Array.from({ length: statsRange }, (_, i) => addDays(today, i - statsRange + 1));
  const perDay = days.map((d) => ({ date: d, ...totalsFor(entries.filter((e) => e.date === d)) }));
  const logged = perDay.filter((d) => d.kcal > 0);

  // Balkendiagramm: kcal pro Tag mit Ziel-Linie
  const W = 340, H = 180, padL = 34, padB = 22, padT = 8;
  const kg = settings.goals.kcal;
  const goal = kg.value || 0;
  const isOver = (v) => goal && (kg.type === "max" ? v > goal : false);
  const maxV = Math.max(goal, ...perDay.map((d) => d.kcal), 100) * 1.1;
  const step = (W - padL) / days.length;
  const bw = Math.max(3, Math.min(28, step - 2));
  const y = (v) => padT + (H - padT - padB) * (1 - v / maxV);
  const ticks = niceTicks(maxV);
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Kalorien pro Tag">`;
  ticks.forEach((t) => {
    svg += `<line x1="${padL}" x2="${W}" y1="${y(t)}" y2="${y(t)}" stroke="var(--grid)" />`;
    svg += `<text x="${padL - 4}" y="${y(t) + 4}" text-anchor="end">${fmt(t)}</text>`;
  });
  perDay.forEach((d, i) => {
    const x = padL + i * step + (step - bw) / 2;
    if (d.kcal > 0) {
      const h = y(0) - y(d.kcal);
      const r = Math.min(4, bw / 2, h);
      const color = isOver(d.kcal) ? "var(--over)" : "var(--accent)";
      svg += `<path d="M${x},${y(0)} V${y(d.kcal) + r} Q${x},${y(d.kcal)} ${x + r},${y(d.kcal)} H${x + bw - r} Q${x + bw},${y(d.kcal)} ${x + bw},${y(d.kcal) + r} V${y(0)} Z" fill="${color}" />`;
    }
    svg += `<rect class="hit" data-i="${i}" x="${padL + i * step}" y="${padT}" width="${step}" height="${H - padT - padB}" fill="transparent" />`;
    const showLabel = days.length <= 7 || i % 5 === (days.length - 1) % 5;
    if (showLabel) {
      const lbl = days.length <= 7
        ? parseKey(d.date).toLocaleDateString("de-AT", { weekday: "short" })
        : parseKey(d.date).getDate() + ".";
      svg += `<text x="${padL + i * step + step / 2}" y="${H - 6}" text-anchor="middle">${lbl}</text>`;
    }
  });
  if (goal) {
    svg += `<line x1="${padL}" x2="${W}" y1="${y(goal)}" y2="${y(goal)}" stroke="var(--text-secondary)" stroke-dasharray="4 3" />`;
    svg += `<text x="${padL + 2}" y="${y(goal) - 4}" text-anchor="start" style="paint-order:stroke;stroke:var(--surface-1);stroke-width:3px">${kg.type === "max" ? "Max." : "Min."} ${fmt(goal)}</text>`;
  }
  svg += `<line x1="${padL}" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="var(--text-secondary)" />`;
  svg += `</svg>`;
  $("#kcalChart").innerHTML = svg;
  $("#kcalChart").querySelectorAll(".hit").forEach((el) => {
    const d = perDay[+el.dataset.i];
    const html = `<b>${parseKey(d.date).toLocaleDateString("de-AT", { weekday: "long", day: "numeric", month: "long" })}</b><br>` +
      (d.kcal ? `${fmt(d.kcal)} kcal · E ${fmt(d.protein)} g · F ${fmt(d.fat)} g · KH ${fmt(d.carbs)} g` : "keine Einträge");
    const show = (ev) => { const r = el.getBoundingClientRect(); showTip(html, r.left + r.width / 2, r.top + (y(d.kcal || 0) / H) * r.height); };
    el.addEventListener("pointerenter", show);
    el.addEventListener("pointerdown", show);
    el.addEventListener("pointerleave", hideTip);
  });
  const avg = logged.length ? logged.reduce((a, d) => a + d.kcal, 0) / logged.length : 0;
  $("#kcalChartNote").textContent = logged.length
    ? `Durchschnitt ${fmt(avg)} kcal an ${logged.length} Tag${logged.length === 1 ? "" : "en"} mit Einträgen.${goal && kg.type === "max" ? " Rot = über dem Maximum." : ""}`
    : "Noch keine Einträge in diesem Zeitraum.";

  // Nährstoffaufteilung (Anteil an den Kalorien) als gestapelter Balken
  const tot = sumItems(logged);
  const macroKcal = MACROS.map((m) => ({ ...m, g: tot[m.key], kcal: tot[m.key] * m.kcalPerG }));
  const sumK = macroKcal.reduce((a, m) => a + m.kcal, 0);
  if (!sumK) {
    $("#macroChart").innerHTML = `<p class="muted small">Noch keine Daten.</p>`;
  } else {
    const n = logged.length;
    let x = 0, bar = "";
    const BW = 340, BH = 28, gap = 2;
    macroKcal.forEach((m, i) => {
      const w = (m.kcal / sumK) * BW;
      const ww = Math.max(0, w - (i < 2 ? gap : 0));
      bar += `<rect x="${x}" y="0" width="${ww}" height="${BH}" rx="4" fill="${m.color}"><title>${m.label}: ${Math.round((m.kcal / sumK) * 100)} %</title></rect>`;
      x += w;
    });
    $("#macroChart").innerHTML = `<svg viewBox="0 0 ${BW} ${BH}" role="img" aria-label="Nährstoffaufteilung">${bar}</svg>
      <div class="legend">${macroKcal.map((m) => `<span><span class="swatch" style="background:${m.color}"></span>${m.label} <b>${Math.round((m.kcal / sumK) * 100)} %</b> · Ø ${fmt(m.g / n)} g/Tag</span>`).join("")}</div>
      <p class="muted small">Anteil an den Kalorien (Eiweiß und Kohlenhydrate 4 kcal/g, Fett 9 kcal/g).</p>`;
  }

  // Durchschnitt pro Mahlzeit
  const rangeEntries = entries.filter((e) => e.date >= days[0] && e.date <= today);
  const rows = MEALS.map((meal) => {
    const list = rangeEntries.filter((e) => e.meal === meal.id);
    const daysWith = new Set(list.map((e) => e.date)).size;
    const t = totalsFor(list);
    const d = daysWith || 1;
    return { meal, daysWith, kcal: t.kcal / d, protein: t.protein / d, fat: t.fat / d, carbs: t.carbs / d };
  }).filter((r) => r.daysWith);
  $("#mealTable").innerHTML = rows.length ? `<table class="stat-table">
    <thead><tr><th>Mahlzeit</th><th>kcal</th><th>E</th><th>F</th><th>KH</th><th>Tage</th></tr></thead>
    <tbody>${rows.map((r) => `<tr><td>${r.meal.label}</td><td>${fmt(r.kcal)}</td><td>${fmt(r.protein)}</td><td>${fmt(r.fat)}</td><td>${fmt(r.carbs)}</td><td>${r.daysWith}</td></tr>`).join("")}</tbody>
  </table><p class="muted small">Durchschnitt an den Tagen, an denen die Mahlzeit eingetragen wurde. E, F, KH in Gramm.</p>`
    : `<p class="muted small">Noch keine Daten.</p>`;

  // Wie oft wurden die Ziele eingehalten?
  const goalRows = GOAL_FIELDS.filter((f) => settings.goals[f.key].value).map((f) => {
    const g = settings.goals[f.key];
    const ok = logged.filter((d) => (g.type === "max" ? d[f.key] <= g.value : d[f.key] >= g.value)).length;
    return `<tr><td>${f.label}</td><td>${g.type === "max" ? "max." : "mind."} ${fmt(g.value)} ${f.unit}</td><td>${ok} von ${logged.length}</td></tr>`;
  });
  $("#goalTable").innerHTML = !logged.length ? `<p class="muted small">Noch keine Daten.</p>`
    : goalRows.length ? `<table class="stat-table"><thead><tr><th>Wert</th><th>Ziel</th><th>Tage eingehalten</th></tr></thead><tbody>${goalRows.join("")}</tbody></table>
      <p class="muted small">Gezählt werden nur Tage mit Einträgen.</p>`
    : `<p class="muted small">Du hast noch keine Ziele festgelegt (Einstellungen).</p>`;
}
function niceTicks(max) {
  const raw = max / 4, mag = 10 ** Math.floor(Math.log10(raw));
  const stepV = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const out = [];
  for (let v = 0; v <= max; v += stepV) out.push(v);
  return out;
}

// ---------- Einstellungen ----------
function renderSettings() {
  $("#apiKey").value = settings.apiKey;
  $("#model").value = settings.model;
  $("#goalRows").innerHTML = GOAL_FIELDS.map((f) => {
    const g = settings.goals[f.key];
    return `<div class="goal-row">
      <span>${f.label} (${f.unit})</span>
      <select data-goal-type="${f.key}" aria-label="Art des Ziels für ${f.label}">
        <option value="max"${g.type === "max" ? " selected" : ""}>Maximal</option>
        <option value="min"${g.type === "min" ? " selected" : ""}>Mindestens</option>
      </select>
      <input data-goal-value="${f.key}" type="number" inputmode="numeric" min="0" value="${g.value || ""}" placeholder="kein Ziel" aria-label="Zielwert für ${f.label}">
    </div>`;
  }).join("");
}
$("#saveSettings").addEventListener("click", () => {
  settings.apiKey = $("#apiKey").value.trim();
  settings.model = $("#model").value;
  const goals = {};
  for (const f of GOAL_FIELDS) {
    goals[f.key] = {
      value: Math.max(0, +document.querySelector(`[data-goal-value="${f.key}"]`).value || 0),
      type: document.querySelector(`[data-goal-type="${f.key}"]`).value,
    };
  }
  settings.goals = goals;
  saveSettings(settings);
  showView("today");
});
$("#exportBtn").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), entries, goals: settings.goals }, null, 1)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `kalorien-sicherung-${dayKey(new Date())}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$("#importInput").addEventListener("change", async (ev) => {
  const file = ev.target.files[0];
  ev.target.value = "";
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.entries)) throw new Error();
    const byId = new Map(entries.map((e) => [e.id, e]));
    data.entries.forEach((e) => { if (e && e.id && e.date && e.totals) byId.set(e.id, e); });
    const merged = [...byId.values()];
    if (saveEntries(merged)) { entries = merged; alert(`${data.entries.length} Einträge geladen.`); }
  } catch { alert("Diese Datei ist keine gültige Sicherung."); }
});

// ---------- Start ----------
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
showView(settings.apiKey ? "today" : "settings");
