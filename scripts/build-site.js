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
<html>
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

/** The app's German table, read from its source so the pages cannot drift from the app. */
function germanTable() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'i18n', 'de.ts'), 'utf8');
  const literal = source.slice(source.indexOf('{', source.indexOf('export const de')), source.lastIndexOf('}') + 1);
  return new Function(`return ${literal};`)();
}

/**
 * The privacy policy in German, sentence for sentence from the app's table.
 * Throws for a line with no German, so a new English sentence cannot ship
 * half-translated.
 */
function germanPolicy(english) {
  const de = germanTable();
  const fixed = {
    'Ninja Wallet – Privacy Policy': 'Ninja Wallet – Datenschutzerklärung',
    Service: 'Dienst',
    Host: 'Host',
    Purpose: 'Zweck',
  };
  const say = (text) => {
    const clean = text.trim();
    if (clean === '' || /^[-\s|]+$/.test(clean)) return text;
    const found = fixed[clean] ?? de[clean];
    if (found === undefined) {
      // Names of services and hosts are the same in every language.
      if (/^[\w.-]+$/.test(clean)) return text;
      throw new Error(`No German for: ${clean}`);
    }
    return text.replace(clean, found);
  };
  return english
    .split('\n')
    .map((line) => {
      const heading = /^(#{1,3} )(.*)$/.exec(line);
      if (heading) return heading[1] + say(heading[2]);
      const updated = /^_Last updated: (.*)_$/.exec(line);
      if (updated) return `_Zuletzt aktualisiert: ${say(updated[1])}_`;
      const bold = /^\*\*(.*)\*\*$/.exec(line);
      if (bold) return `**${say(bold[1])}**`;
      if (line.startsWith('|')) return line.split('|').map(say).join('|');
      return say(line);
    })
    .join('\n');
}

fs.mkdirSync(path.join(root, 'site'), { recursive: true });
const policy = fs.readFileSync(path.join(root, 'privacy-policy.md'), 'utf8');
const policyDe = germanPolicy(policy);
fs.writeFileSync(path.join(root, 'privacy-policy.de.md'), policyDe);
const pages = [
  ['privacy.html', 'Ninja Wallet – Privacy Policy', policy],
  ['privacy.de.html', 'Ninja Wallet – Datenschutzerklärung', policyDe],
  ['support.html', 'Ninja Wallet – Support', fs.readFileSync(path.join(root, 'support.md'), 'utf8')],
  ['support.de.html', 'Ninja Wallet – Hilfe', fs.readFileSync(path.join(root, 'support.de.md'), 'utf8')],
];
for (const [file, title, markdown] of pages) {
  fs.writeFileSync(path.join(root, 'site', file), page(title, render(markdown)));
}
