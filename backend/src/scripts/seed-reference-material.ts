import { createInterface } from 'readline';
import { prisma } from '../lib/prisma';

/**
 * Seed exactly one reference material (white-kraft) with values taken
 * verbatim from src/services/pricing-bootstrap/egp-rates.json.
 * Upsert by code; on update only unitPrice and isActive are touched.
 */
export async function seedReferenceMaterial(): Promise<string> {
  const material = await prisma.$transaction((tx) =>
    tx.material.upsert({
      where: { code: 'white-kraft' },
      create: {
        code: 'white-kraft',
        name: 'White Kraft Board',
        unitPrice: 0.001196,
        currency: 'EGP',
        isActive: true,
      },
      update: { unitPrice: 0.001196, isActive: true },
    }),
  );
  return material.id;
}

async function main(): Promise<void> {
  const url = new URL(process.env.DATABASE_URL ?? '');
  const database = url.pathname.replace(/^\//, '');
  console.log(`Target database: ${database} on ${url.hostname}:${url.port || '5432'}`);
  const rl = createInterface({ input: process.stdin });
  const lines = rl[Symbol.asyncIterator]();
  process.stdout.write('Type the database name to confirm: ');
  const confirm = ((await lines.next()).value ?? '').trim();
  rl.close();
  if (confirm !== database) {
    console.error('Confirmation did not match; aborting');
    process.exit(1);
  }
  const id = await seedReferenceMaterial();
  console.log(`Reference material ready: ${id}`);
}

if (require.main === module) {
  main()
    .catch((error) => {
      console.error(error instanceof Error ? error.message : 'Seed failed');
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
