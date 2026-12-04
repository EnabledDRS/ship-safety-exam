// Extract the existing bank without writing it to this repository.
let html = '';
for await (const chunk of process.stdin.setEncoding('utf8')) html += chunk;
const match = html.match(/^const BANK = (.+);$/m);
if (!match) throw Error('Use the previous main branch index.html as input.');
const bank = JSON.parse(match[1]);
if (!Array.isArray(bank) || bank.length !== 5 || !bank.every(s => s.questions?.length === 25)) throw Error('Unexpected question bank.');
const ids = bank.flatMap(s => s.questions.map(q => q.id));
if (new Set(ids).size !== 125) throw Error('Duplicate question IDs.');
process.stdout.write(JSON.stringify(bank) + '\n');
