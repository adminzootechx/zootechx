/**
 * Point this project at a real mail server.
 *
 *   npm run setup:email
 *
 * Until this is done EMAIL_PROVIDER is mock: in development that logs and
 * succeeds, and in production it refuses, because reporting a proposal as
 * delivered when nothing was sent is the worst thing this app can do.
 *
 * Works with any SMTP provider — Gmail, Resend, Brevo, Zoho, a company mail
 * server. The password is read with the echo off and never passed as an
 * argument, since arguments end up in shell history and in the process list.
 *
 * It authenticates against the server before writing anything, so a typo is
 * caught here rather than in a dead-lettered invoice a week later.
 */

import fs from 'node:fs';
import path from 'node:path';
import { stdin } from 'node:process';
import nodemailer from 'nodemailer';
import { ask, hidden } from './prompt';
import { PROVIDER_NAMES, resolveTarget } from './mail-providers';

const ENV_FILE = path.join(process.cwd(), '.env');

function setVar(contents: string, key: string, value: string): string {
  const line = `${key}="${value}"`;
  const pattern = new RegExp(`^${key}=.*$`, 'm');
  return pattern.test(contents) ? contents.replace(pattern, line) : `${contents.trimEnd()}\n${line}\n`;
}

async function main(): Promise<void> {
  if (!stdin.isTTY) {
    console.error('\n✖ Run this in a terminal. It asks for a password.\n');
    process.exitCode = 1;
    return;
  }
  if (!fs.existsSync(ENV_FILE)) {
    console.error('\n✖ No .env file. Copy .env.example to .env first.\n');
    process.exitCode = 1;
    return;
  }

  console.log('\nOutgoing email\n');
  console.log('  Known: ' + PROVIDER_NAMES.join(', ') + ' — or your email address, or an SMTP hostname.\n');

  const answer = await ask('  Provider name, or your email address: ');
  const target = resolveTarget(answer);
  if ('error' in target) {
    console.error(`\n✖ ${target.error}\n`);
    process.exitCode = 1;
    return;
  }
  const { host, defaultUser } = target;
  if (target.note) console.log(`\n  ${target.note}\n`);

  const portRaw = (await ask(`  Port [${target.port}]: `)).trim();
  const port = Number(portRaw || target.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('\n✖ That is not a port.\n');
    process.exitCode = 1;
    return;
  }

  const user = (await ask(`  Username${defaultUser ? ` [${defaultUser}]` : ''}: `)).trim()
    || defaultUser;
  const pass = await hidden('  Password or API key: ');
  if (!user || !pass) {
    console.error('\n✖ Both are required.\n');
    process.exitCode = 1;
    return;
  }

  const from = (await ask(`  From address [${user.includes('@') ? user : ''}]: `)).trim()
    || (user.includes('@') ? user : '');
  if (!from.includes('@')) {
    console.error('\n✖ The From address must be an email address.\n');
    process.exitCode = 1;
    return;
  }
  const fromName = (await ask('  From name [ZootechX]: ')).trim() || 'ZootechX';

  console.log(`\n  ${user} @ ${host}:${port}, sending as ${fromName} <${from}>`);
  process.stdout.write('  Authenticating… ');

  const transport = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });

  try {
    await transport.verify();
    console.log('ok');
  } catch (err) {
    console.log('failed');
    console.error(`\n✖ ${(err as Error).message}\n\n  Nothing was written to .env.\n`);
    process.exitCode = 1;
    return;
  }

  const to = (await ask('\n  Send a test email to (blank to skip): ')).trim();
  if (to) {
    process.stdout.write('  Sending… ');
    try {
      const info = await transport.sendMail({
        from: `"${fromName}" <${from}>`,
        to,
        subject: 'ZootechX CRM — outgoing email is working',
        text:
          'If you are reading this, invoices and proposals will reach your ' +
          'clients from this address.',
      });
      console.log(`sent (${info.messageId})`);
      console.log('  Check that it arrived, and check the spam folder if it did not.');
    } catch (err) {
      console.log('failed');
      console.error(`\n✖ ${(err as Error).message}\n\n  Nothing was written to .env.\n`);
      process.exitCode = 1;
      return;
    }
  }

  const before = fs.readFileSync(ENV_FILE, 'utf8');
  const backup = `${ENV_FILE}.${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.bak`;
  fs.writeFileSync(backup, before, { mode: 0o600 });

  let after = setVar(before, 'EMAIL_PROVIDER', 'smtp');
  after = setVar(after, 'SMTP_HOST', host);
  after = setVar(after, 'SMTP_PORT', String(port));
  after = setVar(after, 'SMTP_USER', user);
  after = setVar(after, 'SMTP_PASSWORD', pass);
  after = setVar(after, 'EMAIL_FROM', from);
  after = setVar(after, 'EMAIL_FROM_NAME', fromName);
  fs.writeFileSync(ENV_FILE, after, { mode: 0o600 });

  console.log(
    `\n✓ .env updated. Previous version kept at ${path.basename(backup)}\n\n` +
      '  Next:\n' +
      '    npm run vercel:env    send these to production\n\n' +
      '  Then redeploy, and the invoice that dead-lettered can be sent again.\n'
  );
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
