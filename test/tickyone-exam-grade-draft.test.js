"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { validateDraft } = require("../public/tickyone/hr/foundation/exam-grade-draft");
const rubric = [{id:"a",points:4},{id:"b",points:6}];
const a = {id:"a",points:3,evidence:"Relevant explanation"};
const b = {id:"b",points:5,evidence:"প্রাসঙ্গিক উত্তর"};
test("advisory total is calculated server side", () => {
  assert.deepEqual(validateDraft(rubric,{scores:[a,b],total:100},10),
    {advisory:true,scores:[a,b],total:8,maximum:10});
});
test("rejects invalid or incomplete model scores", () => {
  for (const scores of [[a,a],[a],[a,{...b,points:7}],[a,{...b,points:-1}],
    [a,{...b,points:1.5}],[a,{...b,evidence:" "}],[a,{...b,id:"unknown"}]])
    assert.throws(() => validateDraft(rubric,{scores},10));
  assert.throws(() => validateDraft(rubric,{scores:[a,b]},11));
});
