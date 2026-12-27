/**
 * Loads a supplier catalog file into the candidate list, optionally creating
 * inactive products from it. Reads local files only; it never fetches a site.
 *
 *   npm run catalog:import -- --file urunler.csv --source tedarikci [--import]
 *   node dist/cli/catalog-import.js --categories      (inside the API image)
 */
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { ensureBaseCategories } from '../modules/imports/external-catalog';
import { ExternalProductsService } from '../modules/imports/external-products.service';
import { parseSpreadsheet } from '../modules/imports/spreadsheet';
import { PrismaService } from '../modules/prisma/prisma.service';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      file: { type: 'string' },
      source: { type: 'string' },
      import: { type: 'boolean', default: false },
      categories: { type: 'boolean', default: false },
    },
  });
  if (Boolean(values.file) !== Boolean(values.source)) {
    throw new Error('--file ve --source birlikte verilmeli');
  }
  if (!values.file && !values.categories) {
    throw new Error('--file/--source veya --categories verin');
  }

  const prisma = new PrismaService();
  try {
    if (values.categories) {
      await ensureBaseCategories(prisma);
      console.log('Ana kategoriler hazır');
    }
    if (values.file && values.source) {
      const service = new ExternalProductsService(prisma);
      const rows = parseSpreadsheet(
        readFileSync(values.file),
        basename(values.file),
      );
      const staged = await service.stage(values.source, rows);
      console.log('Dosya:', staged);
      if (values.import) {
        const filter = { source: staged.source };
        while ((await service.import({ filter })).remaining > 0);
      }
      console.log('Rapor:', await service.report(staged.source));
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
