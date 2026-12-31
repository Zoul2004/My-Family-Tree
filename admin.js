import { Tree, norm, marriageText, showDate } from "./lineage.js";
import { sync, importCsv, CSV_HEAD, seal, unseal, toB64, fromB64, emptyData, upsert, validate, merge, publicCopy, rows, TABLES, remoteInbox, autoVisibility } from "./store.js";
import { card, drawTree, decorate, skeleton, toast, enter, ask, working } from "./ui.js";
const $ = (s) => document.querySelector(s);
const role = "owner";
let people = [];

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
const say = (text) => toast(text);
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
  document.body.classList.add("busy");
  try { await write(next, message, key); } finally { document.body.classList.remove("busy"); }
}
async function write(next, message, key) {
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
    const old = (r) => r.done_at && Date.now() - r.done_at > 86400000;
    if (method === "GET") return next.inbox.filter((r) => !old(r) && !["approved", "rejected", "archived"].includes(r.status));
    if (c) {
      const r = next.inbox.find((x) => x.submission_id === Number(c));
      if (method === "DELETE") next.inbox = next.inbox.filter((x) => x !== r);
      else Object.assign(r, { status: body.status, done_at: body.status === "done" ? Date.now() : null });
    } else {
      const r = JSON.parse(fromB64(body.code.trim().replace(/^FT1:/, "")));
      next.inbox.push({ submission_id: ++next.seq, status: "new", title: String(r.title), target_id: r.target_id,
        payload_json: JSON.stringify({ message: String(r.message) }), submitter_label: r.submitter_label, source_note: r.source_note });
    }
    next.inbox = next.inbox.filter((r) => !old(r));
    return commit(next, "inbox");
  }
  if (b === "inbox-settings") {
    if (!body.url?.startsWith("https://script.google.com/") || (body.key || "").length < 16) throw new Error("أدخل رابط السكربت ومفتاحاً من 16 خانة على الأقل");
    await remoteInbox(body.url, { action: "list", key: body.key });
    next.inbox_url = body.url;
    next.inbox_key = body.key;
    return commit(next, "inbox settings");
  }
  if (b === "snapshots") {
    if (!c) return (await github("/commits?path=data/family.json&per_page=100&since=" + new Date(Date.now() - 86400000).toISOString())) || [];
    const old = await download(c), restored = await unseal(old.file.admin, password);
    return commit({ ...restored, inbox_url: data.inbox_url, inbox_key: data.inbox_key, passcode: data.passcode, inbox: data.inbox, seq: Math.max(data.seq, restored.seq) }, "restore");
  }
  if (b === "merge") { merge(next, body.keep_id, body.remove_id); return commit(next, "merge"); }
  if (b === "passcode") {
    if (body.current_password !== password || body.current_passcode !== data.passcode) throw new Error("كلمة المرور أو الرمز الحالي غير صحيح");
    if (!body.passcode && !body.password) throw new Error("أدخل رمزاً أو كلمة مرور جديدة");
    if (body.passcode) next.passcode = body.passcode;
    await commit(next, "passwords", body.password || password);
    localStorage.setItem(SAVED, JSON.stringify(await seal(gh, password)));
    return localStorage.setItem(PASS, password);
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
  if (b === "children") {
    const parent = data.persons.find((p) => p.person_id === body.parent_id);
    if (!parent) throw new Error("اختر الأب أو الأم");
    const male = parent.gender === "male";
    for (const child of body.children) upsert(next, "persons", { ...child,
      father_id: male ? parent.person_id : body.other_id || null, mother_id: male ? body.other_id || null : parent.person_id });
    await commit(next, "children");
    return { n: body.children.length };
  }
  if (b === "link") {
    for (const n of body.ids) upsert(next, "persons", { [body.key]: body.parent_id }, n);
    await commit(next, "link children");
    return {};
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
  b.onclick = () => working(b, (async () => action())()).catch((e) => say(e.message));
  return decorate(b);
}

// ---------- النماذج ----------
const GENDER = [["male", "ذكر"], ["female", "أنثى"]], NOYES = [["false", "لا"], ["true", "نعم"]];
const PREC = [["exact", "دقيق"], ["year", "السنة فقط"], ["approx", "تقريبي"]];
const STATUS = [["current", "قائم"], ["divorced", "طلاق"], ["widowed", "ترمل (بالوفاة)"]];
const PERSON = [["first_name", "الاسم الأول"], ["nickname", "اللقب"], ["gender", "الجنس", GENDER], ["father_id", "الأب", "male"], ["mother_id", "الأم", "female"],
  ["is_external_ref", "من خارج العائلة", NOYES], ["manual_lineage_name", "النسب"], ["birth_date", "تاريخ الميلاد", "date"], ["birth_precision", "دقة تاريخ الميلاد", PREC],
  ["is_alive", "على قيد الحياة", [["true", "نعم"], ["false", "لا"]]], ["death_date", "تاريخ الوفاة", "date"], ["death_precision", "دقة تاريخ الوفاة", PREC],
  ["public_visibility", "ظهور للزوار", [["full", "كامل"], ["minimal", "محدود"]]], ["notes", "ملاحظات"]];
const SPOUSE = [["spouse_id", "زوج/ة مسجل (اختياري)", "any"], ["spouse_name", "أو اسم زوج/ة جديد"], ["spouse_external", "الزوج/ة من خارج العائلة", NOYES],
  ["spouse_lineage", "نسب الزوج/ة"], ["status", "حالة الزواج", STATUS], ["start_date", "تاريخ الزواج", "date"], ["end_date", "تاريخ الانتهاء", "date"]];
const RELATED = {
  marriages: ["الزيجات", "marriage_id", [["husband_id", "الزوج", "male"], ["wife_id", "الزوجة", "female"], ["status", "الحالة", STATUS],
    ["start_date", "تاريخ الزواج", "date"], ["end_date", "تاريخ الانتهاء", "date"]]],
  kafala: ["المتبنين", "kafala_id", [["child_id", "المتبنَّى", "any"], ["guardian_id", "المتبني", "any"], ["notes", "ملاحظات"]]],
};

function searchBox(select, options) {
  const box = el("input");
  box.type = "search";
  box.placeholder = "ابحث بالاسم";
  box.onkeydown = (e) => { if (e.key === "Enter") e.preventDefault(); };
  box.oninput = () => {
    const chosen = select.value, q = norm(box.value);
    const found = options.filter(([v, t]) => v === "" || String(v) === chosen || norm(t).includes(q));
    select.replaceChildren(...found.map(([v, t]) => new Option(t, v)));
    select.value = chosen;
    select.size = q ? Math.min(6, Math.max(2, found.length)) : 0;
  };
  select.addEventListener("change", () => { select.size = 0; });
  return box;
}

// ربط شخص مسجل، أو إنشاء شخص جديد
function linkOrNew(area, title, type, link, create) {
  area.replaceChildren(form(title, [["chosen", "اختر شخصاً مسجلاً", type]], {}, async (b) => {
    if (!b.chosen) throw new Error("اختر شخصاً أو اضغط «شخص جديد»");
    await link(Number(b.chosen));
  }), button("شخص جديد", create, true));
}

function form(title, fields, values, submit) {
  const f = el("form", null, "panel"), grid = el("div", null, "fields"), inputs = {}, wraps = {};
  for (const [name, label, type] of fields) {
    let input, finder = null;
    if (Array.isArray(type) || ["male", "female", "any"].includes(type)) {
      input = el("select");
      const options = Array.isArray(type) ? type : [["", "—"], ...people.filter((p) => type === "any" || p.gender === type).map((p) => [p.id, `${p.name} #${p.id}`])];
      options.forEach(([v, t]) => input.add(new Option(t, v)));
      if (!Array.isArray(type) || ["marriage_id", "person_id"].includes(name)) finder = searchBox(input, options);
    } else {
      input = el(type === "textarea" ? "textarea" : "input");
      if (type !== "textarea") input.type = type || "text";
      else input.rows = 4;
    }
    input.name = name;
    let value = values[name], hint = null;
    const old = values[{ birth_date: "birth_display", death_date: "death_display", start_date: "marriage_display", end_date: "end_display" }[name]];
    if (value == null && old) {
      const m = String(old).match(/^(\d{4})-(\d\d)-(\d\d)$/), dmy = String(old).match(/^(\d\d?)\/(\d\d?)\/(\d{4})$/);
      if (m) value = old;
      else if (dmy) value = `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
      else hint = `المسجل سابقاً: ${old}`;
    }
    if (name === "manual_lineage_name" && !value) value = values.external_label;
    if (value != null) input.value = name.startsWith("is_") ? String(Boolean(value)) : value;
    input.dataset.start = values.saved ? input.value : "";
    inputs[name] = input;
    wraps[name] = el("label", label);
    if (finder) wraps[name].append(finder);
    wraps[name].append(input);
    if (hint) wraps[name].append(el("small", hint));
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
  const auto = () => { if (inputs.public_visibility && inputs.gender) inputs.public_visibility.value =
    autoVisibility(inputs.gender.value, inputs.is_alive?.value !== "false"); };
  grid.onchange = (e) => { if (["gender", "is_alive"].includes(e.target.name)) auto(); toggle(); };
  if (!values.saved) auto();
  toggle();
  f.append(el("h2", title), grid, decorate(el("button", "حفظ")));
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
    working(e.submitter, submit(body)).then(() => say("تم الحفظ")).catch((err) => say(err.message));
  };
  return f;
}
const today = () => new Date().toLocaleDateString("en-CA");

// ---------- الأقسام ----------
const show = (...nodes) => $("#view").replaceChildren(...nodes);
const loadPeople = async () => { people = await api("/persons"); };

async function personsView() {
  await loadPeople();
  const filter = el("input"), list = el("div", null, "people");
  filter.placeholder = "ابحث بالاسم";
  const draw = () => list.replaceChildren(...people.filter((p) => norm(p.name).includes(norm(filter.value)))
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
  focus = [id];
  const same = shown === id && $("#view [data-person]"), y = scrollY;
  const opened = same ? [...document.querySelectorAll("#view details")].map((d) => d.open) : [];
  await loadPeople();
  const found = await api("/admin/persons/" + id), p = found.person;
  const male = p.gender === "male", bar = el("nav"), area = el("div");
  const patch = async (target, body) => { await api("/admin/persons/" + target, "PATCH", body); await editPerson(id); };
  const done = async () => { await editPerson(id); };
  const event = (title, fields, values, save) => area.replaceChildren(form(title, fields, values, async (b) => { await save({ ...values, ...b }); await done(); }));
  const key = male ? "father_id" : "mother_id";
  const others = el("nav");
  const addChildren = () => {
    let many = false, existing = false;
    const box = el("div", null, "panel"), body = el("div");
    const choice = (labels, get, set) => {
      const seg = el("div", null, "segment");
      labels.forEach((t, i) => {
        const b = el("button", t, "quiet");
        b.type = "button";
        b.setAttribute("aria-pressed", String(get() === Boolean(i)));
        b.onclick = () => { set(Boolean(i)); [...seg.children].forEach((c, n) => c.setAttribute("aria-pressed", String(n === i))); draw(); };
        seg.append(b);
      });
      return seg;
    };
    const draw = () => {
      if (!existing) return body.replaceChildren(many ? childrenForm(id) : form("ابن/ابنة جديد", [...PERSON, ...SPOUSE], { [key]: id }, async (b) => {
        await api("/admin/new", "POST", { [key]: id, ...b }); await done();
      }));
      const free = people.filter((x) => x.id !== id && data.persons.find((r) => r.person_id === x.id)?.[key] !== id);
      if (!many) return body.replaceChildren(form("ابن/ابنة مسجل", [["chosen", "اختر الشخص", [["", "—"], ...free.map((x) => [x.id, x.name])]]], {}, async (b) => {
        if (!b.chosen) throw new Error("اختر شخصاً");
        await patch(Number(b.chosen), { [key]: id });
      }));
      const find = el("input"), list = el("div", null, "checks");
      find.type = "search"; find.placeholder = "ابحث بالاسم";
      const items = free.map((x) => {
        const l = el("label"), c = el("input");
        c.type = "checkbox"; c.value = x.id;
        l.append(c, x.name);
        return l;
      });
      list.append(...items);
      find.oninput = () => items.forEach((l) => { l.hidden = !norm(l.textContent).includes(norm(find.value)); });
      body.replaceChildren(find, list, button("ربط المحددين", async () => {
        const ids = [...list.querySelectorAll(":checked")].map((c) => Number(c.value));
        if (!ids.length) throw new Error("اختر شخصاً واحداً على الأقل");
        const replaced = ids.some((n) => data.persons.find((r) => r.person_id === n)?.[key]);
        if (replaced && !(await ask("بعض المحددين لهم والد مسجل وسيُستبدل. متابعة؟"))) return;
        await api("/admin/link", "POST", { parent_id: id, key, ids });
        await done();
      }));
    };
    box.append(choice(["واحد", "متعددين"], () => many, (v) => { many = v; }), choice(["جديد", "موجود"], () => existing, (v) => { existing = v; }), body);
    area.replaceChildren(box);
    draw();
  };
  const addParents = () => {
    const missing = [["father_id", "أب", "male"], ["mother_id", "أم", "female"]].filter(([k]) => !p[k]);
    if (!missing.length) return toast("الأب والأم مسجلان. غيّرهما من «تعديل البيانات»", "warn");
    area.replaceChildren(...missing.map(([k, t, gender]) => {
      const box = el("div");
      linkOrNew(box, t, gender, (n) => patch(id, { [k]: n }), () => addPerson({ gender }, (n) => api("/admin/persons/" + id, "PATCH", { [k]: n })));
      return box;
    }));
  };
  bar.append(button("إضافة أبناء", addChildren), button("إضافة آباء", addParents));
  others.append(
    button("إضافة أخ/أخت (أب مشترك)", () => {
      if (!p.father_id) return say("أضف الأب أولاً");
      linkOrNew(area, "أخ/أخت", "any", (n) => patch(n, { father_id: p.father_id }), () => addPerson({ father_id: p.father_id }));
    }, true),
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
  if (p.is_alive) others.append(button("تسجيل وفاة", () => event("وفاة", [["death_date", "تاريخ الوفاة", "date"]], { death_date: today() },
    (b) => api("/admin/persons/" + id, "PATCH", { ...b, is_alive: false }))));
  bar.append(button("حذف الشخص", async () => {
    if (!await ask("حذف هذا الشخص؟")) return;
    await api("/admin/persons/" + id, "DELETE");
    await personsView();
  }, true));
  const extra = el("details", null, "panel");
  extra.append(el("summary", "أحداث الشخص"), others);
  const nodes = [button("رجوع للشجرة", treeView, true), el("h2", people.find((x) => x.id === id)?.name), bar, area, extra,
    form("تعديل البيانات", PERSON, { ...p, saved: true }, async (b) => { await api("/admin/persons/" + id, "PATCH", b); await done(); })];
  for (const [path, [title, key, fields]] of Object.entries(RELATED)) {
    const box = el("details", null, "panel");
    box.append(el("summary", `${title} (${found[path].length})`));
    for (const row of found[path]) box.append(
      form("تعديل", fields, { ...row, saved: true }, async (b) => { await api(`/admin/${path}/${row[key]}`, "PATCH", b); await done(); }),
      button("حذف", async () => { if (!await ask("تأكيد الحذف؟")) return; await api(`/admin/${path}/${row[key]}`, "DELETE"); await done(); }, true));
    nodes.push(box);
  }
  show(...nodes);
  shown = id;
  bar.dataset.person = id;
  if (same) { document.querySelectorAll("#view details").forEach((d, i) => { d.open = opened[i]; }); scrollTo(0, y); }
}

function importView() {
  const file = el("input"), template = el("a", "تنزيل قالب CSV");
  file.type = "file";
  file.accept = ".csv";
  template.download = "family-template.csv";
  template.href = "data:text/csv;charset=utf-8," + encodeURIComponent("\ufeff" + CSV_HEAD +
    "\n1,أحمد,,ذكر,,,2,1950-03-15,,لا,\n2,فاطمة,,أنثى,,,,,,نعم,العامري\n3,محمد,أبو حميد,ذكر,1,2,,1975-01-01,,لا,\n");
  file.onchange = async () => {
    if (!file.files[0] || !await ask("استيراد الملف؟")) return;
    try { const { n } = await api("/admin/import", "POST", { text: await file.files[0].text() }); say(`تم استيراد ${n} شخصاً`); }
    catch (e) { say(e.message); }
    file.value = "";
  };
  show(el("p", "املأ القالب في Excel واحفظه بصيغة CSV UTF-8. احذف صفوف المثال. التاريخ 1950-03-15، و #12 يشير لشخص موجود."), template, file);
}

const CHILD = PERSON.filter(([n]) => !["father_id", "mother_id"].includes(n));
function childrenForm(parentId) {
  const picker = form("إضافة أبناء", [...(parentId ? [] : [["parent_id", "الأب أو الأم", "any"]]), ["other_id", "الطرف الآخر (اختياري)", "any"]], {}, async () => {});
  picker.lastChild.remove();
  picker.onsubmit = (e) => e.preventDefault();
  const list = [], area = el("div", null, "sheet");
  const entry = form("بيانات الابن/الابنة", CHILD, {}, async () => {});
  entry.lastChild.textContent = "إضافة إلى الجدول";
  decorate(entry.lastChild);

  const draw = () => {
    if (!list.length) return area.replaceChildren();
    const table = el("table"), head = table.insertRow();
    CHILD.forEach(([, label]) => head.append(el("th", label)));
    head.append(el("th", ""));
    list.forEach((child, i) => {
      const tr = table.insertRow();
      for (const [name, label, type] of CHILD) {
        let input;
        if (Array.isArray(type)) { input = el("select"); type.forEach(([v, t]) => input.add(new Option(t, v))); }
        else { input = el("input"); input.type = type || "text"; }
        input.value = child[name] ?? "";
        input.setAttribute("aria-label", `${label} ${i + 1}`);
        input.disabled = (name.startsWith("death_") && child.is_alive !== "false") || (name === "manual_lineage_name" && child.is_external_ref !== "true");
        input.onchange = () => {
          child[name] = input.value;
          if (name === "gender" || name === "is_alive") child.public_visibility = autoVisibility(child.gender, child.is_alive !== "false");
          if (["gender", "is_alive", "is_external_ref"].includes(name)) draw();
        };
        tr.insertCell().append(input);
      }
      tr.insertCell().append(button("حذف", async () => { if (!(await ask("حذف هذا الصف؟"))) return; list.splice(i, 1); draw(); }, true));
    });
    area.replaceChildren(el("h3", `الأبناء في الجدول: ${list.length}`), table, button("حفظ الكل", saveAll));
  };
  const saveAll = async () => {
    const value = (name) => picker.querySelector(`[name=${name}]`)?.value;
    const children = list.map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) =>
      [k, v === "" ? null : v === "true" ? true : v === "false" ? false : v])));
    for (const c of children) {
      if (!c.first_name) throw new Error("أدخل اسم كل ابن");
      if (c.is_alive) c.death_date = null;
      if (!c.is_external_ref) c.manual_lineage_name = null;
    }
    const parent = parentId || Number(value("parent_id"));
    if (!parent) throw new Error("اختر الأب أو الأم");
    await api("/admin/children", "POST", { parent_id: parent, other_id: Number(value("other_id")) || null, children });
    say("تم الحفظ");
    await loadPeople();
    await (parentId ? editPerson(parentId) : eventsView());
  };
  entry.onsubmit = (e) => {
    e.preventDefault();
    const row = Object.fromEntries(CHILD.map(([n]) => [n, entry.querySelector(`[name=${n}]`).value.trim()]));
    if (!row.first_name) return say("أدخل الاسم");
    list.push(row);
    entry.reset();
    entry.querySelector("[name=gender]").dispatchEvent(new Event("change", { bubbles: true }));
    draw();
  };
  const wrap = el("div");
  wrap.append(picker, entry, area);
  return wrap;
}

async function eventsView() {
  await loadPeople();
  const name = (id) => people.find((p) => p.id === id)?.name;
  const current = data.marriages.filter((m) => m.status === "current");
  const living = data.persons.filter((p) => p.is_alive);
  const after = async (promise) => { await promise; await eventsView(); };
  const fold = (node, title) => {
    const d = el("details", null, "panel"), h = node.querySelector("h2");
    d.append(el("summary", title || h.textContent), node);
    h.remove();
    node.classList.remove("panel");
    return d;
  };
  show(...[
    form("زواج", [["husband_id", "الزوج", "male"], ["wife_id", "الزوجة", "female"], ["start_date", "تاريخ الزواج", "date"]], {},
      (b) => after(api("/admin/marriages", "POST", b))),
    form("طلاق", [["marriage_id", "الزوجان", [["", "—"], ...current.map((m) => [m.marriage_id, `${name(m.husband_id)} + ${name(m.wife_id)}`])]],
      ["end_date", "تاريخ الطلاق", "date"]], {}, (b) => {
      if (!b.marriage_id || !b.end_date) return Promise.reject(new Error("اختر الزوجين والتاريخ"));
      return after(api("/admin/marriages/" + Number(b.marriage_id), "PATCH", { end_date: b.end_date, status: "divorced" }));
    }),
    form("وفاة", [["person_id", "المتوفى", [["", "—"], ...people.filter((x) => living.some((p) => p.person_id === x.id)).map((x) => [x.id, x.name])]],
      ["death_date", "تاريخ الوفاة", "date"]], {}, (b) => {
      if (!b.person_id) return Promise.reject(new Error("اختر الشخص"));
      return after(api("/admin/persons/" + Number(b.person_id), "PATCH", { is_alive: false, death_date: b.death_date || null }));
    }),
  ].map((f) => fold(f)), fold(childrenForm(), "إضافة أبناء"));
}

let editing = false, focus = [], shown = null;
function treeView() {
  const box = el("section", null, "tree"), tree = new Tree(rows(data), false);
  const mode = el("div", null, "segment");
  for (const [value, text] of [[false, "وضع المراجعة"], [true, "وضع التعديل"]]) {
    const b = button(text, () => { editing = value; treeView(); }, true);
    b.setAttribute("aria-pressed", String(editing === value));
    mode.append(b);
  }
  show(mode, box);
  drawTree(box, tree, (id) => (editing ? editPerson(id) : reviewPerson(id)).catch((e) => say(e.message)), focus);
}

async function reviewPerson(id) {
  focus = [id];
  await loadPeople();
  const v = new Tree(rows(data), false).view(id), list = el("dl", null, "panel");
  for (const [t, x] of [["الأب", v.father?.name], ["الأم", v.mother?.name], ["الميلاد", v.birth], ["الوفاة", v.death], ["ملاحظات", v.notes]])
    if (x) list.append(el("dt", t), el("dd", x));
  const nodes = [button("رجوع للشجرة", treeView, true), button("تعديل هذا الشخص", () => editPerson(id)), el("h2", v.title), ...v.lineages.map((l, i) => el(i ? "small" : "p", `(${l}) `, i ? "" : "lineage")), list];
  list.append(el("dt", "الاسم الكامل"), el("dd", v.full));
  for (const f of v.families) {
    for (const m of f.marriages) list.append(el("dt", f.spouse?.name || "زواج"), el("dd", marriageText(m)));
    if (f.children.length) nodes.push(button(`الأبناء في الشجرة: ${f.spouse?.first || f.spouse?.label || ""}`, () => { focus = f.children.map((c) => c.id); treeView(); focus = [id]; }, true));
  }
  const groups = { "الوالدان": [v.father, v.mother].filter(Boolean), "الأزواج": v.families.map((f) => f.spouse).filter(Boolean),
    ...Object.fromEntries(v.families.map((f) => [f.spouse ? `الأبناء من ${f.spouse.label}` : "الأبناء", f.children])), ...v.groups };
  for (const [t, people_] of Object.entries(groups)) if (people_.length) {
    const row = el("div", null, "row");
    row.append(...people_.map((p) => card(p, (n) => reviewPerson(n))));
    nodes.push(el("h3", t), row);
  }
  show(...nodes);
}

const STATES = { important: "مهم", new: "جديد", doing: "قيد العمل", done: "أُنجز" };
const remote = async (action, extra) => data.inbox_url
  ? (await remoteInbox(data.inbox_url, { action, key: data.inbox_key, ...extra })).list : [];

async function inboxView() {
  const local = (await api("/admin/inbox")).map((r) => ({ ...r, local: true, id: r.submission_id,
    status: STATES[r.status] ? r.status : "new", message: JSON.parse(r.payload_json).message }));
  let online = [];
  try { online = await remote("list"); } catch (e) { say(e.message); }
  const order = Object.keys(STATES);
  const list = [...online, ...local].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || (b.created || 0) - (a.created || 0));
  const paste = el("details", null, "panel");
  paste.append(el("summary", "استيراد بلاغ برمز"), form("استيراد", [["code", "الصق رمز البلاغ"]], {}, async (b) => { await api("/admin/inbox", "POST", b); await inboxView(); }));
  show(button("تحديث الصندوق", inboxView, true), ...list.map((r) => {
    const box = el("div", null, "panel report " + r.status), bar = el("div", null, "row");
    box.append(el("span", STATES[r.status], "badge"), el("h3", r.title), el("p", r.message));
    const info = [["المرسل", r.submitter_label], ["المصدر", r.source_note]].filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join("، ");
    if (info) box.append(el("small", info));
    if (r.target_id) bar.append(button("فتح السجل", async () => { await loadPeople(); await editPerson(r.target_id); }, true));
    const change = async (status) => {
      if (r.local) await api("/admin/inbox/" + r.id, "POST", { status });
      else await remote("update", { id: r.id, status });
      await inboxView();
    };
    for (const [status, text] of Object.entries(STATES)) if (status !== r.status) bar.append(button(text, () => change(status), true));
    if (r.status === "done") bar.append(button("حذف", async () => {
      if (!(await ask("حذف هذا البلاغ؟"))) return;
      if (r.local) await api("/admin/inbox/" + r.id, "DELETE");
      else await remote("delete", { id: r.id });
      await inboxView();
    }, true));
    box.append(bar);
    return box;
  }), ...(list.length ? [] : [el("p", "لا توجد بلاغات.")]), paste);
}

async function snapshotsView() {
  const list = await api("/admin/snapshots");
  show(el("p", "تظهر نسخ آخر 24 ساعة."), ...list.map((r) => {
    const box = el("div", `${r.commit.author.date}: ${r.commit.message}`, "panel");
    box.append(button("استعادة", async () => {
      if (!await ask("استبدال البيانات الحالية بهذه النسخة؟")) return;
      await api("/admin/snapshots/" + r.sha, "POST");
      say("تمت الاستعادة");
    }, true));
    return box;
  }));
}

async function ownerView() {
  await loadPeople();
  show(
    form("صندوق البلاغات المباشر", [["url", "رابط Web app"], ["key", "مفتاح الصندوق ADMIN_KEY", "password"]], { url: data.inbox_url }, async (b) => {
      await api("/admin/inbox-settings", "POST", { url: data.inbox_url, key: data.inbox_key, ...b });
    }),
    button("جعل ظهور كل الإناث الأحياء «محدود»", async () => {
      if (!await ask("تطبيق على كل الإناث الأحياء المسجلات؟")) return;
      const next = structuredClone(data);
      next.persons.forEach((p) => { if (p.gender === "female" && p.is_alive) p.public_visibility = "minimal"; });
      await commit(next, "visibility");
      say("تم التطبيق");
    }, true),
    form("دمج سجلين مكررين", [["keep_id", "السجل الباقي", "any"], ["remove_id", "السجل المحذوف", "any"]], {}, async (b) => {
      if (!await ask("تأكيد الدمج؟")) throw new Error("أُلغي الدمج");
      await api("/admin/merge", "POST", b);
      await ownerView();
    }),
    form("تغيير الرمز أو كلمة المرور (8+)", [["current_password", "كلمة مرور الإدارة الحالية", "password"], ["current_passcode", "رمز العائلة الحالي", "password"], ["passcode", "رمز العائلة الجديد", "password"], ["password", "كلمة مرور الإدارة الجديدة", "password"]], {},
      async (b) => {
        if ([b.passcode, b.password].some((v) => v && v.length < 8)) throw new Error("8 خانات على الأقل");
        await api("/admin/passcode", "POST", b);
      }),
  );
}

$("#logout").onclick = async () => {
  if (!(await ask("تسجيل الخروج؟"))) return;
  localStorage.removeItem(PASS);
  location.reload();
};
decorate($("#logout"));
function showLogin() {
  $("#app").hidden = true;
  $("#login").hidden = false;
}
async function start() {
  $("#login").hidden = true;
  $("#app").hidden = false;
  const tabs = [["الأفراد", personsView], ["الشجرة", treeView], ["أحداث", eventsView], ["رفع ملف", importView], ["صندوق الوارد", inboxView], ["النسخ السابقة", snapshotsView], ["الاعدادات", ownerView]];
  $("#nav").replaceChildren(...tabs.map(([t, view]) => button(t, async () => { $("#msg").hidden = true; await view(); enter($("#view")); })));
  await personsView();
  remote("list").then((list) => {
    const n = list.filter((r) => r.status === "important").length;
    if (n) toast(`بلاغات مهمة تنتظر النظر: ${n}`, "warn");
  }).catch(() => {});
}
const SAVED = "family_admin_" + location.pathname, PASS = SAVED + "_pass";
const stored = () => JSON.parse(localStorage.getItem(SAVED) || "null");
function loginFields() {
  const has = !!stored();
  for (const name of ["repo", "token", "passcode"]) {
    const input = $(`#login-form [name=${name}]`);
    input.parentElement.hidden = has;
    input.required = !has && name !== "passcode";
  }
  $("#forget").hidden = !has;
}
async function signIn(f) {
  $("#login").hidden = true;
  $("#app").hidden = false;
  skeleton($("#view"));
  const saved = stored();
  gh = saved ? await unseal(saved, f.password) : { repo: f.repo.trim(), token: f.token.trim() };
  if (!(await github(""))) throw new Error("المستودع غير موجود أو الرمز لا يصل إليه");
  const current = await download();
  if (current) {
    sha = current.sha;
    data = await unseal(current.file.admin, f.password);
    password = f.password;
  } else {
    if (!f.passcode || f.passcode.length < 8) throw new Error("أدخل رمز العائلة للإعداد الأول");
    await commit(emptyData(f.passcode), "setup", f.password);
  }
  localStorage.setItem(SAVED, JSON.stringify(await seal(gh, password)));
  localStorage.setItem(PASS, password);
  $("#msg").hidden = true;
  await start();
}
const fail = (err) => {
  showLogin();
  loginFields();
  say(err.message.includes("401") ? "رمز GitHub منتهٍ أو مرفوض. اضغط «تغيير رمز GitHub»." : err.message);
};
$("#login-form").onsubmit = (e) => {
  e.preventDefault();
  signIn(Object.fromEntries(new FormData(e.target))).then(() => e.target.reset()).catch(fail);
};
$("#forget").onclick = () => { localStorage.removeItem(SAVED); localStorage.removeItem(PASS); $("#msg").hidden = true; loginFields(); };
if (location.hostname.endsWith(".github.io"))
  $("[name=repo]").value = location.hostname.split(".")[0] + "/" + location.pathname.split("/")[1];
const remembered = localStorage.getItem(PASS);
if (remembered && stored()) signIn({ password: remembered }).catch(fail);
else { showLogin(); loginFields(); }
