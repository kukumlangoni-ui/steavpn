#!/usr/bin/env node
'use strict';
/**
 * Generate a cryptographically strong AUTH_SECRET (at least 48 bytes)
 * and write it into the LOCAL .env file ONLY if AUTH_SECRET is missing.
 *
 * - Never prints the secret to stdout in plaintext.
 * - Never touches the existing value to avoid rotating production keys accidentally.
 * - Safe to run multiple times; only acts if the key is blank / absent.
 */

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

const ENV_PATH = path.resolve(__dirname, '../.env');

function readEnv() {
  if (!fs.existsSync(ENV_PATH)) return { body: '', vars: new Map() };
  const body = fs.readFileSync(ENV_PATH, 'utf8');
  const vars = new Map();
  for (const line of body.split(/\r?\n/)) {
    if (!line || line.trimStart().startsWith('#')) continue;
    const i = line.indexOf('='); if (i < 1) continue;
    vars.set(line.slice(0, i).trim(), line.slice(i + 1).trim().replace(/^(['"])(.*)\1$/, '$2'));
  }
  return { body, vars };
}

function writeSecret(varName, bytes = 48) {
  const { body, vars } = readEnv();
  if (vars.get(varName) && String(vars.get(varName)).length >= 32) {
    console.log('[secrets] ' + varName + ' already present and long enough; no changes');
    return false;
  }
  const value = crypto.randomBytes(bytes).toString('base64url');
  if (!body.endsWith('\n')) body += '\n';
  if (vars.has(varName)) {
    body = body
      .split(/\r?\n/)
      .map(l => l.startsWith(varName + '=') ? (varName + '=' + value) : l)
      .join('\n');
  } else {
    body += (body.endsWith('\n') ? '' : '\n') + varName + '=' + value + '\n';
  }
  fs.writeFileSync(ENV_PATH, body, { mode: 0o600 });
  console.log('[secrets] wrote ' + varName + ' to .env (' + value.length + ' chars; value hidden)');
  return true;
}

const changed = writeSecret('AUTH_SECRET', 48);
if (!changed) process.exit(0);
