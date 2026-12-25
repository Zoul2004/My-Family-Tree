import { Tree } from "./lineage.js";
import { seal, unseal, toB64, fromB64, emptyData, upsert, validate, merge, publicCopy, rows, TABLES } from "./store.js";
const $ = (s) => document.querySelector(s);
const role = "owner";
let people = [];

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function say(text) {
  const m = $("#msg");
  m.textContent = text;
  m.hidden = false;
  m.scrollIntoView({ block: "nearest" });
}
let data = null, password = "", gh = null, sha = null;
const FILE = "/contents/data/family.json";
async function github(path, options = {}) {
  const res = await fetch(`https://api.github.com/repos/${gh.repo}${path}`, { ...options, cache: "no-store",
    headers: { Authorization: "Bearer " + gh.token, Accept: "application/vnd.github+json" } });
  if (res.status === 404 && !options.method) return null;
  if (!res.ok) throw new Error(res.status === 409 ? "عدّل شخص آخر البيانات. حدّث الصفحة وأعد المحاولة." : `خطأ من GitHub (${res.status})`);
  return res.json();
}
async function download(ref) {
  const info = await github(FILE + (ref ? "?ref=" + ref : ""));
  if (!info) return null;
  const blob = await github("/git/blobs/" + info.sha);
  return { sha: info.sha, file: JSON.parse(fromB64(blob.content)) };
}
async function commit(next, message, key = password) {
  validate(next);
  const file = { admin: await seal(next, key), public: await seal(publicCopy(next), next.passcode) };
  const out = await github(FILE, { method: "PUT", body: JSON.stringify({ message, content: toB64(JSON.stringify(file)), sha: sha || undefined }) });
  sha = out.content.sha;
  data = next;
  password = key;
}
async function api(path, method = "GET", body) {
  const url = new URL(path, "https://local"), [a, b, c] = url.pathname.split("/").filter(Boolean);
  const tree = () => new Tree(rows(data), false), next = structuredClone(data);
  if (a === "persons") return tree().search({}, 100000);
  if (b === "inbox") {
    if (method === "GET") return next.inbox.filter((r) => r.status === "pending");
    if (c) next.inbox.find((r) => r.submission_id === Number(c)).status = body.status;
    else {
      const r = JSON.parse(fromB64(body.code.trim().replace(/^FT1:/, "")));
      next.inbox.push({ submission_id: ++next.seq, status: "pending", title: String(r.title), target_id: r.target_id,
        payload_json: JSON.stringify({ message: String(r.message) }), submitter_label: r.submitter_label, source_note: r.source_note });
    }
    return commit(next, "inbox");
  }
  if (b === "snapshots") {
    if (!c) return (await github("/commits?path=data/family.json&per_page=30")) || [];
    const old = await download(c), restored = await unseal(old.file.admin, password);
    return commit({ ...restored, passcode: data.passcode, inbox: data.inbox, seq: Math.max(data.seq, restored.seq) }, "restore");
  }
  if (b === "merge") { merge(next, body.keep_id, body.remove_id); return commit(next, "merge"); }
  if (b === "passcode") {
    if (body.passcode) next.passcode = body.passcode;
    return commit(next, "passwords", body.password || password);
  }
  const [table, pk] = TABLES[b], id = c ? Number(c) : null;
  if (method === "GET") {
    const of = (t, ...cols) => data[t].filter((r) => cols.some((k) => r[k] === id));
    return { person: of("persons", "person_id")[0], marriages: of("marriages", "husband_id", "wife_id"),
      kafala: of("sponsorships_kafala", "child_id", "guardian_id"), affiliations: of("person_affiliations", "person_id") };
  }
  if (method === "DELETE") {
    next[table] = next[table].filter((r) => r[pk] !== id);
    await commit(next, "delete " + b);
    return {};
  }
  const saved = upsert(next, b, body, id);
  await commit(next, "save " + b);
  return { id: saved };
}

function button(text, action, quiet) {
  const b = el("button", text, quiet ? "quiet" : "");
  b.type = "button";
  b.onclick = () => Promise.resolve(action()).catch((e) => say(e.message));
  return b;
}

// ---------- مولّد النماذج ----------
const CAL = [["", "—"], ["gregorian", "ميلادي"], ["hijri", "هجري"], ["mixed", "مختلط"]];
const PREC = [["unknown", "غير معروف"], ["exact", "دقيق"], ["year", "السنة"], ["approx", "تقريبي"]];
const YESNO = [["true", "نعم"], ["false", "لا"]];
const PERSON = [
  ["first_name", "الاسم الأول"], ["gender", "الجنس", [["male", "ذكر"], ["female", "أنثى"]]],
  ["is_alive", "على قيد الحياة", YESNO], ["public_visibility", "ظهور للزوار", [["minimal", "محدود"], ["full", "كامل"]]],
  ["father_id", "الأب", "male"], ["mother_id", "الأم", "female"],
  ["birth_display", "تاريخ الميلاد"], ["birth_calendar", "تقويم الميلاد", CAL], ["birth_precision", "دقة الميلاد", PREC],
  ["birth_sort_year", "سنة الميلاد للترتيب", "number"], ["death_display", "تاريخ الوفاة"],
  ["death_calendar", "تقويم الوفاة", CAL], ["death_precision", "دقة الوفاة", PREC], ["death_sort_year", "سنة الوفاة للترتيب", "number"],
  ["is_external_ref", "من خارج العائلة", [["false", "لا"], ["true", "نعم"]]], ["external_label", "تسمية الخارجي"],
  ["manual_lineage_name", "النسب اليدوي"], ["source_note", "المصدر"], ["notes", "ملاحظات"],
];
const RELATED = {
  marriages: ["الزيجات", "marriage_id", [["husband_id", "الزوج", "male"], ["wife_id", "الزوجة", "female"],
    ["status", "الحالة", [["current", "قائم"], ["divorced", "طلاق"], ["widowed", "ترمل"]]],
    ["marriage_display", "تاريخ الزواج"], ["marriage_sort_year", "سنة الزواج", "number"],
    ["end_display", "تاريخ الانتهاء"], ["end_sort_year", "سنة الانتهاء", "number"], ["source_note", "المصدر"]]],
  kafala: ["الكفالة", "kafala_id", [["child_id", "المكفول", "any"], ["guardian_id", "الكافل", "any"],
    ["notes", "ملاحظات"], ["source_note", "المصدر"]]],
  affiliations: ["الانتماءات", "affiliation_id", [["tribe", "القبيلة"], ["clan", "الفخذ"], ["village", "القرية"],
    ["origin_mode", "النوع", [["manual", "يدوي"], ["inherited", "موروث"], ["external", "خارجي"]]], ["source_note", "المصدر"]]],
};

function form(title, fields, values, submit) {
  const f = el("form", null, "panel"), grid = el("div", null, "fields");
  for (const [name, label, type] of fields) {
    if (name === "manual_lineage_name" && role !== "owner") continue;
    let input;
    if (Array.isArray(type) || ["male", "female", "any"].includes(type)) {
      input = el("select");
      const options = Array.isArray(type) ? type : [["", "—"],
        ...people.filter((p) => type === "any" || p.gender === type).map((p) => [p.id, `${p.name} (#${p.id})`])];
      options.forEach(([v, t]) => input.add(new Option(t, v)));
    } else {
      input = el("input");
      input.type = type || "text";
    }
    input.name = name;
    const value = values[name];
    if (value != null) input.value = name.startsWith("is_") ? String(Boolean(value)) : value;
    input.dataset.start = values.saved ? input.value : "";
    const wrap = el("label", label);
    wrap.append(input);
    grid.append(wrap);
  }
  f.append(el("h2", title), grid, el("button", "حفظ"));
  f.onsubmit = (e) => {
    e.preventDefault();
    const body = {};
    for (const input of grid.querySelectorAll("input,select")) {
      const { name, value } = input;
      if (value === input.dataset.start) continue;
      const numeric = name.endsWith("_id") || name.endsWith("_year");
      body[name] = value === "" ? (name === "marriage_display" ? "" : null)
        : name.startsWith("is_") ? value === "true" : numeric ? Number(value) : value;
    }
    submit(body).then(() => say("تم الحفظ")).catch((err) => say(err.message));
  };
  return f;
}

// ---------- الأقسام ----------
const show = (...nodes) => $("#view").replaceChildren(...nodes);
const loadPeople = async () => { people = await api("/persons"); };

async function personsView() {
  await loadPeople();
  const filter = el("input"), list = el("div", null, "row");
  filter.placeholder = "ابحث بالاسم";
  const draw = () => list.replaceChildren(...people.filter((p) => p.name.includes(filter.value)).slice(0, 30)
    .map((p) => button(p.name, () => editPerson(p.id), true)));
  filter.oninput = draw;
  draw();
  show(button("إضافة شخص", () => addPerson({})), filter, list);
}

function addPerson(values, after) {
  show(form("شخص جديد", PERSON, values, async (body) => {
    const { id } = await api("/admin/persons", "POST", { ...values, ...body });
    if (after) await after(id);
    await loadPeople();
    await editPerson(id);
  }));
}

async function editPerson(id) {
  const data = await api("/admin/persons/" + id), p = data.person;
  const male = p.gender === "male", bar = el("nav");
  bar.append(
    button("إضافة ابن/ابنة", () => addPerson({ [male ? "father_id" : "mother_id"]: id })),
    ...[["father_id", "إضافة أب", "male"], ["mother_id", "إضافة أم", "female"]].filter(([k]) => !p[k])
      .map(([k, t, gender]) => button(t, () => addPerson({ gender }, (n) => api("/admin/persons/" + id, "PATCH", { [k]: n })))),
  );
  if (role === "owner") bar.append(button("حذف الشخص", async () => {
    if (!confirm("حذف هذا الشخص؟")) return;
    await api("/admin/persons/" + id, "DELETE");
    await personsView();
  }, true));
  const nodes = [bar, form(`تعديل #${id}`, PERSON, { ...p, saved: true },
    async (body) => { await api("/admin/persons/" + id, "PATCH", body); await editPerson(id); })];
  for (const [path, [title, key, fields]] of Object.entries(RELATED)) {
    const extra = path === "affiliations" ? { person_id: id }
      : path === "kafala" ? { child_id: id } : { [male ? "husband_id" : "wife_id"]: id };
    const box = el("details", null, "panel");
    box.append(el("summary", `${title} (${data[path].length})`));
    for (const row of data[path]) {
      box.append(form(`تعديل #${row[key]}`, fields, { ...row, saved: true },
        async (body) => { await api(`/admin/${path}/${row[key]}`, "PATCH", body); await editPerson(id); }),
      button("حذف", async () => {
        if (!confirm("تأكيد الحذف؟")) return;
        await api(`/admin/${path}/${row[key]}`, "DELETE");
        await editPerson(id);
      }, true));
    }
    box.append(form("إضافة", fields, extra,
      async (body) => { await api("/admin/" + path, "POST", { ...extra, ...body }); await editPerson(id); }));
    nodes.push(box);
  }
  show(...nodes);
}

async function inboxView() {
  const rows_ = await api("/admin/inbox");
  const paste = form("استيراد بلاغ", [["code", "الصق رمز البلاغ"]], {}, async (b) => { await api("/admin/inbox", "POST", b); await inboxView(); });
  if (!rows_.length) return show(paste, el("p", "لا توجد بلاغات بانتظار المراجعة."));
  show(paste, ...rows_.map((r) => {
    const box = el("div", null, "panel");
    box.append(el("h3", r.title), el("p", JSON.parse(r.payload_json).message),
      el("p", `المرسل: ${r.submitter_label || "—"}، المصدر: ${r.source_note || "—"}`));
    if (r.target_id) box.append(button("فتح السجل", async () => { await loadPeople(); await editPerson(r.target_id); }, true));
    for (const [status, text] of [["approved", "قبول"], ["rejected", "رفض"], ["archived", "أرشفة"]])
      box.append(button(text, async () => { await api("/admin/inbox/" + r.submission_id, "POST", { status }); await inboxView(); }));
    return box;
  }));
}

async function snapshotsView() {
  const list = await api("/admin/snapshots");
  show(el("p", "كل حفظ نسخة محفوظة في GitHub."), ...list.map((r) => {
    const box = el("div", `${r.commit.author.date}: ${r.commit.message}`, "panel");
    box.append(button("استعادة", async () => {
      if (!confirm("استبدال البيانات الحالية بهذه النسخة؟")) return;
      await api("/admin/snapshots/" + r.sha, "POST");
      say("تمت الاستعادة");
    }, true));
    return box;
  }));
}

async function ownerView() {
  await loadPeople();
  show(
    form("دمج سجلين مكررين", [["keep_id", "السجل الباقي", "any"], ["remove_id", "السجل المحذوف", "any"]], {}, async (b) => {
      if (!confirm("تأكيد الدمج؟")) throw new Error("أُلغي الدمج");
      await api("/admin/merge", "POST", b);
      await ownerView();
    }),
    form("تغيير الرمز أو كلمة المرور (12+)", [["passcode", "رمز العائلة الجديد", "password"], ["password", "كلمة مرور الإدارة الجديدة", "password"]], {},
      async (b) => {
        if (Object.values(b).some((v) => v && v.length < 12)) throw new Error("12 خانة على الأقل");
        await api("/admin/passcode", "POST", b);
      }),
  );
}

function showLogin() {
  $("#app").hidden = true;
  $("#login").hidden = false;
}
async function start() {
  $("#login").hidden = true;
  $("#app").hidden = false;
  const tabs = [["الأفراد", personsView], ["صندوق الوارد", inboxView], ["النسخ السابقة", snapshotsView], ["المالك", ownerView]];
  $("#nav").replaceChildren(...tabs.map(([t, view]) => button(t, () => { $("#msg").hidden = true; return view(); })),
    button("خروج", () => location.reload(), true));
  await personsView();
}
$("#login-form").onsubmit = async (e) => {
  e.preventDefault();
  try {
    const f = Object.fromEntries(new FormData(e.target));
    gh = { repo: f.repo.trim(), token: f.token.trim() };
    if (!(await github(""))) throw new Error("المستودع غير موجود أو الرمز لا يصل إليه");
    const current = await download();
    if (current) {
      sha = current.sha;
      data = await unseal(current.file.admin, f.password);
      password = f.password;
    } else {
      if (f.passcode.length < 12) throw new Error("أدخل رمز العائلة للإعداد الأول");
      await commit(emptyData(f.passcode), "setup", f.password);
    }
    e.target.reset();
    $("#msg").hidden = true;
    await start();
  } catch (err) {
    say(err.message);
  }
};
if (location.hostname.endsWith(".github.io"))
  $("[name=repo]").value = location.hostname.split(".")[0] + "/" + location.pathname.split("/")[1];
showLogin();
