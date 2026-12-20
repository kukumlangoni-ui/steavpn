'use strict';
const fs = require('fs');
const path = require('path');
const F = path.join(__dirname, '..', 'services', 'master-api', 'tests', 'phase2a.test.js');
let src = fs.readFileSync(F, 'utf8');
const before = src;

// Patches (phase2a mock pool):
// A. Capture raw set assign strings + add let rawSetAssignments = []
// B. Replace setCols.forEach apply block to resolve binary SET (col = col OP expr)
// C. matchWhere fallback branch: add col1 OP col2 + col <= CURRENT_TIMESTAMP(6) support

// --- A ---
if (src.includes('let setCols = [];') && !src.includes('let rawSetAssignments = [];')) {
  const pat = "      let setCols = [];\n      if (setMatch) {\n        setCols = setMatch[1].split(',').map((c) => c.trim().match(/^(\\w+)/)[1]);\n      }";
  const rep = `      let setCols = []; let rawSetAssignments = [];
      if (setMatch) {
        rawSetAssignments = setMatch[1].split(',').map((c) => c.trim());
        setCols = rawSetAssignments.map((c) => (c.match(/^(\\w+)/) || [])[0]).filter(Boolean);
      }`;
  if (src.includes(pat)) src = src.replace(pat, rep);
}

// --- B ---
const oldForEach = `      for (const row of matching) {
        setCols.forEach((col) => {
          row[col] = params[paramIdx++];
        });
        row.updated_at = new Date();
      }`;
if (src.includes(oldForEach)) {
  const newForEach = `      for (const row of matching) {
        setCols.forEach((col, colIdx) => {
          const rawAssign = rawSetAssignments ? rawSetAssignments[colIdx] : null;
          let val = params[paramIdx];
          if (rawAssign) {
            const eqPos = rawAssign.indexOf('=');
            const expr = (eqPos >= 0) ? rawAssign.slice(eqPos + 1).trim() : rawAssign;
            const binM = /^(\\w+)\\s*([+\\-*/])\\s*(.+)$/.exec(expr);
            if (binM) {
              const [, lhsCol, op, rhsTok] = binM;
              let base = Number(row[lhsCol] ?? 0);
              let rhsVal;
              const rt = rhsTok.trim();
              if (rt === '?') { rhsVal = Number(params[paramIdx]); }
              else if (/^-?\\d+(?:_\\d+)*(?:\\.\\d+)?$/.test(rt)) { rhsVal = Number(rt.replace(/_/g, '')); }
              else {
                const fracM = /^(.+?)\\s*\\/\\s*(.+)$/.exec(rt);
                if (fracM) {
                  const [, numTok, denTok] = fracM;
                  let num = 0, den = 1;
                  if (numTok.trim() === '?') num = Number(params[paramIdx]);
                  else if (/^-?\\d+(?:_\\d+)*(?:\\.\\d+)?$/.test(numTok.trim())) num = Number(numTok.trim().replace(/_/g, ''));
                  if (/^\\d+(?:_\\d+)*(?:\\.\\d+)?$/.test(denTok.trim())) den = Number(denTok.trim().replace(/_/g, ''));
                  rhsVal = den === 0 ? 0 : num / den;
                } else {
                  rhsVal = Number(params[paramIdx]);
                }
              }
              switch (op) {
                case '+': val = base + rhsVal; break;
                case '-': val = base - rhsVal; break;
                case '*': val = base * rhsVal; break;
                case '/': val = rhsVal === 0 ? 0 : base / rhsVal; break;
              }
            }
          }
          row[col] = val;
          paramIdx++;
        });
        row.updated_at = new Date();
      }`;
  src = src.replace(oldForEach, newForEach);
}

// --- C ---
const oldFallback = `        } else {
          // Unknown condition — be conservative and allow
        }`;
if (src.indexOf(oldFallback) !== -1 && !src.includes('PATCH-COL-OP-COL')) {
  const newFallback = `        } else {
          // --- PATCH-COL-OP-COL: two-column or function-constant inequality resolution
          const opM = /^(\\S+)\\s*(<=|>=|!=|=|<|>)\\s*(.+)$/.exec(cond.trim());
          if (opM) {
            const [, leftTok, op, rightTok] = opM;
            const resolveVal = (tok) => {
              const t = tok.trim();
              const colClean = t.includes('.') ? t.split('.').pop() : t;
              const colSnake = colClean.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
              if (colClean in row) return row[colClean];
              if (colSnake in row) return row[colSnake];
              if (/^CURRENT_TIMESTAMP(?:\\(6\\))?$/i.test(t)) return new Date();
              if (/^-?\\d+(?:\\.\\d+)?$/.test(t)) return Number(t);
              if (/^'.*'$/.test(t)) return t.slice(1, -1);
              if (/^".*"$/.test(t)) return t.slice(1, -1);
              if (t === 'NULL' || t === 'null') return null;
              return undefined;
            };
            const lhs = resolveVal(leftTok);
            const rhs = resolveVal(rightTok);
            if (lhs === undefined || rhs === undefined) return true;
            const toCmp = (v) => (v instanceof Date) ? v.getTime() : v;
            const a = toCmp(lhs), b = toCmp(rhs);
            let ok = true;
            if (op === '=')  ok = (a == b);
            else if (op === '!=') ok = (a != b);
            else if (a === null || a === undefined || b === null || b === undefined) ok = true;
            else if (op === '<')  ok = (a < b);
            else if (op === '>')  ok = (a > b);
            else if (op === '<=') ok = (a <= b);
            else if (op === '>=') ok = (a >= b);
            if (!ok) return false;
          } else {
            // Unknown condition — allow
          }
        }`;
  const lastIdx = src.lastIndexOf(oldFallback);
  if (lastIdx !== -1) {
    src = src.slice(0, lastIdx) + newFallback + src.slice(lastIdx + oldFallback.length);
  }
}

if (src === before) {
  console.log('NO CHANGES.');
} else {
  fs.writeFileSync(F, src, 'utf8');
  console.log('Patches applied to phase2a.test.js createMockPool.');
}
