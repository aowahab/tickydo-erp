"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { providerScore } = require("../public/tickyone/hr/foundation/exam-ai-grading");
const input = {prompt:"Explain reconciliation",answer:"Compare records",criteria:[{id:"c1",points:5,evidence:"Method"}],maximum:5};
const mock = scores => async () => ({ok:true,json:async()=>({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({scores})}]}]})});
test("provider advisory scores are validated",async()=>{
 const result = await providerScore(input,"synthetic","mock",mock([{id:"c1",points:3,evidence:"Partial method"}]));
 assert.equal(result.outcome,"answered"); assert.equal(result.draft.total,3);
 assert.equal((await providerScore(input,"synthetic","mock",mock([{id:"c1",points:6,evidence:"Invalid"}]))).outcome,"invalid_response");
});
test("provider failures never produce marks",async()=>{
 assert.deepEqual(await providerScore(input,"synthetic","mock",async()=>({ok:false})),{outcome:"provider_error"});
});
