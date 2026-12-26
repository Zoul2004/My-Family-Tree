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
const svg = (tag, attrs, text) => {
  const n = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (text != null) n.textContent = text;
  return n;
};
const W = 170, H = 130;

export function drawTree(box, tree, open) {
  const nodes = tree.layout(), maxX = Math.max(0, ...nodes.map((n) => n.x)), maxD = Math.max(0, ...nodes.map((n) => n.depth));
  const height = (n) => 40 + n.spouses.length * 22;
  const rowH = H + Math.max(0, ...nodes.map((n) => n.spouses.length)) * 22;
  const full = { x: -20, y: -20, w: (maxX + 1) * W + 40, h: (maxD + 1) * rowH + 40 };
  const root = svg("svg", { direction: "rtl", "font-family": "Tahoma, sans-serif", "font-size": 14, "text-anchor": "middle" });
  const pos = (n) => ({ x: (maxX - n.x) * W + W / 2, y: n.depth * rowH });
  for (const n of nodes) for (const k of n.kids) {
    const a = pos(n), b = pos(k), mid = b.y - 20;
    root.append(svg("path", { d: `M${a.x} ${a.y + height(n)}V${mid}H${b.x}V${b.y}`, fill: "none", stroke: "#7d8b86", "stroke-width": 2 }));
  }
  let moved = false;
  for (const n of nodes) {
    const { x, y } = pos(n);
    [tree.brief(n.id), ...n.spouses].forEach((p, i) => {
      const g = svg("g", { cursor: "pointer" }), top = i ? y + 40 + (i - 1) * 22 : y, h = i ? 22 : 40;
      g.append(svg("rect", { x: x - 77, y: top, width: 154, height: h, rx: p.gender === "female" ? 14 : 3,
        fill: p.is_alive ? (p.gender === "female" ? "#f8dcea" : "#d5efe6") : "#c9ced3", stroke: p.is_alive ? "#1f6b57" : "#59616b",
        "stroke-dasharray": p.is_alive ? "none" : "5 3" }),
        svg("text", { x, y: top + h / 2 + 5, fill: "#17243d", "font-weight": i ? 400 : 700 }, (i ? "⚭ " : "") + p.label + (p.is_alive ? "" : " †")),
        svg("title", {}, p.name));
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
    view = { x: full.x + (full.w - w) / 2, y: full.y, w, h: w * (r.height || 500) / (r.width || 360) };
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
  const bar = el("div", null, "row");
  for (const [t, f] of [["تكبير +", () => zoom(0.8)], ["تصغير −", () => zoom(1.25)], ["الشجرة كلها", () => { view = { ...full }; apply(); }], ["حفظ صورة", save]]) {
    const b = el("button", t, "quiet"); b.type = "button"; b.onclick = f; bar.append(b);
  }
  box.replaceChildren(bar, root, el("small", "أخضر أو وردي: على قيد الحياة. رمادي متقطع †: متوفى. ⚭ زوج أو زوجة."));
  start();
}
