import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  renderInvoiceTemplate,
  renderInvoiceTitleLine,
  type InvoiceTemplateSnapshot,
} from '../packages/invoice-templates/src/index.ts';
import { invoiceDocumentHtml, renderInvoiceDocument } from '../packages/reporting/src/invoice-document.ts';
import { titleFreeSnapshots } from './fixtures/r2-invoice-title-fixtures.ts';

/**
 * R2 invoice title (plan 04 section 8): an invoice without a title renders byte-identical to
 * before R2. The golden hashes below were produced by the pre-R2 code (git HEAD of
 * packages/invoice-templates/src/index.ts and packages/reporting/src/invoice-document.ts,
 * 2026-12-04) from the same fixtures: template output, screen document and the HTML the PDF
 * is printed from.
 */
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** The template result without the new `titleLine` key (absent before R2, always '' here). */
function templateHash(snapshot: InvoiceTemplateSnapshot) {
  const rendered = renderInvoiceTemplate(snapshot);
  expect(rendered.titleLine).toBe('');
  const { titleLine: _titleLine, ...rest } = rendered;
  return hash(rest);
}

const PRE_R2: Readonly<Record<string, readonly [string, string, string]>> = {
  "labor-detailed/en": [
    "18699320bf110ef559cb0a69e4d64b5c110fb23cfa068cf96b0187b3d332073d",
    "c5e7f70b393e1e5d3b8b54a07543a01eeaf8fd58a9ee038056260f6e5a5a2145",
    "0eefa62c98a71e7dd1ad91b08fdab8a8fbdcc0470689a057c3b70412df7c9287",
  ],
  "labor-detailed/es": [
    "62356fa97cad0f2e62cb2977469e43f4dfc68983121a45257a61b83220b73827",
    "0373f402eebb4b395eebef1f503fd0428865f9aa351caf36b7eb99de1edba415",
    "5833437c5d488e58abdde2dab1b95a9f0f64f971752d0e5b9faf3735d67b9ccf",
  ],
  "labor-detailed/pt": [
    "8f558624dba204a6cec64f76aa25e08c5fbe9d033b7506d173ae60aaeb39ffd3",
    "95bf05da0b822c638651af247e84912592074880f2fe98d6747361c8d7399100",
    "8cc438ee47dee2f4fe0d28ae348c67e916c9d3c3f4f7e29bc4e20a7e6d8448a5",
  ],
  "labor-summary/en": [
    "8fb2d18b3f629d54281ad4a0e2db5dd9dbcdc316bdb70a7234f5c6ccc61d0e4f",
    "76dc8efde6b4b0943e504e99e37b232ef0a7addeb7e60eb22fea6d099738b8a8",
    "f95b13c4a547c5e0ee942fd96edd0899da54daf76c1c090f23458efe3be5d0c5",
  ],
  "labor-summary/es": [
    "27f67f2a5901bd9d4be2fbd275e17ce20a40eb4147cd51c34011e517ce54ddd7",
    "36fd87edb54703caafa985169590f71e5714f2d2d4b0a712f0ac937386b4c465",
    "0fb68240a59833df41a8e446d07e0412e052246cd8ade33bef9f5395680b436d",
  ],
  "labor-summary/pt": [
    "faf6d87a7cec9cd406c4934ba1033efa79da1d73c47bffdf09c3f4d308ba3477",
    "d4765ecbcc25766c5b8600196330adcee08ac182e0a30f5cd0d8c997eb561bcc",
    "a5a98d2cd72672e880b2e009a39ca035107cf5ed87912e5fc9b4a4b7644cadd4",
  ],
  "expenses-detailed/en": [
    "0de2c2ea5bfa542eaad9608d0e113c6bb941fcdcfe0c0afc5ea7a7cdd29f421c",
    "d5e1ede6dad4c637d3a205253ccabc79d8b92478fac86c87d3da6fa75fb18c10",
    "17ab3a2bfb71e93934d7bd1c895ca5cf4cba586026d08cf7958eb4e4ed9e0d94",
  ],
  "expenses-detailed/es": [
    "48318f7856d859faa8ef3a605d33d184d7f619b49d29916a22fb443eb8295d9c",
    "0eea2d8f7d378cebb50674cce3af5aec72efcbd9272a9a45f99e4714c654bbc3",
    "6c31c9651f4e7099b88374d0a638fa63a45a7f55f68660022b93f1b7e0f25891",
  ],
  "expenses-detailed/pt": [
    "905b5200ed5127557deefaf5e6aed10d7bb1fc31911a63e2aaf5dcc46d2a129e",
    "1157065ca5e3fedfefdd905105d70b655927e0e9e27fa4754f918f8ae468edee",
    "d09400763cdd0f84292b41c0a3594986639930a7b96b3b5ea2fe2db39be4cc11",
  ],
  "fixed-milestone/en": [
    "77e2ff6f978cf4b72c8826b342368f5d709014664e82d092a414fcbe9ca84ea0",
    "3cff6b9a22cf3b0b982f54c422b8dd2847d2ddd0cca89533d4ca66d7833d4b20",
    "6f5a4d097e195d16c3ebfd92b6a8b600056102758c5c96d4c6305215b9d9704f",
  ],
  "fixed-milestone/es": [
    "5bb722800d3748408408316723c8866d647dcf79d28c9f4b648e1430e7dfbbb5",
    "c12ff9fbc6779a72c024ca5cb142635ebfc92aae38059a63c3ba5cbe80e6c1b4",
    "48f721e3ed3ba11885820b409ab843635dbb8f24bffcf122970578f640004100",
  ],
  "fixed-milestone/pt": [
    "526c7847e0ac1fe7be0b75e64f7852ebefddd96528cf17ee2522c996425bab7b",
    "3ae1d217b0eec9e7b02e8990bbae03cfc9850992b9cc25cb1f6b98c76450ef73",
    "ca5643b5306821e0be5e1c15b4d52d51092d1c8fb198af9a5bf46109ccdf1451",
  ],
  "credit-adjustment/en": [
    "69688fd9212d03610763e449f677a16fccc9d0abe76df0f054ad094042bac2c7",
    "74d9c0c561b89eeb7a33ead9b3bc4f79f3803df8df060732696a53cfd1fd352d",
    "edc2a63bc9035dd5f7565b9f8ae6da3fce318d76b10056df77415ee028435252",
  ],
  "credit-adjustment/es": [
    "150b61c9f76c725ff5075128d51908663972b9ac0cedd34125a84f8653493e04",
    "05c50ee69caf0b833ad816c62bda52562aba4699d8209c3436a328255fcc94ed",
    "bae635355b51a6135ae4dd97f3174ee217e4692578299c8f64b6456ff40b843e",
  ],
  "credit-adjustment/pt": [
    "8152dba216666a6fc96bfba8e20e8b7f0f1c39c5388441d752ffcc1c22de47b9",
    "abdfd34b376136bbda6ea6f956dc3d5500eecd87288bb5f9fd3527d01f305279",
    "ab9c4d97cf78f6a80873740ced78ae9ff9bf86ef33f34ed7e6fbe166f59ec923",
  ],
};

describe('invoice title: no title = exactly the pre-R2 output', () => {
  it('has a golden hash for every family and language', () => {
    expect(Object.keys(PRE_R2).sort()).toEqual(titleFreeSnapshots.map((item) => item.key).sort());
  });

  for (const { key, snapshot } of titleFreeSnapshots)
    it(`${key}: template, document and PDF HTML are unchanged without a title`, () => {
      const [template, document, html] = PRE_R2[key]!;
      for (const variant of [
        snapshot,
        { ...snapshot, invoiceTitle: '' },
        { ...snapshot, invoiceTitle: '   ' },
        { ...snapshot, invoiceTitle: null },
        { ...snapshot, invoiceTitle: 42 },
      ]) {
        const input = variant as InvoiceTemplateSnapshot;
        expect(templateHash(input)).toBe(template);
        expect(hash(renderInvoiceDocument(input))).toBe(document);
        expect(hash(invoiceDocumentHtml(input, { logoUrl: 'logo.png' }))).toBe(html);
      }
    });
});

describe('invoice title: printed once, escaped, under the heading', () => {
  const [{ snapshot }] = titleFreeSnapshots;
  const titled = { ...snapshot, invoiceTitle: '  Overhaul <line 3>   & November ' } as InvoiceTemplateSnapshot;

  it('prints one escaped line in the template body and in the document', () => {
    const line =
      '<p class="invoice-document-title invoice-custom-title" data-invoice-title>Overhaul &lt;line 3&gt; &amp; November</p>';
    expect(renderInvoiceTitleLine(titled)).toBe(line);
    const rendered = renderInvoiceTemplate(titled);
    expect(rendered.titleLine).toBe(line);
    expect(rendered.body.split(line)).toHaveLength(2);
    // The heading from the template family stays as it was.
    expect(rendered.title).toBe(renderInvoiceTemplate(snapshot as InvoiceTemplateSnapshot).title);
    const document = renderInvoiceDocument(titled).bodyHtml;
    expect(document.split('data-invoice-title').length - 1).toBe(1);
    expect(document.indexOf(line)).toBeGreaterThan(document.indexOf('</header>'));
    expect(document.indexOf(line)).toBeLessThan(document.indexOf('<section class="invoice-parties">'));
    expect(document).not.toContain('<line 3>');
  });

  it('changes nothing else: removing the line gives the untitled output', () => {
    const line = renderInvoiceTitleLine(titled);
    const untitled = renderInvoiceDocument(snapshot as InvoiceTemplateSnapshot).bodyHtml;
    expect(renderInvoiceDocument(titled).bodyHtml.replace(line, '')).toBe(untitled);
  });
});
