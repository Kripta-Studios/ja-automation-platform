import { readFileSync } from 'node:fs';
import { portalText } from '../../apps/portal/src/lib/portal-i18n';
import { UNCLEAR_RESEND_OWNER_ONLY } from '../../apps/portal/src/lib/server/invoice-email-form';
import { describe, expect, it } from 'vitest';
import {
  SEND_AGAIN_COPY_KEYS,
  isUnclearDeliveryAnswer,
  reusedAddresses,
  sendAgainText,
} from '../../apps/portal/src/lib/portal/invoice-actions/send-again-copy';

describe('invoice e-mail already sent / unclear: "Send again"', () => {
  it('reads the reused addresses and the unclear answer codes', () => {
    expect(reusedAddresses({ reusedTo: ['a@example.test', 3, ''] })).toEqual(['a@example.test']);
    expect(reusedAddresses({})).toEqual([]);
    expect(reusedAddresses(undefined)).toEqual([]);
    expect(isUnclearDeliveryAnswer({ code: 'BILLING_EMAIL_DELIVERY_UNCERTAIN' })).toBe(true);
    expect(isUnclearDeliveryAnswer({ code: 'INVOICE_EMAIL_CONFLICT' })).toBe(false);
  });

  it('says plainly that nothing was sent again, in en, es and pt', () => {
    expect(sendAgainText('en', 'alreadySent', { list: 'a@example.test' })).toBe(
      'Already sent to a@example.test earlier — not sent again.',
    );
    expect(sendAgainText('en', 'unclear')).toMatch(/^Unclear — check before sending again\./);
    for (const key of SEND_AGAIN_COPY_KEYS) {
      expect(sendAgainText('es', key)).not.toBe(sendAgainText('en', key));
      expect(sendAgainText('pt', key)).not.toBe(sendAgainText('en', key));
      expect(sendAgainText('es', key, { list: 'x' }).includes('{')).toBe(false);
    }
  });

  it('the owner-only refusal is translated and matches the database text', () => {
    expect(portalText('es', UNCLEAR_RESEND_OWNER_ONLY)).not.toBe(UNCLEAR_RESEND_OWNER_ONLY);
    expect(portalText('pt', UNCLEAR_RESEND_OWNER_ONLY)).not.toBe(UNCLEAR_RESEND_OWNER_ONLY);
    const database = readFileSync('packages/database/src/domains/invoices/invoice-email.ts', 'utf8');
    expect(database).toContain(`'${UNCLEAR_RESEND_OWNER_ONLY}'`);
  });

  it('the send form says the same owner-only words as the server, in en, es and pt', () => {
    for (const locale of ['en', 'es', 'pt'] as const)
      expect(sendAgainText(locale, 'unclearOwner')).toBe(portalText(locale, UNCLEAR_RESEND_OWNER_ONLY));
  });

  it('the send form posts a resend nonce only from "Send again", never a one-click send', () => {

    const source = readFileSync('apps/portal/src/lib/portal/invoice-actions/InvoiceSendForm.svelte', 'utf8');
    expect(source).toContain("...(resendNonce ? { resendNonce } : {})");
    expect(source).toContain('onclick={reviewAgain}');
    // "Send again" opens the confirmation dialog again; it never posts by itself.
    expect(source).not.toContain('emailFingerprint');
    expect(source).not.toContain('emailConfirmed: true');
  });
});
