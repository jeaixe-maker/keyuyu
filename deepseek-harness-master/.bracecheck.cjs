const ts = require('typescript')
const fs = require('fs')
const file = 'D:/刻鱼鱼/keyuyu/lib/client.js'
const src = fs.readFileSync(file, 'utf8')
const scanner = ts.createScanner(ts.ScriptTarget.ES2022, false, ts.LanguageVariant.Standard, src)
const stack = []
const openers = { [ts.SyntaxKind.OpenBraceToken]: '{', [ts.SyntaxKind.OpenParenToken]: '(', [ts.SyntaxKind.OpenBracketToken]: '[' }
const closers = { [ts.SyntaxKind.CloseBraceToken]: '{', [ts.SyntaxKind.CloseParenToken]: '(', [ts.SyntaxKind.CloseBracketToken]: '[' }
const lineOf = pos => src.slice(0, pos).split('\n').length
let token
let mismatch = null
while ((token = scanner.scan()) !== ts.SyntaxKind.EndOfFileToken) {
  if (openers[token]) stack.push({ ch: openers[token], line: lineOf(scanner.getTokenPos()) })
  else if (closers[token]) {
    const top = stack.pop()
    if (!top || top.ch !== closers[token]) { mismatch = { token: closers[token], line: lineOf(scanner.getTokenPos()), top }; break }
  }
}
if (mismatch) console.log('mismatch at line', mismatch.line, 'closing', mismatch.token, 'top', mismatch.top)
console.log('unclosed:', stack.slice(-5).map(s => s.ch + '@' + s.line).join(', '), '| total', stack.length)