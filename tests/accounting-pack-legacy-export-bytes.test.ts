import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { accountingPackArtifactBuilders, accountingPackXlsx } from '@ja/reporting';
import { LEGACY_ACCOUNTING_PACK_SNAPSHOT } from './fixtures/legacy-accounting-pack-snapshot.ts';

/**
 * R4b: an Accounting Pack stored before the finance engine cost model must export to the same
 * bytes as before. The hashes below were produced by the renderer at 18e20139 (before R4b) on
 * the same snapshot; the R4b renderer must reproduce them exactly.
 */
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

const PRE_R4B_HASHES: Record<string, Record<string, string>> = {
  en: {
    xlsx: '1ef5f994127d353a43ec936efbf60da20f2222f02ce982c19234786f7537cf21',
    invoice_csv: '00765eed374ccb5fb27a804d42719f47065688ad2b5c9c51d32e12b272ef0647',
    expense_csv: 'ec60f9fd3d8475505a6348dc932ecba7c1ee91dfe7f7877d9e55d948c3727f94',
    json: '373284b494ced06ff3cef3c49a4987e52ab2bbbc9643915e16c14cbe1b306b0d',
  },
  es: {
    xlsx: '1ef5f994127d353a43ec936efbf60da20f2222f02ce982c19234786f7537cf21',
    invoice_csv: '00765eed374ccb5fb27a804d42719f47065688ad2b5c9c51d32e12b272ef0647',
    expense_csv: 'ec60f9fd3d8475505a6348dc932ecba7c1ee91dfe7f7877d9e55d948c3727f94',
    json: '12c65392fd5b3d6fa0b54797a2be5945d52ab31a7420419a6a7c8bffed0b6129',
  },
  pt: {
    xlsx: '1ef5f994127d353a43ec936efbf60da20f2222f02ce982c19234786f7537cf21',
    invoice_csv: '00765eed374ccb5fb27a804d42719f47065688ad2b5c9c51d32e12b272ef0647',
    expense_csv: 'ec60f9fd3d8475505a6348dc932ecba7c1ee91dfe7f7877d9e55d948c3727f94',
    json: '04563ae545d70b7edf91049ac194ededbe7e81656b7ce615469011bd693341f8',
  },
};

function sheetXml(bytes: Uint8Array, name: string): string {
  const buffer = Buffer.from(bytes);
  let offset = 0;
  while (buffer.readUInt32LE(offset) === 0x04034b50) {
    const method = buffer.readUInt16LE(offset + 8);
    const compressedLength = buffer.readUInt32LE(offset + 18);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const entry = buffer.subarray(nameStart, nameStart + nameLength).toString('utf8');
    const compressed = buffer.subarray(dataStart, dataStart + compressedLength);
    if (entry === name)
      return (method === 8 ? inflateRawSync(compressed) : Buffer.from(compressed)).toString('utf8');
    offset = dataStart + compressedLength;
  }
  throw new Error(`missing ${name}`);
}

describe('Accounting Pack exports of a pack stored before R4b', () => {
  for (const locale of ['en', 'es', 'pt'] as const)
    it(`renders the pre-R4b bytes (${locale})`, () => {
      const snapshot = { ...LEGACY_ACCOUNTING_PACK_SNAPSHOT, locale };
      const hashes = Object.fromEntries(
        accountingPackArtifactBuilders(snapshot)
          .filter((builder) => builder.type !== 'pdf')
          .map((builder) => [builder.type, sha256(builder.build())]),
      );
      expect(hashes).toEqual(PRE_R4B_HASHES[locale]);
    });

  it('appends per-line FX to new exports and preserves the earlier receipt columns', () => {
    const snapshot = { ...LEGACY_ACCOUNTING_PACK_SNAPSHOT,
      expenseRegister: [{ expenseId: 'ex', amountMinor: '300' }],
      costFxLines: [{ line_id: 'ex-cost', source_kind: 'expense', source_id: 'ex',
        original_currency: 'USD', original_amount_minor: '300', converted_currency: 'EUR',
        converted_amount_minor: '270', fx_rate: '0.9', fx_rate_date: '2026-12-01',
        fx_source: 'manual', fx_status: 'confirmed' }],
    };
    const builders = accountingPackArtifactBuilders(snapshot);
    const read = (type: string) => builders.find(b => b.type === type)!.build();
    const [header, row] = new TextDecoder().decode(read('expense_csv')).trim().split(/\r?\n/u);
    expect(header).toContain('expenseId,amountMinor,original_currency,original_amount_minor');
    expect(row).toContain('USD,300,EUR,270,0.9,2026-12-01,manual,confirmed');
    expect(sheetXml(read('xlsx'), 'xl/workbook.xml')).toContain('Cost exchange rates');
    expect(JSON.parse(new TextDecoder().decode(read('json'))).costFxLines).toEqual(snapshot.costFxLines);
  });

  it('adds no R4b column to a pre-R4b worker row, and shows them on an R4b row', () => {
    const legacy = accountingPackXlsx(LEGACY_ACCOUNTING_PACK_SNAPSHOT);
    const legacyText = [1, 2, 3, 4, 5, 6]
      .map((index) => {
        try {
          return sheetXml(legacy, `xl/worksheets/sheet${index}.xml`);
        } catch {
          return '';
        }
      })
      .join('');
    expect(legacyText).toContain('Internal labor cost');
    expect(legacyText).not.toContain('Worker pay for hours');
    expect(legacyText).not.toContain('Cost model');

    const [legacyRow] = LEGACY_ACCOUNTING_PACK_SNAPSHOT.workerCosts;
    const {
      internalLoadedLaborCostMinor: _old,
      missingCostRuleCount: _missing,
      ...rest
    } = legacyRow;
    const r4b = accountingPackXlsx({
      ...LEGACY_ACCOUNTING_PACK_SNAPSHOT,
      workerCosts: [
        {
          ...rest,
          costModel: 'finance-engine-cost-v1',
          costBasis: 'pay',
          workerPayMinor: '96000',
          payRoundingMinor: '0',
          workerExtrasMinor: '24000',
          workerCostMinor: '120000',
          overheadMinor: '0',
          outsideCostMinor: '0',
          missingPayCount: 0,
        },
      ],
    });
    const r4bText = [1, 2, 3, 4, 5, 6]
      .map((index) => {
        try {
          return sheetXml(r4b, `xl/worksheets/sheet${index}.xml`);
        } catch {
          return '';
        }
      })
      .join('');
    expect(r4bText).toContain('Worker pay for hours');
    expect(r4bText).toContain('Worker cost (pay + rounding + extras)');
    expect(r4bText).not.toContain('Internal labor cost');
  });
});
