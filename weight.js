"use strict";

const byId = id => document.getElementById(id);
const input = byId("value");
const measured = byId("measured");
const editor = byId("editor");
const STORE = "morning-weight-v1";
let quick, loadedDay, editing, deleting, toastTimer;
let correcting = false, adding = false, liveTime = true;
let records = [], days = 7, limit = 8, unit = "kg";
const clockOffset = 8 * 3600000;

const dayMs = 86400000;

try {
  if (localStorage.getItem("weight-unit") === "斤") unit = "斤";
} catch { /* Private browsing can disable storage. */ }

const factor = () => unit === "kg" ? 1000 : 500;
const amount = grams => (grams / factor()).toFixed(3).replace(/0{1,2}$/, "");
const display = grams => amount(grams) + " " + unit;
const nowMs = () => Date.now() + clockOffset;
const iso = ms => new Date(ms).toISOString().slice(0, 16);
const today = () => iso(nowMs()).slice(0, 10);

function parseWeight(raw) {
  const text = raw.normalize("NFKC").trim().replace(/[,。]/, ".");
  if (!/^\d{1,4}(\.\d{0,3})?$/.test(text)) return null;
  const grams = Number(text) * factor();
  if (Math.abs(grams - Math.round(grams)) > 0.00001 || grams < 1000 || grams > 500000) return null;
  return Math.round(grams);
}

function message(id, text = "") {
  const p = byId(id);
  p.textContent = text;
  p.hidden = !text;
}

function toast(text) {
  clearTimeout(toastTimer);
  message("toast", text);
  toastTimer = setTimeout(() => message("toast"), 3000);
}

function dateLabel(stamp) {
  const d = stamp.slice(0, 10);
  if (d === today()) return "今天";
  if (d === iso(nowMs() - dayMs).slice(0, 10)) return "昨天";
  return (d.slice(0, 4) === today().slice(0, 4) ? d.slice(5) : d).replaceAll("-", "/");
}

function tick() {
  const date = new Date(nowMs());
  const clock = iso(date);
  const active = document.activeElement === measured;
  if (!active) {
    measured.max = clock;
    if (liveTime) measured.value = clock;
  }
  const stamp = liveTime ? clock : measured.value;
  byId("timeText").textContent = stamp ? dateLabel(stamp) + " " + stamp.slice(11, 16) : "选择时间";
  byId("resetTime").hidden = liveTime;
  byId("dateText").dateTime = clock.slice(0, 10);
  byId("dateText").textContent = (date.getUTCMonth() + 1) + "月" + date.getUTCDate() + "日　周" +
    "日一二三四五六"[date.getUTCDay()];
}

function fitReading() {
  const len = (input.value || "--.-").length;
  input.style.width = (len + 0.18) + "ch";
  input.classList.toggle("compact", len > 5);
  const disabled = !parseWeight(input.value) && (input.value !== "" || !records.length);
  byId("minus").disabled = byId("plus").disabled = disabled;
}

function adjust(step) {
  const current = parseWeight(input.value) ?? records[0]?.grams;
  if (!current) return;
  input.value = amount(Math.min(500000, Math.max(1000, current + step * factor() / 10)));
  message("formError");
  fitReading();
}

function drawTrend() {
  const end = Date.parse(today() + "T00:00:00Z");
  const start = end - (days - 1) * dayMs;
  const points = [];
  // The horizontal axis uses Beijing dates even when the browser is in another time zone.
  for (const row of records) {
    const d = row.at.slice(0, 10);
    const t = Date.parse(d + "T00:00:00Z");
    if (t < start) break;
    if (points.at(-1)?.d !== d) points.push({ d, i: (t - start) / dayMs, g: row.grams });
  }
  byId("noTrend").hidden = points.length > 0;
  byId("chart").hidden = points.length === 0;
  if (!points.length) {
    byId("blankMessage").textContent = records.length ? "近 " + days + " 天还没有记录" : "首次上报后，这里会显示体重趋势";
    return;
  }
  points.reverse();
  const last = points.at(-1), change = last.g - points[0].g;
  byId("last").textContent = display(last.g);
  byId("delta").textContent = points.length < 2 ? dateLabel(last.d) + "测量" :
    "较" + dateLabel(points[0].d) + " " + (change === 0 ? "持平" : (change > 0 ? "+" : "−") + display(Math.abs(change)));
  const mean = points.reduce((total, p) => total + p.g, 0) / (factor() * points.length);
  byId("caption").textContent = "近 " + days + " 天记录了 " + points.length + " 天 · 平均 " + mean.toFixed(2) + " " + unit;

  const vals = points.map(p => p.g / factor());
  const min = Math.min(...vals), max = Math.max(...vals);
  const step = Math.max(0.2, Math.ceil((max - min) * 6) / 10);
  const mid = Math.round((min + max) * 5) / 10;
  const x = i => 47 + i / (days - 1) * 273;
  const y = g => 65 - (g / factor() - mid) / step * 50;
  const svg = ['<svg viewBox="0 0 340 146" role="img" aria-label="每天的体重折线图">',
    '<defs><linearGradient id="shade" x2="0" y2="1"><stop stop-color="#60e5c1" stop-opacity=".23"/><stop offset="1" stop-color="#60e5c1" stop-opacity="0"/></linearGradient></defs>'];
  const label = (x, y, text, anchor) => '<text x="' + x + '" y="' + y + '" font-size="12" text-anchor="' +
    anchor + '" fill="#a2b4c9">' + text + "</text>";
  for (const k of [-1, 0, 1]) {
    const h = 65 - k * 50;
    svg.push('<path d="M47 ' + h + 'h273" stroke="#344457" stroke-dasharray="3 5" stroke-width="1"/>',
      label(37, h + 4, (mid + k * step).toFixed(1), "end"));
  }
  for (let j = 0; j <= 3; j++) {
    const i = Math.round(j * (days - 1) / 3);
    svg.push(label(x(i), 141, j === 3 ? "今天" : iso(start + i * dayMs).slice(5, 10).replace("-", "/"), "middle"));
  }
  let line = "";
  for (const p of points) line += (line ? " L" : "M") + x(p.i) + " " + y(p.g);
  svg.push('<path d="' + line + " V120 H" + x(points[0].i) + ' Z" fill="url(#shade)"/>',
    '<path d="' + line + '" stroke="#60e5c1" stroke-width="2.3"/>');
  for (const p of points) {
    const r = p === last ? 5 : (days === 7 ? 3.7 : 2);
    svg.push('<circle cx="' + x(p.i) + '" cy="' + y(p.g) + '" r="' + r + '" fill="#60e5c1" stroke="#142433" stroke-width="1.3"><title>' +
      p.d + " " + display(p.g) + "</title></circle>");
  }
  byId("plot").innerHTML = svg.join("") + "</svg>";
}

function drawHistory() {
  byId("historyCard").hidden = !records.length;
  byId("count").textContent = "共 " + records.length + " 天";
  byId("more").hidden = records.length <= limit;
  const list = byId("entries");
  list.replaceChildren();
  for (const row of records.slice(0, limit)) {
    const li = document.createElement("li");
    li.innerHTML = '<time></time><strong></strong><button class="icon" type="button"><svg><use href="#pen"/></svg></button>';
    const time = li.querySelector("time");
    time.dateTime = row.at + "+08:00";
    time.textContent = dateLabel(row.at);
    const hhmm = document.createElement("span");
    hhmm.textContent = row.at.slice(11, 16);
    time.append(hhmm);
    li.querySelector("strong").textContent = display(row.grams);
    const b = li.querySelector("button");
    b.setAttribute("aria-label", "修改 " + time.textContent + " 的记录");
    b.onclick = () => edit(row);
    list.append(li);
  }
}

function render() {
  tick();
  fitReading();
  byId("prompt").hidden = records.length > 0;
  byId("reuse").hidden = !records.length;
  if (records.length) byId("reuse").textContent = "使用上次体重 " + display(records[0].grams);
  document.querySelectorAll(".unit").forEach(el => el.textContent = unit);
  document.querySelectorAll("[data-unit]").forEach(b => b.setAttribute("aria-pressed", b.dataset.unit === unit));
  if (quick) {
    const saved = todaysEntry();
    byId("done").hidden = !saved || correcting;
    byId("recordCard").hidden = !byId("done").hidden;
    byId("inputLabel").textContent = correcting ? "修改今日体重" : "今日体重";
    if (saved) {
      byId("savedWeight").textContent = display(saved.grams);
      byId("savedTime").textContent = saved.at.slice(0, 10).replaceAll("-", "/") + "　" + saved.at.slice(11, 16);
    }
  } else {
    byId("download").disabled = !records.length;
    byId("recordCard").hidden = !adding;
    byId("addPast").textContent = adding ? "取消补录" : "＋ 补录体重";
    drawTrend();
    drawHistory();
  }
}

function validStamp(value) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(value)) return false;
  const ms = Date.parse(value + "Z");
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 19) === value;
}

function ordered(rows) {
  return rows.sort((a, b) => b.at.localeCompare(a.at));
}

function readLog() {
  const saved = localStorage.getItem(STORE);
  if (saved === null) return { rows: [] };
  const value = JSON.parse(saved);
  const log = Array.isArray(value) ? {rows: value} : value;
  const {rows, cloud} = log;
  if (cloud && (!/^[a-f0-9]{64}$/.test(cloud.key) || !Array.isArray(cloud.queue))) throw new Error();
  const seen = new Set();
  if (!Array.isArray(rows)) throw new Error();
  for (const row of rows) {
    if (!validStamp(row.at) || !Number.isInteger(row.grams) || row.grams < 1000 || row.grams > 500000 ||
        seen.has(row.at.slice(0, 10))) throw new Error();
    seen.add(row.at.slice(0, 10));
  }
  log.rows = ordered(rows);
  return log;
}

function readRecords() { return readLog().rows; }

function storeLog(log) {
  const serialized = JSON.stringify(log.cloud ? log : log.rows);
  localStorage.setItem(STORE, serialized);
  if (localStorage.getItem(STORE) !== serialized) throw new Error();
}

function writeRecords(rows) {
  const log = readLog();
  if (log.cloud) {
    // Queue and records commit together. A closed tab cannot lose an unsent change.
    const previous = new Map(log.rows.map(r => [r.at.slice(0, 10), r]));
    for (const row of rows) {
      const day = row.at.slice(0, 10);
      const old = previous.get(day);
      if (row.grams !== old?.grams || row.at !== old?.at) log.cloud.queue.push(eventFor(row));
      previous.delete(day);
    }
    for (const old of previous.values()) log.cloud.queue.push(eventFor({at: old.at, grams: null}));
  }
  log.rows = ordered(rows);
  storeLog(log);
  records = log.rows;
  if (log.cloud) flush();
}

function todaysEntry() {
  return records.find(row => row.at.startsWith(loadedDay));
}

function load() {
  if (editor.open) return;
  try {
    const previous = todaysEntry();
    records = readRecords();
    const changedDay = loadedDay !== today();
    loadedDay = today();
    if (quick && (changedDay || previous?.grams !== todaysEntry()?.grams || previous?.at !== todaysEntry()?.at)) {
      correcting = false;
      input.value = "";
      message("formError");
    }
  } catch {
    byId("app").hidden = true;
    byId("gate").hidden = false;
    return;
  }
  byId("gate").hidden = true;
  byId("app").hidden = false;
  render();
}

function navigate() {
  if (editor.open) editor.close();
  quick = location.hash !== "#records";
  document.body.classList.toggle("quick", quick);
  document.title = byId("title").textContent = quick ? "晨起体重" : "体重记录";
  byId("nav").href = quick ? "#records" : "#today";
  byId("nav").querySelector("span").textContent = quick ? "历史记录" : "记录今天";
  byId("nav").querySelector("use").setAttribute("href", quick ? "#history" : "#scale");
  byId("tools").hidden = quick;
  byId("inputLabel").textContent = quick ? "今日体重" : "补录体重";
  byId("done").hidden = true;
  liveTime = true;
  correcting = adding = false;
  input.value = "";
  message("formError");
  window.scrollTo(0, 0);
  load();
}

function save(previous, replacement) {
  const errorId = editor.open ? "editError" : "formError";
  if (quick && loadedDay !== today()) {
    load();
    toast("已跨天，请重新填写今天的体重");
    return;
  }
  try {
    const rows = readRecords();
    if (previous) {
      const index = rows.findIndex(r => r.at === previous.at && r.grams === previous.grams);
      if (index < 0) {
        editor.close();
        load();
        toast("这条记录已经更改，请重新核对");
        return;
      }
      rows.splice(index, 1);
    }
    if (replacement) {
      if (rows.some(r => r.at.slice(0, 10) === replacement.at.slice(0, 10))) {
        message(errorId, "当天已有记录，请在原记录上修改");
        return;
      }
      rows.push(replacement);
    }
    writeRecords(rows);
  } catch {
    message(errorId, "未保存，请检查本地存储权限和剩余空间");
    return;
  }
  if (editor.open) editor.close();
  input.value = "";
  message("formError");
  adding = correcting = false;
  liveTime = true;
  render();
  if (!quick) toast(replacement ? "已保存 " + display(replacement.grams) : "记录已删除");
}

function validate(value, at, errorId) {
  const grams = parseWeight(value);
  if (!grams) message(errorId, unit === "kg" ? "请输入 1 至 500 公斤，最多三位小数" : "请输入 2 至 1000 斤，精确到 1 克");
  else if (at !== null && (!at || at.slice(0, 4) < "1970" || at.slice(0, 16) > iso(nowMs()))) message(errorId, "请选择从 1970 年至现在的测量时间");
  else return grams;
  return null;
}

byId("entryForm").onsubmit = event => {
  event.preventDefault();
  const at = liveTime ? null : measured.value;
  const grams = validate(input.value, at, "formError");
  if (!grams) return;
  const previous = quick && correcting ? todaysEntry() : null;
  const stamp = previous ? previous.at : (at ? at + ":00" : new Date(nowMs()).toISOString().slice(0, 19));
  if (!validStamp(stamp)) return message("formError", "请检查测量时间");
  save(previous, {grams, at: stamp});
};

function setDeleting(on) {
  deleting = on;
  byId("editorTitle").textContent = on ? "确认删除这条记录？" : "修改记录";
  byId("fields").hidden = on;
  message("confirmText", on ? editing.at.replace("T", " ").slice(0, 16) + "　" + display(editing.grams) : "");
  byId("remove").textContent = on ? "取消" : "删除记录";
  byId("remove").classList.toggle("cancel", on);
  byId("apply").textContent = on ? "确认删除" : "保存修改";
  byId("apply").classList.toggle("danger", on);
  message("editError");
}

function edit(row) {
  editing = row;
  byId("editValue").value = amount(row.grams);
  byId("editTime").value = row.at.slice(0, 16);
  byId("editTime").max = iso(nowMs());
  setDeleting(false);
  editor.showModal();
}

byId("editForm").onsubmit = event => {
  event.preventDefault();
  if (deleting) return save(editing, null);
  let at = byId("editTime").value;
  if (at === editing.at.slice(0, 16)) at = editing.at;
  const grams = validate(byId("editValue").value, at, "editError");
  if (at.length === 16) at += ":00";
  if (grams && validStamp(at)) save(editing, {grams, at});
};

byId("cancel").onclick = () => editor.close();
byId("correct").onclick = () => {
  correcting = true;
  input.value = amount(todaysEntry().grams);
  render();
  input.focus();
  input.select();
};
byId("addPast").onclick = () => {
  adding = !adding;
  liveTime = !adding;
  if (adding) measured.value = iso(nowMs() - dayMs);
  input.value = "";
  message("formError");
  render();
};
byId("download").onclick = () => {
  const rows = ["日期,测量时间（北京时间）,体重（公斤）"];
  for (const row of records.slice().reverse()) {
    rows.push([row.at.slice(0, 10), row.at.slice(11), row.grams / 1000].join(","));
  }
  const url = URL.createObjectURL(new Blob(["\ufeff" + rows.join("\r\n") + "\r\n"], {type: "text/csv;charset=utf-8"}));
  const a = document.createElement("a");
  a.href = url;
  a.download = "晨起体重-" + today() + ".csv";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
};
// Only accept backups made by this page. Never replace an existing date on import.
byId("restore").onclick = () => byId("file").click();
byId("file").onchange = async event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    if (file.size > 2_000_000) throw new Error();
    const lines = (await file.text()).trim().split(/\r?\n/);
    if (lines.shift() !== "日期,测量时间（北京时间）,体重（公斤）" || !lines.length) throw new Error();
    const rows = readRecords();
    const seen = new Set(rows.map(r => r.at.slice(0, 10)));
    const before = rows.length;
    for (const line of lines) {
      const fields = line.split(",");
      const [day, time, kg] = fields;
      const at = day + "T" + time;
      const grams = Math.round(Number(kg) * 1000);
      if (fields.length !== 3 || !validStamp(at) || day.slice(0, 4) < "1970" || Date.parse(at + "Z") > nowMs() ||
          !/^\d{1,3}(\.\d{1,3})?$/.test(kg) || grams < 1000 || grams > 500000) throw new Error();
      if (!seen.has(day)) {
        rows.push({at, grams});
        seen.add(day);
      }
    }
    writeRecords(rows);
    render();
    toast("已导入 " + (rows.length - before) + " 天，跳过 " + (lines.length - rows.length + before) + " 天");
  } catch {
    toast("导入失败，请选取本页导出的原始 CSV 文件");
  }
};
byId("remove").onclick = () => setDeleting(!deleting);
byId("retry").onclick = load;
byId("plus").onclick = () => adjust(1);
byId("minus").onclick = () => adjust(-1);
byId("reuse").onclick = () => {
  input.value = amount(records[0].grams);
  message("formError");
  fitReading();
};
input.oninput = () => { message("formError"); fitReading(); };
byId("resetTime").onclick = () => { liveTime = true; tick(); message("formError"); };
measured.oninput = () => { liveTime = !measured.value; tick(); message("formError"); };
byId("more").onclick = () => { limit += 20; drawHistory(); };
document.querySelectorAll("[data-unit]").forEach(b => b.onclick = () => {
  if (b.dataset.unit === unit) return;
  const g = parseWeight(input.value);
  unit = b.dataset.unit;
  try { localStorage.setItem("weight-unit", unit); } catch {}
  if (g) input.value = amount(g);
  message("formError");
  render();
});
document.querySelectorAll("[data-days]").forEach(b => b.onclick = () => {
  days = Number(b.dataset.days);
  document.querySelectorAll("[data-days]").forEach(el => el.setAttribute("aria-pressed", el === b));
  drawTrend();
});
window.addEventListener("hashchange", navigate);
window.addEventListener("storage", e => { if (e.key === STORE || e.key === null) load(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
window.addEventListener("pageshow", event => { if (event.persisted) load(); });
setInterval(() => {
  if (document.hidden || byId("app").hidden) return;
  if (loadedDay !== today()) load();
  else tick();
}, 15000);
// The browser can submit encrypted events and check receipts. It cannot download the mailbox.
const endpoint = "https://diwilvwqnbyadwzhabdv.supabase.co/rest/v1/rpc/mw_send";
const publicApiKey = "sb_publishable_t7n4NIx1l5EPjErud4umLg__Urx6R6G";
const publicEncryptionKey = "MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAv6XZO/h+tZoRLF9YAGaq57+abHej8YR5WwDwhHkTOlGPcL5vZ3NuvSEpFS+YezFzEWxjAiI+DbWbQEC5CzONR+xMmqsRVvDd6iYAceFNk+nle5INsgsFdXmNd5OoO/dTZR4Nzs7gAhYXTP25d5pNxzEpBbLeIlLq0Om1P/c2DushkketWkgeRZqSlFvC+rzeoFG5kZ7i/wf9itf9PLJlxc3IFzFSc9WraPjyTCRPhvQbswhdROmtFwhjb+8wq/pkMas2DdqRAnWoeGbO+BO3GLK1ti/4jeg9VAV6tOJjlA7ZDJriyrzN5X8zCEu53Y4Z5FJ5mYUEsgJTnikJj48c5xlKyW62R+Wg2C0YyqjoPMiB1d/Ryms55zpvn7cCRnvaiYqM5XN6r9VaM91uCawqWx9YPe9gk2Yq+QFPsZsNnxljB6YQ4xCm60z3mDUVNnGdJrxGm9bHt3CM+swrkfnn9oofEAkSepqOUas7+H1WGCzkX9bwR6PY0yRsL/q6/YARAgMBAAE=";
const pendingKey = "morning-weight-pairing";
let invite = location.hash.startsWith("#bind=") ? location.hash.slice(6) : "";
if (invite) history.replaceState(null, "", location.pathname);
let encryptKey, sending = false, nextTry = 0;

function randomHex(size) {
  return Array.from(crypto.getRandomValues(new Uint8Array(size)), b => b.toString(16).padStart(2,"0")).join("");
}
function eventFor(row) {
  return {i:randomHex(16), at:row.at, grams:row.grams};
}
async function seal(item) {
  if (!encryptKey) {
    const bytes = Uint8Array.from(atob(publicEncryptionKey), c => c.charCodeAt(0));
    encryptKey = await crypto.subtle.importKey("spki", bytes, {name:"RSA-OAEP", hash:"SHA-256"}, false, ["encrypt"]);
  }
  const plain = new TextEncoder().encode(JSON.stringify(item));
  const box = await crypto.subtle.encrypt({name:"RSA-OAEP"}, encryptKey, plain);
  return {i:item.i, b:btoa(String.fromCharCode(...new Uint8Array(box)))};
}
async function submit(key, items, invitation = null) {
  const envelopes = await Promise.all(items.map(seal));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 16000);
  try {
    const res = await fetch(endpoint, {
      method:"POST", cache:"no-store", signal:controller.signal, credentials:"omit",
      referrerPolicy:"no-referrer", redirect:"error", keepalive:true,
      headers:{"Content-Type":"application/json", apikey:publicApiKey},
      body:JSON.stringify({device_key:key, envelopes, invitation})
    });
    if (!res.ok) throw Object.assign(new Error("sync"), {denied:[401,403].includes(res.status)});
    const receipt = await res.json();
    if (!Number.isSafeInteger(receipt.seq) || !Number.isSafeInteger(receipt.ack)) throw new Error("receipt");
    return receipt;
  } finally {
    clearTimeout(timer);
  }
}
function statusLine(label, hint, status="", retry=false) {
  byId("cloudState").textContent = label;
  byId("cloudState").dataset.status = status;
  byId("cloudHint").textContent = hint;
  byId("trySync").hidden = !retry;
}
function showReceipt(c) {
  if (!c) return statusLine("仅保存在本机", "使用私人绑定码可开启自动上传");
  if (c.queue.length) return statusLine("已保存本机 · 正在上传", "待上传 " + c.queue.length + " 条变更");
  if (!c.seq) return statusLine("已绑定 · 自动同步已开启", "记录会加密上传到你的健康看板", "ok");
  if (c.ack < c.seq) return statusLine("已上传云端 · 等待同步", "服务器每分钟检查一次，稍后可刷新看板");
  statusLine("已同步到健康看板", "手机保留本机记录，换机前请导出备份", "ok");
}
async function flush() {
  if (sending || byId("app").hidden || byId("pair").open) return;
  sending = true;
  try {
    while (true) {
      const {cloud} = readLog();
      showReceipt(cloud);
      if (!cloud || (!cloud.queue.length && cloud.ack >= cloud.seq)) break;
      const items = cloud.queue.slice(0, 24);
      const receipt = await submit(cloud.key, items);
      // Reread the queue: another save may have occurred during the request.
      const log = readLog();
      if (log.cloud?.key !== cloud.key) break;
      const sent = new Set(items.map(i => i.i));
      log.cloud.queue = log.cloud.queue.filter(e => !sent.has(e.i));
      log.cloud.seq = Math.max(log.cloud.seq, receipt.seq);
      log.cloud.ack = Math.max(log.cloud.ack, receipt.ack);
      storeLog(log);
      showReceipt(log.cloud);
      nextTry = Date.now() + 15000;
      if (!log.cloud.queue.length) break;
    }
  } catch (error) {
    nextTry = Date.now() + (error.denied ? 300000 : 30000);
    const pending = readLog().cloud?.queue.length;
    statusLine(error.denied ? "绑定已失效，请重新绑定" :
      pending ? "已存本机 · 等待上传" : "已上传 · 暂未收到同步回执",
      error.denied ? "请使用新的私人二维码" : "请保持网络连接，页面会自动重试", "error", true);
  } finally {
    sending = false;
  }
}

function startPairing() {
  if (!invite || byId("app").hidden) return;
  const n = records.length;
  byId("pairNote").textContent = (n ? "同时上传本机已有的 " + n + " 条记录。" : "") +
    "仅绑定当前浏览器。请使用常用浏览器，避开无痕模式。";
  byId("pair").showModal();
}
byId("enable").onclick = async () => {
  byId("enable").disabled = byId("skip").disabled = true;
  message("pairError");
  try {
    if (!crypto.subtle || !/^[a-f0-9]{64}$/.test(invite)) throw new Error("invalid");
    const key = localStorage.getItem(pendingKey) || randomHex(32);
    localStorage.setItem(pendingKey, key);
    const receipt = await submit(key, [], invite);
    const log = readLog();
    const events = log.cloud?.queue || [];
    log.cloud = {key, ...receipt, queue:events.concat(log.rows.map(eventFor))};
    storeLog(log);
    localStorage.removeItem(pendingKey);
    invite = "";
    byId("pair").close();
    toast("绑定成功，已开启自动同步");
    flush();
  } catch (error) {
    message("pairError", error.denied ? "绑定码已使用或过期，请申请新的绑定码。" :
      "暂时无法绑定。请检查网络和浏览器存储权限，再点一次绑定。");
  } finally {
    byId("enable").disabled = byId("skip").disabled = false;
  }
};
byId("skip").onclick = () => byId("pair").close();
byId("pair").onclose = () => { invite = ""; flush(); };
byId("trySync").onclick = flush;
window.addEventListener("online", flush);
document.addEventListener("visibilitychange", () => { if (!document.hidden) flush(); });
window.addEventListener("storage", e => {
  if (e.key === STORE && !sending && !byId("app").hidden) showReceipt(readLog().cloud);
});
setInterval(() => {
  if (!document.hidden && Date.now() >= nextTry && !byId("app").hidden) {
    const c = readLog().cloud;
    if (c && (c.queue.length || c.seq > c.ack)) flush();
  }
}, 5000);
navigate();
startPairing();
flush();
