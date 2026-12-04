'use client';

import { useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';
import type { PublicEmailPreview } from '@/lib/public-email-preview';

type EmailPreviewDialogProps = Readonly<{
  preview: PublicEmailPreview | null;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}>;

/** Shows the exact email (recipients, subject, text) before anything is sent. */
export default function EmailPreviewDialog({
  preview,
  busy = false,
  onConfirm,
  onCancel,
}: EmailPreviewDialogProps) {
  const t = useTranslations('emailPreview');
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (preview && !element.open) element.showModal();
    else if (!preview && element.open) element.close();
  }, [preview]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="email-preview-title"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      className="w-[min(40rem,calc(100vw-2rem))] max-h-[calc(100vh-2rem)] rounded-xl border border-ja-line bg-white p-6 text-ja-ink backdrop:bg-black/40"
    >
      {preview && (
        <div>
          <h2 id="email-preview-title" className="text-lg font-semibold mb-1">
            {t('title')}
          </h2>
          <p className="text-sm text-ja-steel-700 mb-4">{t('lead')}</p>
          <dl className="grid gap-3 text-sm mb-5">
            <div>
              <dt className="font-semibold">{t('to')}</dt>
              <dd className="break-words">{preview.to.join(', ')}</dd>
            </div>
            <div>
              <dt className="font-semibold">{t('cc')}</dt>
              <dd>{preview.cc.length ? preview.cc.join(', ') : t('none')}</dd>
            </div>
            <div>
              <dt className="font-semibold">{t('subject')}</dt>
              <dd className="break-words">{preview.subject}</dd>
            </div>
            <div>
              <dt className="font-semibold">{t('message')}</dt>
              <dd>
                <pre className="whitespace-pre-wrap break-words font-sans max-h-56 overflow-auto rounded-lg border border-ja-line bg-ja-surface p-3">
                  {preview.body}
                </pre>
              </dd>
            </div>
            <div>
              <dt className="font-semibold">{t('attachments')}</dt>
              <dd>
                {preview.attachments?.length
                  ? preview.attachments.map((attachment) => attachment.filename).join(', ')
                  : t('none')}
              </dd>
            </div>
          </dl>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={onConfirm}>
              {busy ? t('sending') : t('send')}
            </button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={onCancel}>
              {t('cancel')}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
