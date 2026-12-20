#!/usr/bin/env node
/*
 * STEA design-system regression audit (lightweight).
 *
 * Verifies that the critical STEA family-identity assets and tokens still
 * exist after a refactor. Run with:  node scripts/stea-design-audit.js
 *
 * Deliberately does NOT assert on exact whitespace / class ordering — only
 * on the presence of canonical files, components, tokens, and config keys.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
let failures = 0;
let passes = 0;

function check(label, cond, detail = '') {
  if (cond) {
    passes += 1;
    console.log(`  \u2713 ${label}`);
  } else {
    failures += 1;
    console.log(`  \u2717 ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

function exists(rel) {
  return fs.existsSync(path.join(ROOT, rel));
}

function read(rel) {
  try {
    return fs.readFileSync(path.join(ROOT, rel), 'utf8');
  } catch {
    return '';
  }
}

console.log('\nSTEA design-system regression audit\n====================================');

// 1. Canonical master logo
check('Original transparent STEA S logo exists', exists('public/branding/stea-logo-original.png'));

// 2. STEA primitives
const primitives = [
  'components/stea/SteaMark.tsx',
  'components/stea/SteaBrand.tsx',
  'components/stea/SteaButton.tsx',
  'components/stea/SteaCard.tsx',
  'components/stea/SteaStatus.tsx',
  'components/stea/SteaLoader.tsx',
  'components/stea/index.ts',
];
for (const p of primitives) {
  check(`Primitive exists: ${p}`, exists(p));
}

// 3. Primitives reference the master logo (not an emoji / plain S)
const markSrc = read('components/stea/SteaMark.tsx');
check('SteaMark uses the original master logo', markSrc.includes('/branding/stea-logo-original.png'));
check('SteaMark has no emoji/placeholder fallback', !/alt=["']S["']/.test(markSrc) && !markSrc.includes('>S<'));

// 4. Design tokens exist in globals.css
const css = read('app/globals.css');
const requiredTokens = [
  '--stea-brand',
  '--stea-ink',
  '--stea-text',
  '--stea-surface',
  '--stea-border',
  '--stea-success',
  '--stea-danger',
  '--stea-info',
  '--stea-easing',
  '--stea-duration-fast',
  '--stea-duration-normal',
  '--stea-duration-slow',
  '--stea-button-height',
  '--stea-container-max',
];
for (const tok of requiredTokens) {
  check(`Token in globals.css: ${tok}`, css.includes(tok));
}

// 5. Brand gradient utilities exist
const requiredUtils = [
  '.stea-brand-gradient',
  '.stea-brand-gradient-to-r',
  '.stea-brand-text-gradient',
  '.stea-brand-text-gradient-tri',
];
for (const u of requiredUtils) {
  check(`Utility in globals.css: ${u}`, css.includes(u));
}

// 6. Reduced-motion guard exists
check('prefers-reduced-motion guard present', css.includes('@media (prefers-reduced-motion: reduce)'));

// 7. focus-visible present
check('focus-visible styles present', css.includes('focus-visible'));

// 8. Tailwind semantic tokens configured
const tail = read('tailwind.config.js');
check('Tailwind stea-primary color', tail.includes('stea-primary'));
check('Tailwind stea-ink color', tail.includes('stea-ink'));
check('Tailwind stea easing timing', tail.includes('cubic-bezier'));

// 9. PWA assets
check('manifest.json exists', exists('public/manifest.json'));
check('favicon.ico exists', exists('public/favicon.ico'));
check('apple-touch-icon exists', exists('public/apple-touch-icon.png'));
check('icon-192.png exists', exists('public/icon-192.png'));
check('maskable-icon-512.png exists', exists('public/maskable-icon-512.png'));
const manifest = read('public/manifest.json');
check('manifest has brand theme_color', manifest.includes('#E88A1E'));
check('manifest has maskable icon', manifest.includes('maskable'));

// 10. STEA design-system documentation
check('docs/STEA_DESIGN_SYSTEM.md exists', exists('docs/STEA_DESIGN_SYSTEM.md'));

// 11. No accidental removal of critical navigation from Header
const header = read('components/Header.tsx');
check('Header still renders navigation', header.includes('SECTIONS') || header.includes('<nav'));
check('Header has shared nav glide indicator', header.includes('nav-active-underline'));
check('Header respects reduced motion', header.includes('useReducedMotion') || header.includes('prefersReducedMotion'));

// 12. Logo.tsx delegates to SteaBrand (no duplicate mark implementation)
const logo = read('components/Logo.tsx');
check('Logo.tsx delegates to SteaBrand', logo.includes('SteaBrand'));

// 13. Footer uses SteaMark
const footer = read('components/Footer.tsx');
check('Footer uses SteaMark', footer.includes('SteaMark'));

// 14. Single source of truth for the master logo path (one MASTER_SRC constant)
const masterSrcDefs = (markSrc.match(/MASTER_SRC\s*=/g) || []).length;
check('SteaMark defines master logo path exactly once', masterSrcDefs === 1, `found ${masterSrcDefs}`);

console.log('\n------------------------------------');
console.log(`PASS: ${passes}   FAIL: ${failures}`);
console.log('------------------------------------\n');

if (failures > 0) {
  console.error('\u2717 STEA design-system regression audit FAILED.\n');
  process.exit(1);
}
console.log('\u2713 STEA design-system regression audit PASSED.\n');
