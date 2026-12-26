const PRIVATE = ["birth_display","birth_sort_year","death_display","death_sort_year","notes","source_note"];
const MONTHS = ["يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];
export function formatDate(value) {
  if (!value) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const day = Number(match[3]), month = Number(match[2]);
  return `${day} ${MONTHS[month - 1] || ""} ${match[1]}`.trim();
}
const norm = (t) => t.replace(/[\u064B-\u065F\u0670\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
  .split(/\s+/).filter((w) => w && w !== "بن" && w !== "بنت").join(" ");

export class Tree {
  constructor([people, marriages, kafala, affils], visitor) {
    this.visitor = visitor;
    this.people = new Map(people.map((p) => [p.person_id, p]));
    Object.assign(this, { marriages, kafala, affils });
  }
  static async load(db, visitor) {
    const res = await db.batch(["persons", "marriages ORDER BY marriage_sort_year, marriage_id",
      "sponsorships_kafala", "person_affiliations"].map((t) => db.prepare("SELECT * FROM " + t)));
    return new Tree(res.map((r) => r.results), visitor);
  }
  name(id, limit) {
    const me = this.people.get(id);
    if (!me) return null;
    if (limit === 4 && me.quad_name) return me.quad_name;
    if (!limit && me.full_name) return me.full_name;
    let parts = [], broken = true, seen = new Set();
    for (let p = me; p && !seen.has(p.person_id); p = this.people.get(p.father_id)) {
      seen.add(p.person_id);
      if (p.manual_lineage_name) { parts.push(...p.manual_lineage_name.trim().split(/\s+(?:بن|بنت)\s+/)); broken = false; break; }
      if (p.is_external_ref && p.external_label) { parts.push(p.external_label); broken = false; break; }
      parts.push(p.first_name);
    }
    if (!broken && limit) broken = parts.length > 0;
    if (limit && parts.length >= limit) { parts = parts.slice(0, limit); broken = false; }
    let text = parts[0];
    if (parts.length > 1) text += " " + parts.slice(1).join(" ");
    return limit ? text : (broken ? text + " حسينابي" : text);
  }
  hidden(id) {
    const p = this.people.get(id);
    return this.visitor && p.is_alive === 1 && p.public_visibility === "minimal";
  }
  brief(id) {
    const p = this.people.get(id);
    return p ? { id, first_name: p.first_name, name: this.name(id, 4), quad_name: p.quad_name || this.name(id, 4),
      full_name: p.full_name || this.name(id), nickname: p.nickname || null, gender: p.gender,
      is_alive: !!p.is_alive, is_external: !!p.is_external_ref } : null;
  }
  ordered(ids) {
    const year = (i) => this.people.get(i).birth_sort_year || 9999;
    return [...ids].sort((a, b) => year(a) - year(b) || a - b).map((i) => this.brief(i));
  }
  children(id) {
    return [...this.people.values()].filter((p) => p.father_id === id || p.mother_id === id).map((p) => p.person_id);
  }
  siblings(id) {
    const me = this.people.get(id), out = { full: [], paternal: [], maternal: [], unspecified: [] };
    for (const p of this.people.values()) {
      if (p.person_id === id) continue;
      const f = me.father_id && me.father_id === p.father_id, m = me.mother_id && me.mother_id === p.mother_id;
      const kind = f && m ? "full" : f ? (me.mother_id && p.mother_id ? "paternal" : "unspecified")
        : m ? (me.father_id && p.father_id ? "maternal" : "unspecified") : null;
      if (kind) out[kind].push(p.person_id);
    }
    for (const k in out) out[k] = this.ordered(out[k]);
    return out;
  }
  families(id) {
    const male = this.people.get(id).gender === "male";
    const [mine, theirs, other] = male ? ["husband_id", "wife_id", "mother_id"] : ["wife_id", "husband_id", "father_id"];
    const groups = new Map();
    const group = (k) => groups.get(k) || groups.set(k, { marriages: [], children: [] }).get(k);
    for (const m of this.marriages) {
      if (m[mine] !== id) continue;
      const info = { status: m.status };
      if (!this.hidden(m.husband_id) && !this.hidden(m.wife_id))
        Object.assign(info, { start: m.marriage_display || null, end: m.end_display });
      group(m[theirs]).marriages.push(info);
    }
    for (const c of this.children(id)) group(this.people.get(c)[other]).children.push(c);
    return [...groups].map(([spouse, g]) => ({ spouse: this.brief(spouse), marriages: g.marriages,
      children: this.ordered(g.children),
      spouse_other_children: this.ordered(spouse ? this.children(spouse).filter((c) => !g.children.includes(c)) : []) }));
  }
  view(id) {
    const p = this.people.get(id);
    const person = { ...this.brief(id),
      names: { full: p.full_name || this.name(id), quad: p.quad_name || this.name(id, 4),
        father_quad: this.name(p.father_id, 4), mother_quad: this.name(p.mother_id, 4) },
      affiliations: this.affils.filter((a) => a.person_id === id)
        .map(({ tribe, clan, village, origin_mode }) => ({ tribe, clan, village, origin_mode })) };
    if (!this.hidden(id)) for (const k of PRIVATE) person[k] = p[k];
    const relatives = { paternal_uncles: [], paternal_aunts: [], maternal_uncles: [], maternal_aunts: [] };
    for (const [side, parent] of [["paternal", p.father_id], ["maternal", p.mother_id]]) {
      if (!this.people.has(parent)) continue;
      for (const s of Object.values(this.siblings(parent)).flat())
        relatives[`${side}_${s.gender === "male" ? "uncles" : "aunts"}`].push(s);
    }
    const kafala = { guardians: [], sponsored: [] };
    for (const k of this.kafala)
      for (const [field, oth, key] of [["child_id", "guardian_id", "guardians"], ["guardian_id", "child_id", "sponsored"]]) {
        if (k[field] !== id) continue;
        const item = this.brief(k[oth]);
        if (!this.hidden(id) && !this.hidden(k[oth])) item.notes = k.notes;
        kafala[key].push(item);
      }
    return { person, father: this.brief(p.father_id), mother: this.brief(p.mother_id),
      families: this.families(id), siblings: this.siblings(id), relatives, kafala };
  }
  search({ q = "", gender, alive, tribe, village }, limit) {
    const needle = norm(q);
    const ids = [...this.people.values()].filter((p) =>
      (!gender || p.gender === gender) && (alive == null || String(!!p.is_alive) === alive) &&
      (!(tribe || village) || this.affils.some((a) => a.person_id === p.person_id &&
        (!tribe || a.tribe === tribe) && (!village || a.village === village))) &&
      norm(this.name(p.person_id)).includes(needle)).map((p) => p.person_id);
    return this.ordered(ids).slice(0, limit);
  }
  filters() {
    const uniq = (k) => [...new Set(this.affils.map((a) => a[k]).filter(Boolean))].sort();
    return { tribe: uniq("tribe"), village: uniq("village") };
  }
  stats() {
    const all = [...this.people.values()], count = (f) => all.filter(f).length;
    return { total: all.length, male: count((p) => p.gender === "male"), female: count((p) => p.gender === "female"),
      alive: count((p) => p.is_alive), marriages: this.marriages.length };
  }
}
