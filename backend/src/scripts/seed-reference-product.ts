import { createInterface } from 'readline';
import { prisma } from '../lib/prisma';

/**
 * Seed exactly three catalogue reference records (category, subcategory,
 * mailer product) with values verbatim from shared/catalog/products.ts.
 * Upsert by id inside one transaction; no prices or users.
 */
export async function seedReferenceProduct(): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.productCategory.upsert({
      where: { id: 'cat-boxes' },
      create: { id: 'cat-boxes', slug: 'boxes', name: 'Boxes', sortOrder: 1 },
      update: { slug: 'boxes', name: 'Boxes', sortOrder: 1 },
    });
    await tx.productSubcategory.upsert({
      where: { id: 'sub-mailer-boxes' },
      create: {
        id: 'sub-mailer-boxes',
        categoryId: 'cat-boxes',
        slug: 'mailer-boxes',
        name: 'Mailer Boxes',
        sortOrder: 1,
      },
      update: { categoryId: 'cat-boxes', slug: 'mailer-boxes', name: 'Mailer Boxes', sortOrder: 1 },
    });
    await tx.product.upsert({
      where: { id: 'prod-mailer-box' },
      create: {
        id: 'prod-mailer-box',
        subcategoryId: 'sub-mailer-boxes',
        slug: 'custom-mailer-box',
        name: 'Custom Mailer Box',
        boxType: 'mailer-box',
        productType: 'box',
        moq: 30,
      },
      update: {
        subcategoryId: 'sub-mailer-boxes',
        slug: 'custom-mailer-box',
        name: 'Custom Mailer Box',
        boxType: 'mailer-box',
        productType: 'box',
        moq: 30,
      },
    });
  });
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
  await seedReferenceProduct();
  console.log('Reference catalogue records ready');
}

if (require.main === module) {
  main()
    .catch((error) => {
      console.error(error instanceof Error ? error.message : 'Seed failed');
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
