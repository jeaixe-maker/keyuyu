const ts = require('typescript')
const fs = require('fs')
const file = 'D:/刻鱼鱼/keyuyu/lib/client.js'
const src = fs.readFileSync(file, 'utf8')
const sf = ts.createSourceFile(file, src, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS)
const diags = sf.parseDiagnostics || []
console.log('diagnostics', diags.length)
for (const d of diags.slice(0, 8)) {
  const pos = sf.getLineAndCharacterOfPosition(d.start)
  console.log(`line ${pos.line + 1}:${pos.character + 1} ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`)
}