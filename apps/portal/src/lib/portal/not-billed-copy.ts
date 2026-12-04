/**
 * Copy for the per-person switch "Billed to the client" on Team › person (item 30, plan 10
 * section 7.5, plan 12 section 4.20). [en-US, es-ES, pt-BR].
 */
type CopyValue = readonly [string, string, string];

const copy = {
  label: ['Client billing', 'Facturación al cliente', 'Faturamento ao cliente'],
  billed: ['Billed to the client', 'Se factura al cliente', 'Faturado ao cliente'],
  notBilled: ['Not billed to the client', 'No se factura al cliente', 'Não faturado ao cliente'],
  tag: ['Not billed', 'No se factura', 'Não faturado'],
  help: [
    'His hours never go on the client invoice. Not even a zero line. He is paid as usual and his pay counts as cost.',
    'Sus horas nunca van a la factura del cliente. Ni siquiera una línea a cero. Cobra como siempre y su pago cuenta como coste.',
    'As horas dele nunca vão para a fatura do cliente. Nem uma linha a zero. Recebe como sempre e o pagamento conta como custo.',
  ],
  greyed: [
    'Not billed. These are not used.',
    'No se factura. No se usan.',
    'Não é faturado. Não são usados.',
  ],
  turnOff: ['Stop billing', 'Dejar de facturar', 'Parar de faturar'],
  turnOn: ['Bill to the client', 'Facturar al cliente', 'Faturar ao cliente'],
  reason: ['Reason (optional)', 'Motivo (opcional)', 'Motivo (opcional)'],
  confirmOff: [
    '{n} approved hours entries ({hours} h) leave "Ready to invoice". Pay does not change.',
    '{n} registros de horas aprobados ({hours} h) salen de "Listo para facturar". El pago no cambia.',
    '{n} registros de horas aprovados ({hours} h) saem de "Pronto para faturar". O pagamento não muda.',
  ],
  confirmOn: [
    '{n} approved hours entries ({hours} h) go back to "Ready to invoice".',
    '{n} registros de horas aprobados ({hours} h) vuelven a "Listo para facturar".',
    '{n} registros de horas aprovados ({hours} h) voltam para "Pronto para faturar".',
  ],
  draftNote: [
    'A draft invoice holds his hours. Refresh it to take them off.',
    'Un borrador de factura tiene sus horas. Actualízalo para quitarlas.',
    'Um rascunho de fatura tem as horas dele. Atualize para retirá-las.',
  ],
  draftNoteOn: [
    'A draft invoice covers this period. Refresh it to add his hours.',
    'Un borrador de factura cubre este periodo. Actualízalo para añadir sus horas.',
    'Um rascunho de fatura cobre este período. Atualize para incluir as horas dele.',
  ],
  confirm: ['Confirm', 'Confirmar', 'Confirmar'],
  cancel: ['Cancel', 'Cancelar', 'Cancelar'],
  saved: ['Saved', 'Guardado', 'Salvo'],
  workerSeesSame: [
    'The worker sees his hours as usual.',
    'El trabajador ve sus horas como siempre.',
    'O trabalhador vê as horas dele como sempre.',
  ],
} satisfies Record<string, CopyValue>;

export type NotBilledCopyKey = keyof typeof copy;

export function notBilledText(
  locale: string | undefined,
  key: NotBilledCopyKey,
  params: Record<string, string | number> = {},
): string {
  const index = locale?.startsWith('es') ? 1 : locale?.startsWith('pt') ? 2 : 0;
  let value: string = copy[key][index] ?? copy[key][0];
  for (const [name, replacement] of Object.entries(params))
    value = value.replaceAll(`{${name}}`, String(replacement));
  return value;
}
