const ICONS = { back: "M5 12h14M13 6l6 6-6 6", plus: "M12 5v14M5 12h14", minus: "M5 12h14", trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  exit: "M14 4h5v16h-5M4 12h11M8 8l-4 4 4 4", edit: "M4 20l4-1L19 8l-3-3L5 16z", camera: "M3 8h4l2-3h6l2 3h4v11H3zM12 10a3.5 3.5 0 1 0 0 7a3.5 3.5 0 0 0 0-7",
  tree: "M12 3v6M5 21v-6h14v6M12 9v6", search: "M10 4a6 6 0 1 0 0 12a6 6 0 0 0 0-12M15 15l5 5", save: "M5 12l5 5L20 7",
  gear: "M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2" };
const WORDS = [["رجوع", "back"], ["خروج", "exit"], ["حذف", "trash"], ["تعديل", "edit"], ["صورة", "camera"], ["تصغير", "minus"], ["تكبير", "plus"],
  ["إضافة", "plus"], ["تسجيل", "plus"], ["بحث", "search"], ["حفظ", "save"], ["الاعدادات", "gear"], ["الشجرة", "tree"], ["الأبناء", "tree"]];
export function decorate(b) {
  const found = WORDS.find(([w]) => b.textContent.includes(w));
  if (!found) return b;
  const icon = svg("svg", { viewBox: "0 0 24 24", class: "icon", "aria-hidden": "true" });
  icon.append(svg("path", { d: ICONS[found[1]] }));
  b.prepend(icon);
  return b;
}
export function toast(text, type) {
  type ||= /^تم/.test(text) ? "success" : /^(أضف|لا يوجد|أدخل|اختر|أُلغي)/.test(text) ? "warn" : "error";
  let area = document.querySelector("#toasts");
  if (!area) { area = el("div"); area.id = "toasts"; area.setAttribute("aria-live", "polite"); document.body.append(area); }
  const note = el("div", null, "toast " + type), close = el("button", "إغلاق");
  close.type = "button";
  close.onclick = () => note.remove();
  note.append(el("span", text), close);
  area.append(note);
  setTimeout(() => note.remove(), 5000);
}
export function skeleton(box) {
  const wrap = el("div", null, "skeleton");
  for (let i = 0; i < 7; i++) wrap.append(el("div"));
  box.replaceChildren(wrap);
}
export const $ = (s) => document.querySelector(s);
export function el(tag, text, cls) {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
export function card(p, open, cls = "") {
  const b = el("button", p.label, `person ${p.gender} ${p.is_alive ? "" : "deceased"} ${cls}`);
  b.type = "button";
  b.title = p.name;
  b.onclick = () => open(p.id);
  return b;
}
function svg(tag, attrs, text) {
  const n = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (text != null) n.textContent = text;
  return n;
}
const W = 170, H = 130;

let center = null, lastFocus = "";
const pref = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };
export function enter(n) { n.classList.remove("enter"); void n.offsetWidth; n.classList.add("enter"); }

export function drawTree(box, tree, open, focus = []) {
  const small = pref("tree_small") === "1", side = pref("tree_side") === "1";
  if (focus.join() !== lastFocus) { lastFocus = focus.join(); center = focus[0] ?? center; }
  const bar = el("div", null, "row");
  const toggle = (text, key, on) => {
    const b = el("button", text, "quiet");
    b.type = "button";
    b.onclick = () => { pref(key, on ? "0" : "1"); drawTree(box, tree, open, focus); };
    bar.append(decorate(b));
  };
  toggle(small ? "الشجرة الكاملة" : "الوضع المصغر", "tree_small", small);
  if (small) return drawCompact(box, tree, open, bar);
  toggle(side ? "عرض رأسي" : "عرض أفقي", "tree_side", side);
  drawFull(box, tree, open, focus, side, bar);
}

function drawCompact(box, tree, open, bar) {
  const has = (id) => tree.children(id).length > 0 || tree.marriages.some((m) => m.husband_id === id || m.wife_id === id);
  if (!tree.people.has(center)) center = tree.layout().find((n) => n.depth === 0 && has(n.id))?.id ?? [...tree.people.keys()][0];
  if (center == null) return box.replaceChildren(bar, el("p", "لا يوجد أفراد بعد."));
  if (!has(center)) { const p = tree.people.get(center); center = [p.father_id, p.mother_id].find((i) => tree.people.has(i)) ?? center; }
  const v = tree.view(center), wrap = el("div", null, "compact");
  const row = (nodes, cls = "row") => { const r = el("div", null, cls); r.append(...nodes); wrap.append(r); };
  const go = (id, text) => {
    const b = el("button", text, "quiet");
    b.type = "button";
    b.onclick = () => { center = id; drawTree(box, tree, open, lastFocus ? lastFocus.split(",").map(Number) : []); enter(box); };
    return decorate(b);
  };
  const partners = [v.me, ...v.families.map((f) => f.spouse).filter(Boolean)];
  row(partners.map((p) => card(p, open)), "row couple");
  for (const f of v.families) if (f.children.length) {
    wrap.append(el("small", f.spouse ? "الأبناء من " + (p_(v.me, f.spouse)) : "الأبناء"));
    row(f.children.map((c) => card(c, open)));
  }
  const married = v.families.flatMap((f) => f.children).filter((c) => has(c.id));
  if (married.length) { wrap.append(el("h3", "أسر الأبناء")); row(married.map((c) => go(c.id, c.label))); }
  for (const p of partners) {
    const x = tree.view(p.id), parent = x.father || x.mother;
    const siblings = ["إخوة أشقاء", "إخوة لأب", "إخوة لأم"].flatMap((k) => x.groups[k]).filter((s) => has(s.id));
    if (!parent && !siblings.length) continue;
    wrap.append(el("h3", "من جهة " + p.label));
    row([...(parent ? [go(parent.id, "أسرة الوالدين")] : []), ...siblings.map((s) => go(s.id, "أسرة " + s.label))]);
  }
  box.replaceChildren(bar, wrap);
}
const p_ = (me, spouse) => (me.gender === "male" ? spouse : me).label;

function drawFull(box, tree, open, focus, side, bar) {
  const nodes = tree.layout(), maxX = Math.max(0, ...nodes.map((n) => n.x)), maxD = Math.max(0, ...nodes.map((n) => n.depth));
  const height = (n) => 40 + n.spouses.length * 22;
  const rowH = H + Math.max(0, ...nodes.map((n) => n.spouses.length)) * 22;
  const C = 220, R = rowH - H + 62;
  const full = { x: -20, y: -20, w: (side ? (maxD + 1) * C : (maxX + 1) * W) + 40, h: (side ? (maxX + 1) * R : (maxD + 1) * rowH) + 40 };
  const root = svg("svg", { direction: "rtl", "font-family": "Tahoma, sans-serif", "font-size": 14, "text-anchor": "middle" });
  const pos = (n) => side ? { x: (maxD - n.depth) * C + C / 2, y: n.x * R }
    : { x: (maxX - n.x) * W + W / 2, y: n.depth * rowH };
  for (const n of nodes) for (const k of n.kids) {
    const a = pos(n), b = pos(k), mid = b.y - 20;
    const d = side ? `M${a.x - 77} ${a.y + 20}H${a.x - C / 2}V${b.y + 20}H${b.x + 77}` : `M${a.x} ${a.y + height(n)}V${mid}H${b.x}V${b.y}`;
    root.append(svg("path", { d, fill: "none", stroke: "#7d8b86", "stroke-width": 2 }));
  }
  let moved = false;
  for (const n of nodes) {
    const { x, y } = pos(n);
    [tree.brief(n.id), ...n.spouses].forEach((p, i) => {
      const g = svg("g", { cursor: "pointer" }), top = i ? y + 40 + (i - 1) * 22 : y, h = i ? 22 : 40;
      g.append(svg("rect", { x: x - 77, y: top, width: 154, height: h, rx: p.gender === "female" ? 14 : 3,
        fill: p.is_alive ? (p.gender === "female" ? "#f8dcea" : "#d5efe6") : "#c9ced3", stroke: p.is_alive ? "#1f6b57" : "#59616b",
        "stroke-dasharray": p.is_alive ? "none" : "5 3" }),
        svg("text", { x, y: top + h / 2 + 5, fill: "#17243d", "font-weight": i ? 400 : 700 }, p.label.length > 17 ? p.label.slice(0, 16) + "…" : p.label),
        svg("title", {}, p.name));
      if (i) for (const dx of [62, 68]) g.append(svg("circle", { cx: x + dx, cy: top + 11, r: 4.5, fill: "none", stroke: "#17243d" }));
      if (i && p.status !== "current") {
        const color = p.status === "divorced" ? "#b3261e" : "#4b5563";
        g.append(svg("rect", { x: x - 75, y: top + 3, width: 34, height: 16, rx: 8, fill: color }),
          svg("text", { x: x - 58, y: top + 15, fill: "#fff", "font-size": 10 }, p.status === "divorced" ? "طلاق" : "وفاة"));
      }
      if (focus.includes(p.id)) g.append(svg("rect", { x: x - 80, y: top - 3, width: 160, height: h + 6, rx: 8, fill: "none", stroke: "#e08a00", "stroke-width": 3, class: "pulse" }));
      g.addEventListener("click", () => moved || open(p.id));
      root.append(g);
    });
  }
  // السحب والتكبير (إصبعان أو عجلة الفأرة)
  let view = { ...full };
  const apply = () => root.setAttribute("viewBox", `${view.x} ${view.y} ${view.w} ${view.h}`);
  const zoom = (f) => {
    f = Math.min(Math.max(f, 250 / view.w), Math.max(1, full.w * 2 / view.w));
    view = { x: view.x + view.w * (1 - f) / 2, y: view.y + view.h * (1 - f) / 2, w: view.w * f, h: view.h * f };
    apply();
  };
  const start = () => {
    const r = box.getBoundingClientRect(), w = Math.min(full.w, Math.max(r.width, 360));
    view = { x: full.x + (side ? full.w - w : (full.w - w) / 2), y: full.y, w, h: w * (r.height || 500) / (r.width || 360) };
    // التمركز على الأشخاص المطلوبين
    const hits = nodes.filter((n) => focus.includes(n.id)), list = hits.length ? hits : nodes.filter((n) => n.spouses.some((s) => focus.includes(s.id)));
    if (list.length) {
      const c = list.map(pos);
      view.x = c.reduce((t, q) => t + q.x, 0) / c.length - view.w / 2;
      view.y = c[0].y - view.h / 3;
    }
    apply();
  };
  const points = new Map();
  let gap = 0;
  root.onpointerdown = (e) => { if (!points.size) moved = false; points.set(e.pointerId, e); gap = 0; };
  root.onpointermove = (e) => {
    const last = points.get(e.pointerId);
    if (!last) return;
    points.set(e.pointerId, e);
    if (points.size === 2) {
      const [a, b] = [...points.values()], now = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (gap) zoom(gap / now);
      gap = now; moved = true;
      return;
    }
    const scale = Math.max(view.w / root.clientWidth, view.h / root.clientHeight);
    const dx = e.clientX - last.clientX, dy = e.clientY - last.clientY;
    if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
    view.x -= dx * scale; view.y -= dy * scale; apply();
  };
  root.onpointerup = root.onpointercancel = root.onpointerleave = (e) => points.delete(e.pointerId);
  root.onwheel = (e) => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.15 : 0.87); };

  const save = () => {
    const copy = root.cloneNode(true), scale = Math.min(2, 8000 / full.w, 8000 / full.h);
    copy.setAttribute("viewBox", `${full.x} ${full.y} ${full.w} ${full.h}`);
    copy.setAttribute("width", full.w * scale);
    copy.setAttribute("height", full.h * scale);
    const img = new Image();
    img.onload = () => {
      const c = el("canvas");
      c.width = img.width; c.height = img.height;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0);
      const a = el("a");
      a.download = "family-tree.png"; a.href = c.toDataURL("image/png"); a.click();
    };
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(copy));
  };
  for (const [t, f] of [["تكبير", () => zoom(0.8)], ["تصغير", () => zoom(1.25)], ["الشجرة كلها", () => { view = { ...full }; apply(); }], ["حفظ صورة", save]]) {
    const b = el("button", t, "quiet"); b.type = "button"; b.onclick = f; bar.append(decorate(b));
  }
  box.replaceChildren(bar, root, el("small", "أخضر أو وردي: على قيد الحياة. رمادي بإطار متقطع: متوفى. الحلقتان: زوج أو زوجة. شارة حمراء: طلاق، رمادية: انتهى بالوفاة."));
  start();
}
