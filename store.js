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

export const TABLES = { persons: ["persons", "person_id"], marriages: ["marriages", "marriage_id"], kafala: ["sponsorships_kafala", "kafala_id"] };
const DEFAULTS = {
  persons: { first_name: "", nickname: null, gender: "male", is_alive: 1, public_visibility: "full", father_id: null, mother_id: null,
    is_external_ref: 0, manual_lineage_name: null, birth_date: null, birth_precision: "exact", death_date: null, death_precision: "exact" },
  marriages: { husband_id: null, wife_id: null, status: "current", start_date: null, end_date: null },
  sponsorships_kafala: { child_id: null, guardian_id: null },
};
export const emptyData = (passcode) => ({ passcode, seq: 0, persons: [], marriages: [], sponsorships_kafala: [], inbox: [] });
// الاستدعاء بنوع text/plain لتفادي طلب CORS التمهيدي
export async function remoteInbox(url, body) {
  if (!url.startsWith("https://script.google.com/")) throw new Error("رابط الصندوق غير صالح");
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(body) });
  const out = await res.json();
  if (out.error) throw new Error(out.error);
  return out;
}
export const rows = (d) => [d.persons, d.marriages, d.sponsorships_kafala];

export const autoVisibility = (gender, alive) => (alive && gender === "female" ? "minimal" : "full");
export function upsert(d, name, body, id) {
  const [table, pk] = TABLES[name];
  const clean = Object.fromEntries(Object.entries(body).map(([k, v]) => [k, typeof v === "boolean" ? Number(v) : v]));
  if (table === "persons" && id == null && !clean.public_visibility)
    clean.public_visibility = autoVisibility(clean.gender, clean.is_alive !== 0);
  if (table === "persons" && id != null && clean.is_alive === 0 && d.persons.find((r) => r.person_id === id)?.is_alive)
    clean.public_visibility = "full"; // عند تسجيل الوفاة
  if (id == null) d[table].push({ ...DEFAULTS[table], ...clean, [pk]: (id = ++d.seq) });
  else {
    const row = d[table].find((r) => r[pk] === id);
    if (!row) throw new Error("السجل غير موجود");
    Object.assign(row, clean);
  }
  return id;
}

// يزامن الزيجات مع حالة الطرفين: الوفاة تنهي الزواج القائم بتاريخها
export function sync(d) {
  const people = new Map(d.persons.map((p) => [p.person_id, p]));
  for (const p of d.persons) if (p.is_alive) { p.death_date = null; p.death_display = null; }
  for (const m of d.marriages) {
    const dead = [people.get(m.husband_id), people.get(m.wife_id)].filter((p) => p && !p.is_alive);
    if (m.status === "current" && dead.length) m.status = "widowed";
    if (m.status === "widowed") {
      if (!dead.length) m.status = "current";
      else { m.end_date = dead.map((p) => p.death_date).filter(Boolean).sort()[0] || null; m.end_display = null; }
    }
    if (m.status === "current") { m.end_date = null; m.end_display = null; }
  }
}

export function validate(d) {
  const people = new Map(d.persons.map((p) => [p.person_id, p]));
  const check = (ok, msg) => { if (!ok) throw new Error(msg); };
  const is = (id, g) => people.get(id)?.gender === g;
  for (const p of d.persons) {
    const who = `${p.first_name} (#${p.person_id}): `;
    check(p.first_name?.trim(), "الاسم مطلوب");
    check(p.father_id == null || is(p.father_id, "male"), who + "الأب يجب أن يكون ذكراً موجوداً");
    check(p.mother_id == null || is(p.mother_id, "female"), who + "الأم يجب أن تكون أنثى موجودة");
    check(!p.birth_date || !p.death_date || p.birth_date <= p.death_date, who + "الوفاة قبل الميلاد");
    const seen = new Set(), queue = [p.father_id, p.mother_id];
    while (queue.length) {
      const id = queue.pop();
      check(id !== p.person_id, who + "حلقة في النسب");
      if (id == null || seen.has(id)) continue;
      seen.add(id);
      queue.push(people.get(id)?.father_id, people.get(id)?.mother_id);
    }
  }
  const couples = new Set(), wives = new Set();
  for (const m of d.marriages) {
    check(is(m.husband_id, "male") && is(m.wife_id, "female"), "طرفا الزواج: زوج ذكر وزوجة أنثى");
    const k = `${m.husband_id}-${m.wife_id}-${m.start_date || ""}`;
    check(!couples.has(k), "زواج مكرر");
    couples.add(k);
    check(m.status !== "divorced" || m.end_date || m.end_display, "أدخل تاريخ الطلاق");
    check(!m.start_date || !m.end_date || m.start_date <= m.end_date, "تاريخ انتهاء الزواج قبل بدايته");
    if (m.status === "current") { check(!wives.has(m.wife_id), "الزوجة لديها زواج قائم؛ سجّل الطلاق أو الوفاة أولاً"); wives.add(m.wife_id); }
  }
  for (const k of d.sponsorships_kafala)
    check(people.has(k.child_id) && people.has(k.guardian_id) && k.child_id !== k.guardian_id, "تبنٍّ غير صالح أو مرتبط بشخص محذوف");
}

export function merge(d, keep, remove) {
  const a = d.persons.find((p) => p.person_id === keep), b = d.persons.find((p) => p.person_id === remove);
  if (!a || !b || keep === remove || a.gender !== b.gender) throw new Error("اختر سجلين مختلفين من الجنس نفسه");
  if ([a.father_id, a.mother_id].includes(remove) || [b.father_id, b.mother_id].includes(keep)) throw new Error("لا يمكن دمج شخص مع أحد والديه");
  for (const k of Object.keys(b)) if (a[k] == null && b[k] != null) a[k] = b[k];
  if (!b.is_alive) a.is_alive = 0;
  if (b.public_visibility === "minimal") a.public_visibility = "minimal";
  const swap = (list, cols) => list.forEach((r) => cols.forEach((c) => { if (r[c] === remove) r[c] = keep; }));
  swap(d.persons, ["father_id", "mother_id"]);
  swap(d.marriages, ["husband_id", "wife_id"]);
  swap(d.sponsorships_kafala, ["child_id", "guardian_id"]);
  const unique = (list, f) => [...new Map(list.map((r) => [f(r), r])).values()];
  d.marriages = unique(d.marriages, (m) => `${m.husband_id}-${m.wife_id}-${m.start_date}`);
  d.sponsorships_kafala = unique(d.sponsorships_kafala, (k) => `${k.child_id}-${k.guardian_id}`).filter((k) => k.child_id !== k.guardian_id);
  d.persons = d.persons.filter((p) => p.person_id !== remove);
}

// نسخة الزوار: خصوصيات الأحياء تُحذف قبل التشفير
export function publicCopy(d) {
  const hidden = new Set(d.persons.filter((p) => p.is_alive && p.public_visibility === "minimal").map((p) => p.person_id));
  const strip = (row, keys) => Object.fromEntries(Object.entries(row).filter(([k]) => !keys.includes(k)));
  return {
    inbox_url: d.inbox_url || null,
    persons: d.persons.map((p) => strip(p, hidden.has(p.person_id) ? ["birth_date", "birth_display", "birth_sort_year", "birth_precision", "notes", "source_note"] : [])),
    marriages: d.marriages.map((m) => strip(m, ["source_note"])),
    sponsorships_kafala: d.sponsorships_kafala.map((k) => hidden.has(k.child_id) || hidden.has(k.guardian_id) ? strip(k, ["notes", "source_note"]) : k),
  };
}

// استيراد CSV: الرمز محلي داخل الملف، و #12 يشير لشخص موجود
export const CSV_HEAD = "الرمز,الاسم,اللقب,الجنس,رمز_الأب,رمز_الأم,رمز_الزوج,تاريخ_الميلاد,تاريخ_الوفاة,خارج_العائلة,النسب";
export function importCsv(d, content) {
  const lines = content.replace(/^\ufeff/, "").split(/\r?\n/).filter((l) => l.replace(/[,;]/g, "").trim());
  const sep = lines[0]?.includes(";") ? ";" : ",";
  const table = lines.slice(1).map((l) => l.split(sep).map((c) => c.trim().replace(/^"|"$/g, "")));
  const date = (v) => {
    if (!v) return null;
    const m = v.match(/^(\d{4})-(\d\d?)-(\d\d?)$/) || v.match(/^(\d\d?)\/(\d\d?)\/(\d{4})$/)?.map((x, i, a) => i ? a[4 - i] : x);
    if (!m) throw new Error("تاريخ غير صالح: " + v);
    return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  };
  const ids = new Map();
  for (const [code, name, nickname, gender, , , , born, died, external, lineage] of table) {
    if (!code || ids.has(code)) throw new Error("رمز مفقود أو مكرر: " + name);
    if (!["ذكر", "أنثى", "انثى"].includes(gender)) throw new Error("الجنس (ذكر/أنثى) غير صالح: " + name);
    ids.set(code, upsert(d, "persons", { first_name: name, nickname: nickname || null, gender: gender === "ذكر" ? "male" : "female",
      birth_date: date(born), death_date: date(died), is_alive: !died, is_external_ref: external === "نعم", manual_lineage_name: lineage || null }));
  }
  const ref = (v) => {
    if (!v) return null;
    const id = v.startsWith("#") ? Number(v.slice(1)) : ids.get(v);
    if (!d.persons.some((p) => p.person_id === id)) throw new Error("رمز غير معروف: " + v);
    return id;
  };
  for (const [code, , , gender, father, mother, spouse] of table) {
    const id = ids.get(code);
    upsert(d, "persons", { father_id: ref(father), mother_id: ref(mother) }, id);
    const other = ref(spouse);
    if (!other) continue;
    const pair = gender === "ذكر" ? { husband_id: id, wife_id: other } : { husband_id: other, wife_id: id };
    if (!d.marriages.some((m) => m.husband_id === pair.husband_id && m.wife_id === pair.wife_id)) upsert(d, "marriages", pair);
  }
  return table.length;
}
