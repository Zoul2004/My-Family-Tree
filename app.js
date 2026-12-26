import { Tree, marriageText } from "./lineage.js";
import { unseal, rows, toB64 } from "./store.js";
import { $, el, card, drawTree, decorate, skeleton, enter } from "./ui.js";
const KEY = "family_passcode"; // يبقى حتى الخروج أو إغلاق التبويب
let tree = null, current = null, focus = [];
document.querySelectorAll("button").forEach(decorate);

async function load(passcode) {
  $("#login").hidden = true;
  $("#app").hidden = false;
  skeleton($("#treeview"));
  const res = await fetch("data/family.json", { cache: "no-store" });
  if (!res.ok) throw new Error("تعذر تحميل البيانات");
  tree = new Tree(rows(await unseal((await res.json()).public, passcode)), true);
  sessionStorage.setItem(KEY, passcode);
  $("#login").hidden = true;
  $("#app").hidden = false;
  route();
}
const open = (id) => { location.hash = "p" + id; };
function route() {
  if (!tree) return;
  const id = Number(location.hash.slice(2));
  current = tree.people.has(id) ? id : null;
  $("#results").replaceChildren();
  $("#treeview").hidden = !!current;
  $("#person").hidden = !current;
  if (current) focus = [current];
  if (current) person(tree.view(current));
  else drawTree($("#treeview"), tree, open, focus);
}
function showTree() {
  $("#person").hidden = true;
  $("#treeview").hidden = false;
  drawTree($("#treeview"), tree, open, focus);
}
function person(v) {
  const back = decorate(el("button", "رجوع للشجرة", "quiet"));
  back.onclick = () => { location.hash = ""; };
  const row = (list, cls) => { const r = el("div", null, "row"); r.append(...list.map((p) => card(p, open, cls))); return r; };
  const out = [back, el("h2", v.title), el("p", v.lineages[0] ? `(${v.lineages[0]})` : "", "lineage"), el("small", v.lineages.slice(1).map((l) => `(${l})`).join(" ")), el("p", v.alive ? "على قيد الحياة" : "متوفى (رحمه الله)")];
  const section = (title, ...nodes) => out.push(el("h3", title), ...nodes);
  const parents = [v.father, v.mother].filter(Boolean);
  if (parents.length) section("الوالدان", row(parents));
  out.push(row([v.me], "current"));
  const list = el("dl");
  for (const [t, x] of [["الاسم الكامل", v.full], ["الأب", v.father?.name], ["الأم", v.mother?.name], ["الميلاد", v.birth], ["الوفاة", v.death], ["ملاحظات", v.notes]])
    if (x) list.append(el("dt", t), el("dd", x));
  out.push(list);
  const families = el("div", null, "families");
  for (const f of v.families) {
    const box = el("div", null, "family");
    box.append(f.spouse ? card(f.spouse, open) : el("span", "الطرف الآخر غير مسجل"));
    for (const m of f.marriages) box.append(el("small", marriageText(m)));
    if (f.children.length) {
      const go = decorate(el("button", "الأبناء في الشجرة", "quiet"));
      go.onclick = () => { focus = f.children.map((c) => c.id); current = null; history.pushState(null, "", location.pathname); showTree(); };
      box.append(go, row(f.children));
    }
    families.append(box);
  }
  if (v.families.length) section("الأزواج والأبناء", families);
  for (const [t, l] of Object.entries(v.groups)) if (l.length) section(t, row(l));
  $("#person").replaceChildren(...out);
  enter($("#person"));
  scrollTo(0, 0);
}
window.addEventListener("hashchange", route);
$("#login-form").onsubmit = async (e) => {
  e.preventDefault();
  try { await load(new FormData(e.target).get("passcode")); e.target.reset(); }
  catch (err) { ask(); e.target.querySelector(".msg").textContent = err.message; }
};
$("#search").onsubmit = (e) => {
  e.preventDefault();
  const found = tree.search(new FormData(e.target).get("q"));
  $("#results").replaceChildren(...(found.length ? found.map((p) => card({ ...p, label: p.name }, open)) : [el("span", "لا نتائج")]));
};
$("#all").onclick = () => { if (location.hash) location.hash = ""; else route(); };
$("#logout").onclick = () => { sessionStorage.removeItem(KEY); location.href = location.pathname; };
$("#report").onclick = () => { $("#about").textContent = current ? "بخصوص: " + tree.title(current) : ""; $("#dialog").showModal(); };
$("#close").onclick = () => $("#dialog").close();
$("#report-form").onsubmit = (e) => {
  e.preventDefault();
  const code = "FT1:" + toB64(JSON.stringify({ ...Object.fromEntries(new FormData(e.target)), target_id: current }));
  const box = el("textarea", code), share = el("a", "إرسال عبر واتساب");
  box.readOnly = true;
  share.href = "https://wa.me/?text=" + encodeURIComponent(code);
  share.target = "_blank";
  share.rel = "noopener noreferrer";
  e.target.querySelector(".msg").replaceChildren("أرسل هذا الرمز لمسؤول الشجرة:", box, share);
};
const saved = sessionStorage.getItem(KEY);
const ask = () => { sessionStorage.removeItem(KEY); $("#app").hidden = true; $("#login").hidden = false; };
if (saved) load(saved).catch(ask); else ask();
