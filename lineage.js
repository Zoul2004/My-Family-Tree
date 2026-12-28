export const FAMILY = "حسينابي";
const MONTHS = ["يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];
export function showDate(iso, precision, old) {
  if (!iso) return old || null;
  const [y, m, d] = iso.split("-").map(Number);
  return precision === "year" ? String(y) : (precision === "approx" ? "حوالي " : "") + `${d} ${MONTHS[m - 1]} ${y}`;
}
export const norm = (t) => t.replace(/[\u064B-\u065F\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
  .split(/\s+/).filter((w) => w && w !== "بن" && w !== "بنت").join(" ");

export const marriageText = (m) => {
  const from = m.start ? ` من ${m.start}` : "";
  if (m.status === "current") return "زواج قائم" + from;
  const span = from ? `زواج${from}${m.end ? ` إلى ${m.end}` : ""}` : m.end ? `انتهى الزواج في ${m.end}` : "زواج منتهٍ";
  return `${span} · السبب: ${m.status === "divorced" ? "طلاق" : "وفاة"}`;
};

export class Tree {
  constructor([people, marriages, kafala], visitor) {
    this.visitor = visitor;
    this.people = new Map(people.map((p) => [p.person_id, p]));
    this.marriages = marriages;
    this.kafala = kafala;
  }
  lineages(id, seen = new Set()) {
    const p = this.people.get(id);
    if (!p || seen.has(id)) return [];
    seen.add(id);
    const own = p.manual_lineage_name || (p.is_external_ref && p.external_label);
    if (own) return [own];
    let list = [...this.lineages(p.father_id, seen), ...this.lineages(p.mother_id, seen)];
    if (!list.length && !p.is_external_ref && !this.people.has(p.father_id) && !this.people.has(p.mother_id)) list = [FAMILY];
    list = [...new Set(list)];
    return list.includes(FAMILY) ? [FAMILY, ...list.filter((l) => l !== FAMILY)] : list;
  }
  labels(id) {
    const female = this.people.get(id).gender === "female";
    return this.lineages(id).map((l) => (female && l === FAMILY ? l + "ة" : l));
  }
  chain(id, limit = 99) {
    const parts = [], seen = new Set();
    for (let p = this.people.get(id); p && !seen.has(p) && parts.length < limit; p = this.people.get(p.father_id)) { seen.add(p); parts.push(p.first_name); }
    return parts.join(" ");
  }
  name(id, limit) {
    if (!this.people.has(id)) return null;
    const main = this.labels(id)[0];
    return this.chain(id, limit) + (main ? ` (${main})` : "");
  }
  title(id) {
    const p = this.people.get(id);
    return p ? this.chain(id, 3) + (p.nickname ? ` «${p.nickname}»` : "") : null;
  }
  brief(id) {
    const p = this.people.get(id);
    return p ? { id, label: p.first_name + (p.nickname ? ` (${p.nickname})` : ""), name: this.name(id, 3) + (p.nickname ? ` «${p.nickname}»` : ""),
      gender: p.gender, is_alive: !!p.is_alive } : null;
  }
  list(ids) {
    const born = (i) => this.people.get(i).birth_date || "9999";
    return [...new Set(ids)].filter((i) => this.people.has(i)).sort((a, b) => born(a).localeCompare(born(b)) || a - b).map((i) => this.brief(i));
  }
  children(id) {
    return [...this.people.values()].filter((p) => p.father_id === id || p.mother_id === id).map((p) => p.person_id);
  }
  view(id) {
    const p = this.people.get(id), hide = (i) => { const x = this.people.get(i); return this.visitor && x.is_alive && x.public_visibility === "minimal"; };
    const others = [...this.people.values()].filter((x) => x !== p);
    const same = (x, k) => p[k] != null && p[k] === x[k];
    const sib = (f) => this.list(others.filter(f).map((x) => x.person_id));
    const siblings = {
      "إخوة أشقاء": sib((x) => same(x, "father_id") && same(x, "mother_id")),
      "إخوة لأب": sib((x) => same(x, "father_id") && !same(x, "mother_id")),
      "إخوة لأم": sib((x) => same(x, "mother_id") && !same(x, "father_id")),
    };
    const male = p.gender === "male", [mine, theirs, other] = male ? ["husband_id", "wife_id", "mother_id"] : ["wife_id", "husband_id", "father_id"];
    const groups = new Map(), group = (k) => groups.get(k) || groups.set(k, { marriages: [], kids: [] }).get(k);
    for (const m of this.marriages) if (m[mine] === id)
      group(m[theirs]).marriages.push({ status: m.status, start: showDate(m.start_date, null, m.marriage_display), end: showDate(m.end_date, null, m.end_display) });
    for (const c of this.children(id)) group(this.people.get(c)[other] ?? null).kids.push(c);
    const relatives = {};
    for (const [parent, m, f] of [[p.father_id, "الأعمام", "العمات"], [p.mother_id, "الأخوال", "الخالات"]]) {
      const x = this.people.get(parent);
      if (!x) continue;
      const list = this.list([...this.people.values()].filter((y) => y !== x &&
        ((x.father_id != null && x.father_id === y.father_id) || (x.mother_id != null && x.mother_id === y.mother_id))).map((y) => y.person_id));
      relatives[m] = list.filter((y) => y.gender === "male");
      relatives[f] = list.filter((y) => y.gender === "female");
    }
    const adopt = (from, to) => this.list(this.kafala.filter((k) => k[from] === id).map((k) => k[to]));
    return { id, title: this.title(id), full: this.name(id), lineages: this.labels(id), alive: !!p.is_alive,
      birth: hide(id) ? null : showDate(p.birth_date, p.birth_precision, p.birth_display),
      death: showDate(p.death_date, p.death_precision, p.death_display), notes: hide(id) ? null : p.notes,
      father: this.brief(p.father_id), mother: this.brief(p.mother_id), me: this.brief(id),
      families: [...groups].map(([s, g]) => ({ spouse: this.brief(s), marriages: g.marriages, children: this.list(g.kids) })),
      groups: { ...siblings, ...relatives, "المتبني": adopt("child_id", "guardian_id"), "المتبنَّون": adopt("guardian_id", "child_id") } };
  }
  search(q = "") {
    const needle = norm(q);
    return this.list([...this.people.values()].filter((p) => norm(`${this.name(p.person_id)} ${p.nickname || ""}`).includes(needle)).map((p) => p.person_id)).sort((a, b) => a.name.localeCompare(b.name, "ar"));
  }
  // تخطيط الشجرة كاملة: كل شخص يظهر مرة، والقادم بالزواج يظهر تحت زوجه
  layout() {
    const all = [...this.people.values()], get = (i) => this.people.get(i);
    const spouses = (id) => this.marriages.flatMap((m) => m.husband_id === id ? [m.wife_id] : m.wife_id === id ? [m.husband_id] : []);
    // حالة آخر زواج مع هذا الطرف
    const status = (a, b) => this.marriages.filter((m) => (m.husband_id === a && m.wife_id === b) || (m.wife_id === a && m.husband_id === b)).at(-1)?.status;
    const orphan = (p) => p && !get(p.father_id) && !get(p.mother_id);
    const married = new Set(all.filter((p) => orphan(p) && spouses(p.person_id).some((s) => !orphan(get(s)) ||
      (p.gender === "female" && orphan(get(s))))).map((p) => p.person_id));
    const parent = (p) => [p.father_id, p.mother_id].find((i) => get(i) && !married.has(i)) ?? get(p.father_id)?.person_id ?? get(p.mother_id)?.person_id;
    const nodes = [], seen = new Set();
    let x = 0;
    const place = (id, depth) => {
      seen.add(id);
      const node = { id, depth, spouses: this.list(spouses(id)).map((s) => ({ ...s, status: status(id, s.id) })), kids: [] };
      // ترتيب الأبناء حسب الطرف الآخر، مع مسافة بين كل مجموعة
      const group = (c) => node.spouses.findIndex((s) => s.id === [get(c.id).father_id, get(c.id).mother_id].find((i) => i !== id));
      let last = null;
      for (const c of this.list(all.filter((p) => parent(p) === id).map((p) => p.person_id)).sort((a, b) => group(a) - group(b))) {
        if (seen.has(c.id)) continue;
        const g = group(c);
        if (last !== null && g !== last) x += 0.3;
        last = g;
        const kid = place(c.id, depth + 1);
        kid.group = g;
        node.kids.push(kid);
      }
      node.x = node.kids.length ? (node.kids[0].x + node.kids.at(-1).x) / 2 : x++;
      nodes.push(node);
      return node;
    };
    for (const p of all) if (parent(p) == null && !married.has(p.person_id)) place(p.person_id, 0);
    const shown = new Set(nodes.flatMap((n) => [n.id, ...n.spouses.map((s) => s.id)]));
    for (const p of all) if (!shown.has(p.person_id) && !seen.has(p.person_id)) place(p.person_id, 0);
    return nodes;
  }
}
