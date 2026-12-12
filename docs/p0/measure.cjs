// Synthetic lower bound on the single-row HR read/write cost. No network or database.
const HR = require('../../public/tickyone/model');
const { performance } = require('node:perf_hooks');
for (const count of [100, 1000, 10000]) {
  const db = HR.empty();
  for (let i = 0; i < count; i++) {
    db.staff.push({ id: String(i), company: String(i % 10), name: 'Sample ' + i, status: 'Active' });
  }
  const raw = JSON.stringify(db);
  const samples = [];
  for (let i = 0; i < 25; i++) {
    const start = performance.now();
    const parsed = JSON.parse(raw);
    const response = HR.visible(parsed, { role: 'hr', company: '1' });
    JSON.stringify(parsed);
    if (response.staff.length !== count / 10) throw Error('Scope mismatch');
    if (i >= 5) samples.push(performance.now() - start);
  }
  samples.sort((a,b)=>a-b);
  console.log(count, Buffer.byteLength(raw), samples[9].toFixed(3));
}
