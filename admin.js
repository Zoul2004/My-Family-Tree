import { Tree } from "./lineage.js";
import { sync, importCsv, CSV_HEAD, seal, unseal, toB64, fromB64, emptyData, upsert, validate, merge, publicCopy, rows, TABLES } from "./store.js";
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
  delete next.person_affiliations;
  sync(next);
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
  if (a === "persons") return tree().search();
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
  if (b === "import") { const n = importCsv(next, body.text); await commit(next, "import"); return { n }; }
  if (b === "new") {
    const { spouse_id, spouse_name, spouse_external, spouse_lineage, start_date, end_date, status, ...person } = body;
    const id = upsert(next, "persons", person);
    let other = spouse_id;
    const male = person.gender !== "female";
    if (!other && spouse_name) other = upsert(next, "persons", { first_name: spouse_name, gender: male ? "female" : "male",
      is_external_ref: spouse_external === true, manual_lineage_name: spouse_lineage || null });
    if (other) upsert(next, "marriages", { husband_id: male ? id : other, wife_id: male ? other : id, start_date: start_date || null, end_date: end_date || null, status: status || "current" });
    await commit(next, "add");
    return { id };
  }
  const [table, pk] = TABLES[b], id = c ? Number(c) : null;
  if (method === "GET") {
    const of = (t, ...cols) => data[t].filter((r) => cols.some((k) => r[k] === id));
    return { person: of("persons", "person_id")[0], marriages: of("marriages", "husband_id", "wife_id"),
      kafala: of("sponsorships_kafala", "child_id", "guardian_id") };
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

// ---------- النماذج ----------
const GENDER = [["male", "ذكر"], ["female", "أنثى"]], NOYES = [["false", "لا"], ["true", "نعم"]];
const PREC = [["exact", "دقيق"], ["year", "السنة فقط"], ["approx", "تقريبي"]];
const STATUS = [["current", "قائم"], ["divorced", "طلاق"], ["widowed", "ترمل (بالوفاة)"]];
const PERSON = [["first_name", "الاسم الأول"], ["nickname", "اللقب"], ["gender", "الجنس", GENDER], ["father_id", "الأب", "male"], ["mother_id", "الأم", "female"],
  ["is_external_ref", "من خارج العائلة", NOYES], ["manual_lineage_name", "النسب"], ["birth_date", "تاريخ الميلاد", "date"], ["birth_precision", "دقة تاريخ الميلاد", PREC],
  ["is_alive", "على قيد الحياة", [["true", "نعم"], ["false", "لا"]]], ["death_date", "تاريخ الوفاة", "date"], ["death_precision", "دقة تاريخ الوفاة", PREC],
  ["public_visibility", "ظهور للزوار", [["minimal", "محدود"], ["full", "كامل"]]], ["notes", "ملاحظات"]];
const SPOUSE = [["spouse_id", "زوج/ة مسجل (اختياري)", "any"], ["spouse_name", "أو اسم زوج/ة جديد"], ["spouse_external", "الزوج/ة من خارج العائلة", NOYES],
  ["spouse_lineage", "نسب الزوج/ة"], ["status", "حالة الزواج", STATUS], ["start_date", "تاريخ الزواج", "date"], ["end_date", "تاريخ الانتهاء", "date"]];
const RELATED = {
  marriages: ["الزيجات", "marriage_id", [["husband_id", "الزوج", "male"], ["wife_id", "الزوجة", "female"], ["status", "الحالة", STATUS],
    ["start_date", "تاريخ الزواج", "date"], ["end_date", "تاريخ الانتهاء", "date"]]],
  kafala: ["المتبنين", "kafala_id", [["child_id", "المتبنَّى", "any"], ["guardian_id", "المتبني", "any"], ["notes", "ملاحظات"]]],
};

function form(title, fields, values, submit) {
  const f = el("form", null, "panel"), grid = el("div", null, "fields"), inputs = {}, wraps = {};
  for (const [name, label, type] of fields) {
    let input;
    if (Array.isArray(type) || ["male", "female", "any"].includes(type)) {
      input = el("select");
      const options = Array.isArray(type) ? type : [["", "—"], ...people.filter((p) => type === "any" || p.gender === type).map((p) => [p.id, `${p.name} #${p.id}`])];
      options.forEach(([v, t]) => input.add(new Option(t, v)));
    } else {
      input = el("input");
      input.type = type || "text";
    }
    input.name = name;
    const value = values[name];
    if (value != null) input.value = name.startsWith("is_") ? String(Boolean(value)) : value;
    input.dataset.start = values.saved ? input.value : "";
    inputs[name] = input;
    wraps[name] = el("label", label);
    wraps[name].append(input);
    grid.append(wraps[name]);
  }
  const show_ = (name, on) => { if (wraps[name]) wraps[name].hidden = !on; };
  // كل حقل يُخفى فقط إذا كان الحقل المتحكم فيه موجوداً في النموذج
  const toggle = () => {
    const when = (control, test, ...names) => { if (inputs[control]) names.forEach((n) => show_(n, test(inputs[control].value))); };
    when("is_external_ref", (v) => v === "true", "manual_lineage_name");
    when("is_alive", (v) => v === "false", "death_date", "death_precision");
    when("spouse_external", (v) => v === "true", "spouse_lineage");
    when("status", (v) => v !== "current", "end_date");
  };
  grid.onchange = toggle;
  toggle();
  f.append(el("h2", title), grid, el("button", "حفظ"));
  f.onsubmit = (e) => {
    e.preventDefault();
    const body = {};
    for (const [name, input] of Object.entries(inputs)) {
      const { value } = input;
      // الحقل المخفي للنسب يُمسح، وبقية الحقول المخفية تتولاها المزامنة
      if (wraps[name].hidden) { if (name === "manual_lineage_name" && values[name]) body[name] = null; continue; }
      if (value === input.dataset.start) continue;
      body[name] = value === "" ? null : value === "true" || value === "false" ? value === "true" : name.endsWith("_id") ? Number(value) : value;
    }
    submit(body).then(() => say("تم الحفظ")).catch((err) => say(err.message));
  };
  return f;
}
const today = () => new Date().toLocaleDateString("en-CA");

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
  show(form("شخص جديد", [...PERSON, ...SPOUSE], values, async (body) => {
    const { id } = await api("/admin/new", "POST", { ...values, ...body });
    if (after) await after(id);
    await loadPeople();
    await editPerson(id);
  }));
}

async function editPerson(id) {
  await loadPeople();
  const found = await api("/admin/persons/" + id), p = found.person;
  const male = p.gender === "male", bar = el("nav"), area = el("div");
  const done = async () => { await editPerson(id); };
  const event = (title, fields, values, save) => area.replaceChildren(form(title, fields, values, async (b) => { await save({ ...values, ...b }); await done(); }));
  bar.append(
    button("إضافة ابن/ابنة", () => addPerson({ [male ? "father_id" : "mother_id"]: id })),
    button("إضافة أخ/أخت (أب مشترك)", () => {
      if (!p.father_id) return say("أضف الأب أولاً");
      addPerson({ father_id: p.father_id });
    }),
    ...[["father_id", "إضافة أب", "male"], ["mother_id", "إضافة أم", "female"]].filter(([k]) => !p[k])
      .map(([k, t, gender]) => button(t, () => addPerson({ gender }, (n) => api("/admin/persons/" + id, "PATCH", { [k]: n })))),
    button("تسجيل زواج", () => event("زواج", [[male ? "wife_id" : "husband_id", male ? "الزوجة" : "الزوج", male ? "female" : "male"], ["start_date", "تاريخ الزواج", "date"]],
      { [male ? "husband_id" : "wife_id"]: id }, (b) => api("/admin/marriages", "POST", b))),
    button("تسجيل طلاق", () => {
      const list = found.marriages.filter((m) => m.status === "current");
      if (!list.length) return say("لا يوجد زواج قائم");
      area.replaceChildren(...list.map((m) => {
        const other = people.find((x) => x.id === (male ? m.wife_id : m.husband_id));
        return form("طلاق من " + other?.name, [["end_date", "تاريخ الطلاق", "date"]], { end_date: today() }, async (b) => {
          await api("/admin/marriages/" + m.marriage_id, "PATCH", { end_date: today(), ...b, status: "divorced" });
          await done();
        });
      }));
    }),
    button("تسجيل تبني", () => event("تبني", [["child_id", "المتبنَّى", "any"], ["notes", "ملاحظات"]], { guardian_id: id }, (b) => api("/admin/kafala", "POST", b))),
  );
  if (p.is_alive) bar.append(button("تسجيل وفاة", () => event("وفاة", [["death_date", "تاريخ الوفاة", "date"]], { death_date: today() },
    (b) => api("/admin/persons/" + id, "PATCH", { ...b, is_alive: false }))));
  bar.append(button("حذف الشخص", async () => {
    if (!confirm("حذف هذا الشخص؟")) return;
    await api("/admin/persons/" + id, "DELETE");
    await personsView();
  }, true));
  const nodes = [el("h2", people.find((x) => x.id === id)?.name), bar, area,
    form("تعديل البيانات", PERSON, { ...p, saved: true }, async (b) => { await api("/admin/persons/" + id, "PATCH", b); await done(); })];
  for (const [path, [title, key, fields]] of Object.entries(RELATED)) {
    const box = el("details", null, "panel");
    box.append(el("summary", `${title} (${found[path].length})`));
    for (const row of found[path]) box.append(
      form("تعديل", fields, { ...row, saved: true }, async (b) => { await api(`/admin/${path}/${row[key]}`, "PATCH", b); await done(); }),
      button("حذف", async () => { if (!confirm("تأكيد الحذف؟")) return; await api(`/admin/${path}/${row[key]}`, "DELETE"); await done(); }, true));
    nodes.push(box);
  }
  show(...nodes);
}

function importView() {
  const file = el("input"), template = el("a", "تنزيل قالب CSV");
  file.type = "file";
  file.accept = ".csv";
  template.download = "family-template.csv";
  template.href = "data:text/csv;charset=utf-8," + encodeURIComponent("\ufeff" + CSV_HEAD +
    "\n1,أحمد,,ذكر,,,2,1950-03-15,,لا,\n2,فاطمة,,أنثى,,,,,,نعم,العامري\n3,محمد,أبو حميد,ذكر,1,2,,1975-01-01,,لا,\n");
  file.onchange = async () => {
    if (!file.files[0] || !confirm("استيراد الملف؟")) return;
    try { const { n } = await api("/admin/import", "POST", { text: await file.files[0].text() }); say(`تم استيراد ${n} شخصاً`); }
    catch (e) { say(e.message); }
    file.value = "";
  };
  show(el("p", "املأ القالب في Excel واحفظه بصيغة CSV UTF-8. احذف صفوف المثال. التاريخ 1950-03-15، و #12 يشير لشخص موجود."), template, file);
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
  const tabs = [["الأفراد", personsView], ["رفع ملف", importView], ["صندوق الوارد", inboxView], ["النسخ السابقة", snapshotsView], ["المالك", ownerView]];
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
