// صندوق البلاغات على Google Apps Script. أضف ADMIN_KEY في Script Properties.
const DAY = 24 * 3600 * 1000;
function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try { return reply(handle(JSON.parse(e.postData.contents))); }
  catch (err) { return reply({ error: String(err.message || err) }); }
  finally { lock.releaseLock(); }
}
function reply(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function handle(b) {
  const props = PropertiesService.getScriptProperties();
  const all = () => Object.entries(props.getProperties()).filter(([k]) => k.startsWith("r_")).map(([, v]) => JSON.parse(v));
  const save = (r) => props.setProperty("r_" + r.id, JSON.stringify(r));
  if (b.action === "submit") {
    const cache = CacheService.getScriptCache(), n = Number(cache.get("hour") || 0);
    if (n >= 30 || all().length >= 150) throw new Error("الصندوق ممتلئ، حاول لاحقاً");
    cache.put("hour", String(n + 1), 3600);
    const cut = (v, max) => String(v || "").slice(0, max);
    save({ id: Utilities.getUuid(), status: "new", created: Date.now(), title: cut(b.title, 200), message: cut(b.message, 1500),
      source_note: cut(b.source_note, 300), submitter_label: cut(b.submitter_label, 80), target_id: Number(b.target_id) || null });
    return { ok: true };
  }
  const key = props.getProperty("ADMIN_KEY");
  if (!key || key.length < 16 || b.key !== key) throw new Error("مفتاح الصندوق غير صحيح");
  // الحذف التلقائي بعد 24 ساعة من الإنجاز
  all().filter((r) => r.done_at && Date.now() - r.done_at > DAY).forEach((r) => props.deleteProperty("r_" + r.id));
  const found = all().find((r) => r.id === b.id);
  if (b.action === "update" && found && ["new", "doing", "done", "important"].includes(b.status)) {
    found.status = b.status;
    found.done_at = b.status === "done" ? Date.now() : null;
    save(found);
  }
  if (b.action === "delete" && found && found.status === "done") props.deleteProperty("r_" + found.id);
  return { list: all() };
}
