import { Tree } from "./lineage.js";
import { unseal, rows, toB64 } from "./store.js";
// كل النصوص تُدرج عبر textContent لمنع XSS
const $ = (s) => document.querySelector(s);
let focusId = null, focusName = "";

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}

let tree = null;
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
  const b = el("button", p.first_name, `person ${p.gender} ${p.is_alive ? "" : "deceased"} ${extra}`);
  b.title = p.name;
  b.setAttribute("aria-label", p.name + (p.is_alive ? "" : " (متوفى)"));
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
    f.marriages.forEach((m) => box.append(el("small", STATUS[m.status] + (m.start ? ` (${m.start})` : ""))));
    for (const [title, list] of [["الأبناء", f.children], ["أبناء من غير هذا الزواج", f.spouse_other_children]]) {
      if (!list.length) continue;
      const kids = el("div", null, "kids");
      kids.append(el("small", title), ...list.map((c) => card(c)));
      box.append(kids);
    }
    return box;
  }));
  details(data);
}

function details(data) {
  const p = data.person, box = $("#details");
  box.replaceChildren(el("h2", p.names.full));
  const line = (label, value) => value && box.append(el("dt", label), el("dd", value));
  line("الاسم الرباعي", p.names.quad);
  line("الاسم الخماسي", p.names.quint);
  line("رباعي الأب", p.names.father_quad);
  line("رباعي الأم", p.names.mother_quad);
  line("الميلاد", p.birth_display);
  line("الوفاة", p.death_display);
  line("ملاحظات", p.notes);
  p.affiliations.forEach((a) => line("الانتماء", [a.tribe, a.clan, a.village].filter(Boolean).join("، ")));
  const groups = [
    ["إخوة أشقاء", data.siblings.full], ["إخوة لأب", data.siblings.paternal],
    ["إخوة لأم", data.siblings.maternal], ["إخوة (الصلة غير محددة)", data.siblings.unspecified],
    ["الأعمام", data.relatives.paternal_uncles], ["العمات", data.relatives.paternal_aunts],
    ["الأخوال", data.relatives.maternal_uncles], ["الخالات", data.relatives.maternal_aunts],
    ["الكافل", data.kafala.guardians], ["المكفولون", data.kafala.sponsored],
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
    ? list.map((p) => { const li = el("li"), b = card(p); b.textContent = p.name; li.append(b); return li; })
    : [el("li", "لا نتائج. جرّب جزءاً من الاسم أو أزل الفلاتر.")]));
  return list;
}

async function start() {
  $("#login").hidden = true;
  $("#app").hidden = false;
  const [filters, stats, list] = await Promise.all([api("/filters"), api("/stats"), api("/persons")]);
  for (const key of ["tribe", "village"]) {
    const select = $(`[name=${key}]`);
    select.length = 1;
    filters[key].forEach((v) => select.add(new Option(v, v)));
  }
  const labels = { total: "الأفراد", male: "الذكور", female: "الإناث", alive: "الأحياء", marriages: "الزيجات" };
  $("#stats").replaceChildren(...Object.entries(labels).flatMap(([k, t]) => [el("dt", t), el("dd", stats[k])]));
  if (list.length) await open(list[0].id);
}

$("#login-form").onsubmit = async (e) => {
  e.preventDefault();
  const form = e.target;
  try {
    await api("/auth/visitor", Object.fromEntries(new FormData(form)));
    form.reset();
    form.querySelector(".msg").textContent = "";
    await start();
  } catch (err) {
    form.querySelector(".msg").textContent = err.message;
  }
};
$("#search").onsubmit = search;
$("#report").onclick = () => {
  $("#about").textContent = focusName ? "بخصوص: " + focusName : "";
  $("#report-form .msg").textContent = "";
  $("#dialog").showModal();
};
$("#close").onclick = () => $("#dialog").close();
$("#report-form").onsubmit = async (e) => {
  e.preventDefault();
  const form = e.target, msg = form.querySelector(".msg");
  try {
    const { code } = await api("/submissions", { ...Object.fromEntries(new FormData(form)), target_id: focusId });
    form.reset();
    const box = el("textarea", code);
    box.readOnly = true;
    const share = el("a", "إرسال عبر واتساب");
    share.href = "https://wa.me/?text=" + encodeURIComponent(code);
    share.target = "_blank";
    share.rel = "noopener noreferrer";
    msg.replaceChildren("انسخ هذا الرمز وأرسله لمسؤول الشجرة:", box, share);
  } catch (err) {
    msg.textContent = err.message;
  }
};
$("#logout").onclick = async () => { location.reload(); };

showLogin();
