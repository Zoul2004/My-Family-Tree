// التشفير والبيانات وقواعد السلامة (تعمل كلها في المتصفح)
const enc = new TextEncoder();
const b64 = (u) => { let s = ""; for (const x of u) s += String.fromCharCode(x); return btoa(s); };
export const unb64 = (s) => Uint8Array.from(atob(s.replace(/\s/g, "")), (c) => c.charCodeAt(0));
export const toB64 = (text) => b64(enc.encode(text));
export const fromB64 = (s) => new TextDecoder().decode(unb64(s));

async function key(password, salt) {
  const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 600000 }, base,
    { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
export async function seal(obj, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(password, salt), enc.encode(JSON.stringify(obj)));
  return { salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(data)) };
}
export async function unseal(box, password) {
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(box.iv) },
      await key(password, unb64(box.salt)), unb64(box.data));
    return JSON.parse(new TextDecoder().decode(plain));
  } catch { throw new Error("الرمز أو كلمة المرور غير صحيحة"); }
}

export const TABLES = {
  persons: ["persons", "person_id"], marriages: ["marriages", "marriage_id"],
  kafala: ["sponsorships_kafala", "kafala_id"], affiliations: ["person_affiliations", "affiliation_id"],
};
const DEFAULTS = {
  persons: { first_name: "", quad_name: null, full_name: null, nickname: null, gender: "male", is_alive: 1,
    public_visibility: "minimal", birth_display: null, birth_sort_year: null, death_display: null,
    death_sort_year: null, father_id: null, mother_id: null, external_label: null,
    manual_lineage_name: null, is_external_ref: 0, source_note: null, notes: null },
  marriages: { husband_id: null, wife_id: null, status: "current", marriage_display: null,
    marriage_sort_year: null, end_display: null, end_sort_year: null, source_note: null },
  sponsorships_kafala: { child_id: null, guardian_id: null },
  person_affiliations: { person_id: null, origin_mode: "manual" },
};
export const emptyData = (passcode) => ({ passcode, seq: 0, persons: [], marriages: [],
  sponsorships_kafala: [], person_affiliations: [], inbox: [] });

export function upsert(data, name, body, id) {
  const [table, pk] = TABLES[name];
  const clean = Object.fromEntries(Object.entries(body).map(([k, v]) => [k, typeof v === "boolean" ? Number(v) : v]));
  if (name === "persons") {
    if (id == null && clean.is_external_ref !== 1 && clean.is_external_ref !== true &&
      clean.father_id == null && clean.mother_id == null)
      clean.manual_lineage_name = clean.manual_lineage_name || "حسينابي";
    if (clean.is_external_ref === 1 || clean.is_external_ref === true) {
      clean.manual_lineage_name = null;
      clean.external_label = clean.external_label || "خارج العائلة";
    }
    if (clean.birth_display) clean.birth_sort_year = Number(String(clean.birth_display).slice(0, 4)) || null;
    if (clean.death_display) clean.death_sort_year = Number(String(clean.death_display).slice(0, 4)) || null;
    if (clean.is_alive === 1 || clean.is_alive === true) {
      clean.death_display = null;
      clean.death_sort_year = null;
    }
    if (id != null) {
      const person = data.persons.find((p) => p.person_id === id);
      const becameDead = clean.is_alive === 0 || clean.is_alive === false ||
        (clean.death_display && person?.is_alive === 0);
      if (becameDead) {
        const deathDate = clean.death_display || person?.death_display;
        for (const m of data.marriages) {
          if (m.husband_id === id || m.wife_id === id) {
            m.status = "widowed";
            m.end_display = deathDate || m.end_display || null;
            m.end_sort_year = m.end_display ? Number(String(m.end_display).slice(0, 4)) || null : null;
          }
        }
      }
    }
  }
  if (name === "marriages") {
    if (clean.marriage_display) clean.marriage_sort_year = Number(String(clean.marriage_display).slice(0, 4)) || null;
    if (clean.status === "divorced" || clean.status === "widowed") {
      if (clean.end_display) clean.end_sort_year = Number(String(clean.end_display).slice(0, 4)) || null;
    } else {
      clean.end_display = null;
      clean.end_sort_year = null;
    }
  }
  if (id == null) data[table].push({ ...DEFAULTS[table], ...clean, [pk]: (id = ++data.seq) });
  else {
    const row = data[table].find((r) => r[pk] === id);
    if (!row) throw new Error("السجل غير موجود");
    Object.assign(row, clean);
  }
  return id;
}

export function validate(d) {
  const people = new Map(d.persons.map((p) => [p.person_id, p]));
  const check = (ok, msg) => { if (!ok) throw new Error(msg); };
  const is = (id, gender) => people.get(id)?.gender === gender;
  for (const p of d.persons) {
    check(p.first_name?.trim(), "الاسم مطلوب");
    check(p.father_id == null || is(p.father_id, "male"), "الأب يجب أن يكون ذكراً موجوداً");
    check(p.mother_id == null || is(p.mother_id, "female"), "الأم يجب أن تكون أنثى موجودة");
    const seen = new Set(), queue = [p.father_id, p.mother_id];
    while (queue.length) {
      const id = queue.pop();
      check(id !== p.person_id, "حلقة في النسب");
      if (id == null || seen.has(id)) continue;
      seen.add(id);
      queue.push(people.get(id)?.father_id, people.get(id)?.mother_id);
    }
  }
  const couples = new Set();
  for (const m of d.marriages) {
    check(is(m.husband_id, "male") && is(m.wife_id, "female"), "طرفا الزواج غير صالحين");
    const k = `${m.husband_id}-${m.wife_id}-${m.marriage_display || ""}`;
    check(!couples.has(k), "زواج مكرر");
    couples.add(k);
  }
  for (const k of d.sponsorships_kafala)
    check(people.has(k.child_id) && people.has(k.guardian_id) && k.child_id !== k.guardian_id, "كفالة غير صالحة أو مرتبطة بشخص محذوف");
  for (const a of d.person_affiliations) check(people.has(a.person_id), "انتماء لشخص غير موجود");
}

export function merge(d, keep, remove) {
  const a = d.persons.find((p) => p.person_id === keep), b = d.persons.find((p) => p.person_id === remove);
  if (!a || !b || keep === remove || a.gender !== b.gender) throw new Error("اختر سجلين مختلفين من الجنس نفسه");
  if ([a.father_id, a.mother_id].includes(remove) || [b.father_id, b.mother_id].includes(keep))
    throw new Error("لا يمكن دمج شخص مع أحد والديه");
  for (const k of Object.keys(a)) if (a[k] == null && b[k] != null) a[k] = b[k];
  if (b.public_visibility === "minimal") a.public_visibility = "minimal";
  const swap = (rows, cols) => rows.forEach((r) => cols.forEach((c) => { if (r[c] === remove) r[c] = keep; }));
  swap(d.persons, ["father_id", "mother_id"]);
  swap(d.marriages, ["husband_id", "wife_id"]);
  swap(d.sponsorships_kafala, ["child_id", "guardian_id"]);
  swap(d.person_affiliations, ["person_id"]);
  const unique = (rows, f) => [...new Map(rows.map((r) => [f(r), r])).values()];
  d.marriages = unique(d.marriages, (m) => `${m.husband_id}-${m.wife_id}-${m.marriage_display}`);
  d.sponsorships_kafala = unique(d.sponsorships_kafala, (k) => `${k.child_id}-${k.guardian_id}`)
    .filter((k) => k.child_id !== k.guardian_id);
  d.persons = d.persons.filter((p) => p.person_id !== remove);
}

// نسخة الزوار: البيانات الخاصة تُحذف قبل التشفير، لا عند العرض فقط
export function publicCopy(d) {
  const hidden = new Set(d.persons.filter((p) => p.is_alive && p.public_visibility === "minimal").map((p) => p.person_id));
  const strip = (row, keys) => Object.fromEntries(Object.entries(row).filter(([k]) => !keys.includes(k)));
  return {
    persons: d.persons.map((p) => hidden.has(p.person_id) ? strip(p, ["birth_display","birth_calendar","birth_precision",
      "birth_sort_year","death_display","death_calendar","death_precision","death_sort_year","notes","source_note"]) : p),
    marriages: d.marriages.map((m) => hidden.has(m.husband_id) || hidden.has(m.wife_id)
      ? strip(m, ["marriage_display","marriage_sort_year","end_display","end_sort_year","source_note"]) : m),
    sponsorships_kafala: d.sponsorships_kafala.map((k) => hidden.has(k.child_id) || hidden.has(k.guardian_id)
      ? strip(k, ["notes","source_note"]) : k),
    person_affiliations: d.person_affiliations.map((a) => strip(a, ["source_note"])),
  };
}
export const rows = (d) => [d.persons, d.marriages, d.sponsorships_kafala, d.person_affiliations];
