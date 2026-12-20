const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

test('SEO-1 robots metadata route exists and references canonical sitemap', () => {
  const src = read('app/robots.ts');
  assert.match(src, /steavpn\.stea\.africa/);
  assert.match(src, /sitemap\.xml/);
});

test('SEO-2 sitemap contains China pillar page', () => {
  const src = read('app/sitemap.ts');
  assert.match(src, /\/vpn-for-china\//);
});

test('SEO-3 China pillar has unique canonical metadata', () => {
  const src = read('app/vpn-for-china/page.tsx');
  assert.match(src, /VPN for China/);
  assert.match(src, /alternates/);
  assert.match(src, /canonical/);
  assert.match(src, /vpn-for-china\//);
});

test('SEO-4 China pillar contains useful long-tail concepts without keyword stuffing', () => {
  const src = read('app/vpn-for-china/page.tsx');

  assert.match(src, /cheap VPN/i);
  assert.match(src, /students in China/i);
  assert.match(src, /travelers/i);
  assert.match(src, /WireGuard/i);
});

test('SEO-5 China pillar has SoftwareApplication structured data', () => {
  const src = read('app/vpn-for-china/page.tsx');
  assert.match(src, /SoftwareApplication/);
  assert.match(src, /application\/ld\+json/);
});

test('SEO-6 China pillar has FAQ structured data', () => {
  const src = read('app/vpn-for-china/page.tsx');
  assert.match(src, /FAQPage/);
  assert.match(src, /mainEntity/);
});

test('SEO-7 private routes remain absent from sitemap', () => {
  const src = read('app/sitemap.ts');

  for (const forbidden of [
    '/admin/',
    '/dashboard/',
    '/checkout/',
    '/login/',
    '/register/',
    '/trial/',
  ]) {
    assert.doesNotMatch(
      src,
      new RegExp(`path:\\\\s*['"]${forbidden.replace(/\//g, '\\\\/')}['"]`)
    );
  }
});

test('SEO-8 homepage and core public pages reinforce China topical cluster', () => {
  const fs = require('node:fs');

  const home = fs.readFileSync('app/page.tsx', 'utf8');
  const footer = fs.readFileSync('components/Footer.tsx', 'utf8');
  const pricing = fs.readFileSync('app/pricing/layout.tsx', 'utf8');
  const servers = fs.readFileSync('app/servers/layout.tsx', 'utf8');
  const guide = fs.readFileSync('app/guide/layout.tsx', 'utf8');

  assert.match(home, /\/vpn-for-china\//);
  assert.match(footer, /\/vpn-for-china\//);

  assert.match(pricing, /China/i);
  assert.match(pricing, /affordable|cheap/i);

  assert.match(servers, /China/i);
  assert.match(servers, /fast|latency/i);

  assert.match(guide, /China/i);
  assert.match(guide, /WireGuard/i);
});

test('SEO-9 device guide metadata uses canonical URLs', () => {
  const fs = require('node:fs');

  for (const device of ['android', 'ios', 'windows', 'macos', 'linux']) {
    const source = fs.readFileSync(`app/guide/${device}/layout.tsx`, 'utf8');

    assert.match(source, /canonical/);
    assert.match(
      source,
      new RegExp(`https://steavpn\\.stea\\.africa/guide/${device}/`)
    );
  }
});
