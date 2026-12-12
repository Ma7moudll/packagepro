import bcrypt from 'bcrypt';
import { createInterface } from 'readline';
import { prisma } from '../lib/prisma';
import { validatePassword } from '../modules/auth/utils/password.validator';

/**
 * One-time bootstrap of the first ADMIN account.
 *
 * Run by an operator with database access, never exposed over HTTP.
 * Refuses when any ADMIN already exists. The advisory transaction lock
 * serializes concurrent runs so exactly one first admin can be created,
 * and the user plus its audit row commit or roll back together.
 */
const LOCK_KEY = 727272;

export async function bootstrapAdmin(email: string, password: string): Promise<string> {
  const validation = validatePassword(password);
  if (!validation.valid) {
    throw new Error(`Password rejected: ${validation.errors.join('; ')}`);
  }
  const passwordHash = await bcrypt.hash(password, 12);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK_KEY})`;
    const existing = await tx.user.count({ where: { role: 'ADMIN' } });
    if (existing > 0) {
      throw new Error('An ADMIN account already exists; bootstrap refused');
    }
    const user = await tx.user.create({
      data: { email, passwordHash, role: 'ADMIN', emailVerified: true },
    });
    await tx.auditLog.create({
      data: {
        userId: user.id,
        action: 'REGISTER',
        resource: `user:${user.id}`,
        details: { bootstrap: 'first-admin' },
        ipAddress: 'bootstrap-cli',
        userAgent: 'bootstrap-cli',
      },
    });
    return user.id;
  });
}

const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
async function ask(question: string): Promise<string> {
  process.stdout.write(question);
  const next = await lines.next();
  return (next.value ?? '').trim();
}

function askHidden(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    process.stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    let value = '';
    const cleanup = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener('data', onData);
      process.stdout.write('\n');
    };
    const onData = (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      for (const ch of text) {
        if (ch === '\r' || ch === '\n') {
          cleanup();
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          cleanup();
          reject(new Error('Interrupted'));
          return;
        }
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on('data', onData);
  });
}

async function main(): Promise<void> {
  const url = new URL(process.env.DATABASE_URL ?? '');
  const database = url.pathname.replace(/^\//, '');
  console.log(`Target database: ${database} on ${url.hostname}:${url.port || '5432'}`);
  const confirm = await ask('Type the database name to confirm: ');
  if (confirm !== database) {
    console.error('Confirmation did not match; aborting');
    process.exit(1);
  }
  const email = await ask('Admin email: ');
  const password = process.stdin.isTTY ? await askHidden('Admin password: ') : await ask('Admin password: ');
  const again = process.stdin.isTTY ? await askHidden('Repeat password: ') : await ask('Repeat password: ');
  if (password !== again) {
    console.error('Passwords do not match; aborting');
    process.exit(1);
  }
  const id = await bootstrapAdmin(email, password);
  console.log(`First ADMIN created: ${id}`);
}

if (require.main === module) {
  main()
    .catch((error) => {
      console.error(error instanceof Error ? error.message : 'Bootstrap failed');
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
