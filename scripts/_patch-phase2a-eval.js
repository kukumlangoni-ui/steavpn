'use strict';
/**
 * Surgical two-function patches for phase2a.test.js createMockPool:
 *   (A) resolveAssignExpr: add "col OP ?" pattern (bandwidth_used_gb = bandwidth_used_gb + ?)
 *   (B) evalAtomic: add generic inequality + two-col compare + != operator
 */
const fs = require('fs');
const path = require('path');
const F = path.join(__dirname, '..', 'services', 'master-api', 'tests', 'phase2a.test.js');
let src = fs.readFileSync(F, 'utf8');
const before = src;
let patches = 0;

// ============ A: resolveAssignExpr - col OP ? pattern ============
// Insert AFTER the "col +/-/*  constant" arith block (which returns value+consumed).
const arithBlock = `    // col +/-/*  constant   (e.g. attempt_count + 1)
    const arith = s.match(/^(\\w+)\\s*([+\\-*/])\\s*(-?\\d+(?:\\.\\d+)?)$/);
    if (arith) {
      const col = arith[1]; const op = arith[2]; const k = Number(arith[3]);
      const base = Number(row[col] ?? 0);
      let v = base;
      if (op === '+') v = base + k;
      if (op === '-') v = base - k;
      if (op === '*') v = base * k;
      if (op === '/') v = k !== 0 ? base / k : base;
      return { value: v, consumed: idx };
    }`;
const arithPlusColPh = `    // col +/-/*  constant   (e.g. attempt_count + 1)
    const arith = s.match(/^(\\w+)\\s*([+\\-*/])\\s*(-?\\d+(?:\\.\\d+)?)$/);
    if (arith) {
      const col = arith[1]; const op = arith[2]; const k = Number(arith[3]);
      const base = Number(row[col] ?? 0);
      let v = base;
      if (op === '+') v = base + k;
      if (op === '-') v = base - k;
      if (op === '*') v = base * k;
      if (op === '/') v = k !== 0 ? base / k : base;
      return { value: v, consumed: idx };
    }
    // col +/-*/ ?   (e.g. bandwidth_used_gb = bandwidth_used_gb + ? )
    const colPhOp = s.match(/^(\\w+)\\s*([+\\-*/])\\s*\\?$/);
    if (colPhOp) {
      const col = colPhOp[1]; const op = colPhOp[2];
      const base = Number(row[col] ?? 0);
      const rhs = Number(nextPh() ?? 0);
      let v = base;
      if (op === '+') v = base + rhs;
      if (op === '-') v = base - rhs;
      if (op === '*') v = base * rhs;
      if (op === '/') v = rhs === 0 ? 0 : base / rhs;
      return { value: v, consumed: idx };
    }`;
if (src.includes(arithBlock) && !src.includes('colPhOp')) {
  src = src.replace(arithBlock, arithPlusColPh);
  patches++;
  console.log('Patch A applied: resolveAssignExpr now supports col OP ?');
} else if (src.includes('colPhOp')) {
  console.log('Patch A: already applied (colPhOp found).');
} else {
  console.log('Patch A: arithBlock marker NOT FOUND.');
}

// ============ B: evalAtomic - generic inequality + two-col + != ============
// Place BEFORE the IN regex, since it's a more specific generic fallback but IN is syntactically bounded.
// Actually simpler: place between the > CURRENT_TIMESTAMP regex and the IN regex.
const markerBetweenCurrTsAndIn = `    if ((m = p.match(/^(\\w+(?:\\.\\w+)?)\\s*>\\s*(NOW\\(\\)|CURRENT_TIMESTAMP(?:\\s*\\(\\s*\\d*\\s*\\))?)$/i))) {
      const col = m[1].split('.').pop();
      const v = row[col];
      return !!v && new Date(v) > new Date();
    }
    if ((m = p.match(/^(\\w+(?:\\.\\w+)?)\\s+IN\\s*\\(([^)]+)\\)$/i))) {`;
const replacementBetween = `    if ((m = p.match(/^(\\w+(?:\\.\\w+)?)\\s*>\\s*(NOW\\(\\)|CURRENT_TIMESTAMP(?:\\s*\\(\\s*\\d*\\s*\\))?)$/i))) {
      const col = m[1].split('.').pop();
      const v = row[col];
      return !!v && new Date(v) > new Date();
    }
    // Generic inequality: col OP rhs — handles <=/>= with CURRENT_TIMESTAMP,
    // col1 OP col2 (e.g. bandwidth_used_gb >= bandwidth_limit_gb), col != value.
    const ineqM = p.match(/^(\\w+(?:\\.\\w+)?)\\s*(<=|>=|!=|<|>)\\s*(.+)$/);
    if (ineqM) {
      const [, leftTok, op, rightTok] = ineqM;
      const leftCol = leftTok.includes('.') ? leftTok.split('.').pop() : leftTok;
      const resolve = (tok) => {
        const t = String(tok).trim();
        if (/^'.*'$/.test(t)) return t.slice(1, -1);
        if (/^-?\\d+(?:\\.\\d+)?$/.test(t)) return Number(t);
        if (t === 'NULL' || t === 'null') return null;
        if (/^NOW\\s*\\(\\s*\\)$/i.test(t)) return new Date();
        if (/^CURRENT_TIMESTAMP(?:\\s*\\(\\s*\\d*\\s*\\))?$/i.test(t)) return new Date();
        // Try column reference
        const cCol = t.includes('.') ? t.split('.').pop() : t;
        if (cCol in row) return row[cCol];
        const cSnake = cCol.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
        if (cSnake in row) return row[cSnake];
        return Symbol.for('unresolved');
      };
      const lhs = resolve(leftCol);
      const rhs = resolve(rightTok);
      if (lhs === Symbol.for('unresolved') || rhs === Symbol.for('unresolved')) return true;
      const toCmp = (x) => (x instanceof Date) ? x.getTime() : (typeof x === 'boolean' ? Number(x) : x);
      const a = toCmp(lhs), b = toCmp(rhs);
      if (a === null || a === undefined || b === null || b === undefined) {
        // null equality: != passes if one side null and the other isn't
        if (op === '!=') return (a === null || a === undefined) !== (b === null || b === undefined);
        if (op === '=')  return (a === null || a === undefined) && (b === null || b === undefined);
        return true; // conservative allow for inequalities against null
      }
      switch (op) {
        case '<':  return a < b;
        case '>':  return a > b;
        case '<=': return a <= b;
        case '>=': return a >= b;
        case '!=': return a != b;
      }
    }
    if ((m = p.match(/^(\\w+(?:\\.\\w+)?)\\s+IN\\s*\\(([^)]+)\\)$/i))) {`;
if (src.includes(markerBetweenCurrTsAndIn) && !src.includes('Generic inequality')) {
  src = src.replace(markerBetweenCurrTsAndIn, replacementBetween);
  patches++;
  console.log('Patch B applied: evalAtomic generic inequality + two-col + !=');
} else if (src.includes('Generic inequality')) {
  console.log('Patch B: already applied.');
} else {
  console.log('Patch B: marker NOT FOUND.');
}

if (src === before) {
  console.log('NO OVERALL CHANGES.');
} else {
  fs.writeFileSync(F, src, 'utf8');
  console.log(`Total patches applied: ${patches}`);
}
