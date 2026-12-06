import type { Page } from '@playwright/test';

export type ElementFact = {
  selector: string;
  tag: string;
  context: string;
  label: string;
  kind: string;
  href: string;
  disabled: boolean;
  expanded: string | null;
  ownerControl: string;
  inputType: string;
};
export type Finding = ElementFact & {
  role: string;
  route: string;
  state: string;
  expected: string;
  clicked: boolean;
  observed: string;
  status: 'pass' | 'gap' | 'unverified';
};

export async function visibleElements(page: Page): Promise<ElementFact[]> {
  return page.evaluate(() => {
    const clean = (s: string) =>
      s
        .replace(/\s+/gu, ' ')
        .trim()
        .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/giu, '[fixture email]');
    const path = (node: Element | null): string => {
      if (!node) return '';
      const segments: string[] = [];
      while (node && node !== document.documentElement) {
        const name = node.localName;
        const id = node.id;
        if (
          id &&
          !/[^\w-]/u.test(id) &&
          document.querySelectorAll('#' + CSS.escape(id)).length === 1
        ) {
          segments.unshift('#' + CSS.escape(id));
          break;
        }
        let count = 1;
        for (
          let sibling = node.previousElementSibling;
          sibling;
          sibling = sibling.previousElementSibling
        ) {
          if (sibling.localName === name) count++;
        }
        segments.unshift(name + ':nth-of-type(' + count + ')');
        node = node.parentElement;
      }
      return segments.join('>');
    };
    const displayed = (el: Element) => {
      const r = el.getBoundingClientRect();
      return (
        r.width > 1 &&
        r.height > 1 &&
        el.getClientRects().length > 0 &&
        getComputedStyle(el).visibility !== 'hidden' &&
        !el.closest('[hidden],[inert],script,style,option,noscript,.sr-only,.visually-hidden')
      );
    };
    const action =
      'a[href],button,summary,input:not([type=hidden]),textarea,select,[role=button],[role=link],[role=checkbox],[role=switch],[role=tab]';
    const money = /(?:[$€£¥]|\b(?:EUR|USD|GBP|BRL|SAR|AED|CAD|CHF|AUD|JPY|MXN)\b)/iu;
    const state =
      /\b(?:approved|submitted|paid|draft|pending|billable|reimbursed|unbilled|overdue|locked|outstanding|archived|sent|rejected|active|unclassified|ready to invoice)\b/iu;
    const time = /\d[\d.,]*\s*(?:h(?:ours?)?|m(?:in(?:utes?)?)?|days?)\b/iu;
    const direct = new Map<Element, string[]>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const n = walker.currentNode,
        el = n.parentElement;
      const t = clean(n.textContent || '');
      if (!el || !t || !displayed(el) || el.closest('svg,canvas,iframe')) continue;
      const values = direct.get(el) || [];
      values.push(t);
      direct.set(el, values);
    }
    const nodes = new Set([...document.querySelectorAll(action), ...direct.keys()]);
    const facts: ElementFact[] = [];
    for (const el of nodes) {
      if (!displayed(el)) continue;
      const isAction = el.matches(action),
        parent = el.parentElement?.closest(action);
      const tag = el.localName;
      const field = el as HTMLInputElement;
      const own = clean((direct.get(el) || []).join(' '));
      const labelledBy = el
        .getAttribute('aria-labelledby')
        ?.split(/\s+/u)
        .map((id) => document.getElementById(id)?.textContent || '')
        .join(' ');
      const label = isAction
        ? clean(
            el.getAttribute('aria-label') ||
              labelledBy ||
              field.labels?.[0]?.textContent ||
              el.textContent ||
              el.getAttribute('title') ||
              el.getAttribute('name') ||
              '',
          )
        : own;
      if (!isAction && !label) continue;
      const kind = isAction
        ? 'action'
        : money.test(label) && /\d/u.test(label)
          ? 'amount'
          : state.test(label)
            ? 'status'
            : time.test(label)
              ? 'duration'
              : /\d/u.test(label)
                ? 'number or date'
                : 'label';
      const box =
        el.closest('dialog,tr,fieldset,article,section,nav,header,aside,main') || document.body;
      const title = box.querySelector('legend,h1,h2,h3,h4,th');
      facts.push({
        selector: path(el),
        tag,
        kind,
        label: label.slice(0, 320),
        context: clean(
          box.getAttribute('aria-label') ||
            title?.textContent ||
            document.querySelector('h1')?.textContent ||
            box.localName,
        ).slice(0, 160),
        href: tag === 'a' ? new URL(el.getAttribute('href') || '', el.baseURI).href : '',
        disabled: el.matches(':disabled,[aria-disabled=true]'),
        expanded: el.getAttribute('aria-expanded'),
        ownerControl: parent ? path(parent) : '',
        inputType: tag === 'button' || tag === 'input' ? field.type : '',
      });
    }
    return facts;
  });
}
