import { Tree, formatDate } from "./lineage.js";
import { unseal, rows, toB64 } from "./store.js";

const $ = (s) => document.querySelector(s);
let focusId = null, focusName = "";
let tree = null, zoom = 1, panX = 0, panY = 0, dragging = false, startX = 0, startY = 0;

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}

async function api(path, body) {
  const url = new URL(path, "https://local"), parts = url.pathname.split("/").filter(Boolean);
  if (path === "/auth/visitor") {
    const res = await fetch("data/family.json", { cache: "no-store" });
    if (!res.ok) throw new Error("لم تُنشر البيانات بعد");
    tree = new Tree(rows(await unseal((await res.json()).public, body.passcode)), true);
    return {};
  }
  if (path === "/submissions") return { code: "FT1:" + toB64(JSON.stringify(body)) };
  if (parts[0] === "filters") return tree.filters();
  if (parts[0] === "stats") return tree.stats();
  return parts[1] ? tree.view(Number(parts[1])) : tree.search(Object.fromEntries(url.searchParams), 50);
}

function showLogin() {
  $("#dialog").close();
  $("#app").hidden = true;
  $("#login").hidden = false;
}

function card(p, extra = "") {
  if (!p) return el("span", "");
  const b = el("button", p.nickname ? `${p.quad_name || p.name} - ${p.nickname}` : (p.quad_name || p.name),
    `person ${p.gender} ${p.is_alive ? "" : "deceased"} ${extra}`);
  b.title = p.full_name || p.name;
  b.setAttribute("aria-label", `${p.full_name || p.name}${p.is_alive ? "" : " (متوفى)"}`);
  b.onclick = () => open(p.id);
  return b;
}

const STATUS = { current: "زواج قائم", divorced: "طلاق", widowed: "ترمل" };

async function open(id) {
  const data = await api("/persons/" + Number(id));
  const p = data.person;
  focusId = p.id;
  focusName = p.names.quad;
  $("#results").replaceChildren();
  $("#parents").replaceChildren(...[data.father, data.mother].filter(Boolean).map((x) => card(x)));
  $("#focus").replaceChildren(card(p, "current"));
  $("#families").replaceChildren(...data.families.map((f) => {
    const box = el("div", null, "family");
    box.append(f.spouse ? card(f.spouse) : el("span", "الطرف الآخر غير مسجل"));
    f.marriages.forEach((m) => {
      let text = STATUS[m.status];
      if (m.start) text += ` — ${formatDate(m.start)}`;
      if (m.end) text += ` إلى ${formatDate(m.end)}`;
      box.append(el("small", text));
    });
    for (const [title, list] of [["الأبناء", f.children], ["أبناء من هذا الزوج أو الزوجة", f.spouse_other_children]]) {
      if (!list.length) continue;
      const kids = el("div", null, "kids");
      kids.append(el("small", title), ...list.map((c) => card(c)));
      box.append(kids);
    }
    return box;
  }));

  const nav = $("#person-nav");
  nav.replaceChildren(
    el("strong", "التنقل:"),
    ...[["الأب", data.father], ["الأم", data.mother]].filter(([, x]) => x).map(([, x]) => card(x)),
  );
  for (const [label, list] of [["الإخوة", [...data.siblings.full, ...data.siblings.paternal, ...data.siblings.maternal, ...data.siblings.unspecified]],
    ["الأبناء", data.families.flatMap((f) => f.children)],
    ["الأزواج", data.families.map((f) => f.spouse).filter(Boolean)]]) {
    if (!list.length) continue;
    nav.append(el("span", label), ...list.map((x) => card(x)));
  }
  details(data);
  resetTransform();
}

function details(data) {
  const p = data.person, box = $("#details");
  box.replaceChildren(el("h2", p.names.quad));
  const line = (label, value) => value && box.append(el("dt", label), el("dd", value));
  line("اللقب", p.nickname);
  line("الاسم الكامل", p.names.full);
  line("الأب", p.names.father_quad);
  line("الأم", p.names.mother_quad);
  line("الميلاد", formatDate(p.birth_display));
  line("الوفاة", formatDate(p.death_display));
  line("ملاحظات", p.notes);
  const groups = [
    ["إخوة أشقاء", data.siblings.full], ["إخوة لأب", data.siblings.paternal],
    ["إخوة لأم", data.siblings.maternal], ["إخوة (الصلة غير محددة)", data.siblings.unspecified],
    ["الأعمام", data.relatives.paternal_uncles], ["العمات", data.relatives.paternal_aunts],
    ["الأخوال", data.relatives.maternal_uncles], ["الخالات", data.relatives.maternal_aunts],
    ["المتبنون", data.kafala.guardians], ["المتبنون هم", data.kafala.sponsored],
  ];
  for (const [title, list] of groups) {
    if (!list.length) continue;
    const row = el("div", null, "row");
    row.append(...list.map((x) => card(x)));
    box.append(el("h3", title), row);
  }
}

async function search(event) {
  event?.preventDefault();
  const params = new URLSearchParams([...new FormData($("#search"))].filter(([, v]) => v));
  const list = await api("/persons?" + params);
  $("#results").replaceChildren(...(list.length
    ? list.map((p) => { const li = el("li"), b = card(p); li.append(b); return li; })
    : [el("li", "لا نتائج. جرّب جزءاً من الاسم أو أزل الفلاتر.")]));
  return list;
}

async function start() {
  $("#login").hidden = true;
  $("#app").hidden = false;
  const [stats, list] = await Promise.all([api("/stats"), api("/persons")]);
  const labels = { total: "الأفراد", male: "الذكور", female: "الإناث", alive: "الأحياء", marriages: "الزيجات" };
  $("#stats").replaceChildren(...Object.entries(labels).flatMap(([k, t]) => [el("dt", t), el("dd", stats[k])]));
  if (list.length) await open(list[0].id);
}

function applyTransform() {
  $("#diagram-content").style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
}
function resetTransform() { zoom = 1; panX = 0; panY = 0; applyTransform(); }
$("#zoom-in").onclick = () => { zoom = Math.min(3, zoom + 0.15); applyTransform(); };
$("#zoom-out").onclick = () => { zoom = Math.max(0.45, zoom - 0.15); applyTransform(); };
$("#zoom-reset").onclick = resetTransform;
$("#back-tree").onclick = resetTransform;
$("#diagram").onpointerdown = (e) => {
  if (e.target.closest("button")) return;
  dragging = true; startX = e.clientX - panX; startY = e.clientY - panY; $("#diagram").setPointerCapture(e.pointerId);
};
$("#diagram").onpointermove = (e) => {
  if (!dragging) return;
  panX = e.clientX - startX; panY = e.clientY - startY; applyTransform();
};
$("#diagram").onpointerup = () => { dragging = false; };

$("#download-tree").onclick = () => {
  const text = [$("#parents").innerText, $("#focus").innerText, $("#families").innerText].filter(Boolean).join("\n");
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d");
  canvas.width = 1600; canvas.height = 1000;
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#17243d"; ctx.direction = "rtl"; ctx.textAlign = "right";
  ctx.font = "28px Tahoma"; text.split("\n").forEach((line, i) => ctx.fillText(line, 1560, 60 + i * 42));
  const link = document.createElement("a");
  link.download = "family-tree.png"; link.href = canvas.toDataURL("image/png"); link.click();
};

$("#login-form").onsubmit = async (e) => {
  e.preventDefault();
  try {
    await api("/auth/visitor", Object.fromEntries(new FormData(e.target)));
    sessionStorage.setItem("family_passcode", e.target.passcode.value);
    e.target.reset();
    await start();
  } catch (err) { e.target.querySelector(".msg").textContent = err.message; }
};
$("#search").onsubmit = search;
$("#report").onclick = () => {
  $("#about").textContent = focusName ? "بخصوص: " + focusName : "";
  $("#dialog").showModal();
};
$("#close").onclick = () => $("#dialog").close();
$("#report-form").onsubmit = async (e) => {
  e.preventDefault();
  const form = e.target, msg = form.querySelector(".msg");
  const { code } = await api("/submissions", { ...Object.fromEntries(new FormData(form)), target_id: focusId });
  form.reset();
  const box = el("textarea", code); box.readOnly = true;
  const share = el("a", "إرسال عبر واتساب"); share.href = "https://wa.me/?text=" + encodeURIComponent(code);
  share.target = "_blank"; share.rel = "noopener noreferrer";
  msg.replaceChildren("انسخ هذا الرمز وأرسله لمسؤول الشجرة:", box, share);
};
$("#logout").onclick = () => { sessionStorage.removeItem("family_passcode"); location.reload(); };

showLogin();
const saved = sessionStorage.getItem("family_passcode");
if (saved) api("/auth/visitor", { passcode: saved }).then(start).catch(() => showLogin());
