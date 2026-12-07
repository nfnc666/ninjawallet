/* global __dirname */
// Turns docs/privacy-policy.md into docs/site/privacy.html. Run: node scripts/build-site.js
const fs = require('fs');
const path = require('path');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (s) =>
  esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/_(.+?)_/g, '<em>$1</em>')
    .replace(/`(.+?)`/g, '<code>$1</code>');

function render(markdown) {
  const out = [];
  let table = null;
  const flush = () => {
    if (table === null) return;
    const [head, ...rows] = table;
    out.push(
      '<table><thead><tr>' + head.map((c) => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>' +
        rows.map((r) => '<tr>' + r.map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>').join('') +
        '</tbody></table>',
    );
    table = null;
  };
  for (const line of markdown.split('\n')) {
    if (line.startsWith('|')) {
      const cells = line.split('|').slice(1, -1).map((c) => c.trim());
      if (cells.every((c) => /^-+$/.test(c))) continue;
      (table = table ?? []).push(cells);
      continue;
    }
    flush();
    const heading = /^(#{1,3}) (.*)$/.exec(line);
    if (heading) out.push(`<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`);
    else if (line.startsWith('- ')) out.push(`<p class="item">• ${inline(line.slice(2))}</p>`);
    else if (line.trim() !== '') out.push(`<p>${inline(line)}</p>`);
  }
  flush();
  return out.join('\n');
}

const page = (title, body) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
body{margin:0;background:#190E23;color:#EDE8F2;font:16px/1.6 -apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:720px;margin:0 auto;padding:32px 16px 64px}
h1{font-size:28px}h2{font-size:20px;margin-top:32px}h3{font-size:17px}
table{border-collapse:collapse;width:100%;font-size:14px}
th,td{text-align:left;padding:8px;border-bottom:1px solid #3a2c47;vertical-align:top}
code{background:#2a1d36;padding:1px 4px;border-radius:4px}
a{color:#F08A4B}
</style>
</head>
<body><main>
${body}
</main></body>
</html>
`;

const root = path.join(__dirname, '..', 'docs');
fs.mkdirSync(path.join(root, 'site'), { recursive: true });
fs.writeFileSync(
  path.join(root, 'site', 'privacy.html'),
  page('Ninja Wallet – Privacy Policy', render(fs.readFileSync(path.join(root, 'privacy-policy.md'), 'utf8'))),
);
fs.writeFileSync(
  path.join(root, 'site', 'support.html'),
  page('Ninja Wallet – Support', render(fs.readFileSync(path.join(root, 'support.md'), 'utf8'))),
);
