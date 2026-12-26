import test from "node:test";
import assert from "node:assert/strict";
import { Tree } from "./lineage.js";
import { emptyData, upsert, validate, merge, publicCopy, seal, unseal, rows } from "./store.js";

test("البيانات والخصوصية والتشفير", async () => {
  const d = emptyData("long-family-code");
  const dad = upsert(d, "persons", { first_name: "أحمد", gender: "male" });
  const son = upsert(d, "persons", { first_name: "محمد", gender: "male", father_id: dad, birth_display: "2000" });
  validate(d);
  assert.throws(() => validate({ ...d, persons: d.persons.map((p) => ({ ...p, father_id: p.person_id === dad ? son : dad })) }));
  const pub = await unseal(await seal(publicCopy(d), d.passcode), d.passcode);
  assert.ok(!JSON.stringify(pub).includes("2000") && !("passcode" in pub));
  assert.equal(new Tree(rows(pub), true).view(son).person.names.full, "محمد حسينابي");
  const dup = upsert(d, "persons", { first_name: "أحمد", gender: "male" });
  merge(d, dup, dad);
  validate(d);
  assert.equal(d.persons.find((p) => p.person_id === son).father_id, dup);
  await assert.rejects(seal(d, "a").then((b) => unseal(b, "b")));
});

test("التواريخ وحالة الزواج والنسب الخارجي", () => {
  const d = emptyData("long-family-code");
  const husband = upsert(d, "persons", { first_name: "علي", gender: "male" });
  const wife = upsert(d, "persons", { first_name: "سارة", gender: "female" });
  const marriage = upsert(d, "marriages", {
    husband_id: husband, wife_id: wife, status: "divorced",
    marriage_display: "2020-05-10", end_display: "2024-02-03",
  });
  assert.equal(d.marriages.find((m) => m.marriage_id === marriage).marriage_sort_year, 2020);
  assert.equal(d.marriages.find((m) => m.marriage_id === marriage).end_sort_year, 2024);
  upsert(d, "marriages", { status: "current" }, marriage);
  assert.equal(d.marriages.find((m) => m.marriage_id === marriage).end_display, null);

  const outside = upsert(d, "persons", {
    first_name: "نبيل", gender: "male", is_external_ref: true, external_label: "أسرة خارجية",
  });
  assert.equal(d.persons.find((p) => p.person_id === outside).manual_lineage_name, null);
  upsert(d, "persons", { is_alive: false, death_display: "2025-01-10" }, husband);
  const ended = d.marriages.find((m) => m.marriage_id === marriage);
  assert.equal(ended.status, "widowed");
  assert.equal(ended.end_display, "2025-01-10");
  validate(d);
});
