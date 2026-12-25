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
  assert.equal(new Tree(rows(pub), true).view(son).person.names.full, "محمد بن أحمد ...");
  const dup = upsert(d, "persons", { first_name: "أحمد", gender: "male" });
  merge(d, dup, dad);
  validate(d);
  assert.equal(d.persons.find((p) => p.person_id === son).father_id, dup);
  await assert.rejects(seal(d, "a").then((b) => unseal(b, "b")));
});
