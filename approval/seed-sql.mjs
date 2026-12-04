let text='';
for await (const c of process.stdin.setEncoding('utf8')) text+=c;
const bank=JSON.parse(text);
if (!Array.isArray(bank) || bank.length!==5 || !bank.every(s=>s.questions?.length===25)) throw Error('Invalid quiz bank');
const literal=JSON.stringify(bank).replace(/'/g,"''");
console.log("INSERT INTO exam(id,json) VALUES('bank','" + literal + "') ON CONFLICT(id) DO UPDATE SET json=excluded.json;");
