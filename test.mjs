import test from "node:test";
import assert from "node:assert/strict";
import { Tree, showDate } from "./lineage.js";
import { emptyData, upsert, validate, sync, publicCopy, importCsv, CSV_HEAD, rows } from "./store.js";

const save = (d) => { sync(d); validate(d); };
test("الزواج والطلاق والوفاة والنسب والخصوصية والاستيراد", () => {
  const d = emptyData("long-family-code");
  assert.equal(importCsv(d, CSV_HEAD + "\n1,أحمد,,ذكر,,,2,15/3/1950,,لا,\n2,فاطمة,,أنثى,,,,,,نعم,العامري\n3,محمد,أبو حميد,ذكر,1,2,,1975-01-01,,لا,"), 3);
  save(d);
  const [a, f, m] = d.persons, w = d.marriages[0];
  let t = new Tree(rows(d), false);
  assert.equal(t.title(m.person_id), "محمد أحمد حسينابي (أبو حميد)");
  assert.equal(t.name(f.person_id), "فاطمة العامري");
  assert.equal(showDate("2000-01-01"), "1 يناير 2000");
  Object.assign(a, { is_alive: 0, death_date: "2020-05-01" }); save(d);
  assert.deepEqual([w.status, w.end_date], ["widowed", "2020-05-01"]);
  a.is_alive = 1; save(d);
  assert.deepEqual([w.status, w.end_date], ["current", null]);
  const other = upsert(d, "persons", { first_name: "علي", gender: "male" });
  upsert(d, "marriages", { husband_id: other, wife_id: f.person_id });
  assert.throws(() => save(d));
  Object.assign(w, { status: "divorced", end_date: "2021-01-01" }); save(d);
  a.is_alive = 0; a.death_date = "2022-01-01"; save(d);
  assert.equal(w.end_date, "2021-01-01");
  assert.ok(!JSON.stringify(publicCopy(d)).includes("1975"));
  assert.equal(new Tree(rows(d), true).layout().some((n) => n.id === m.person_id), true);
});
