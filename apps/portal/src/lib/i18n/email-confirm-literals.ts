/**
 * ES / PT-BR values for the email confirmation dialog (owner rule 2026-12-04:
 * no email is sent until the user has seen recipients, subject, text and
 * attachments and pressed "Send email"). Portal ES uses "tú".
 */
export const emailConfirmLiteralOverrides: Record<string, readonly [string, string]> = {
  'Check the email before sending': [
    'Revisa el correo antes de enviarlo',
    'Confira o e-mail antes de enviar',
  ],
  'Nothing is sent until you press Send email.': [
    'No se envía nada hasta que pulses Enviar correo.',
    'Nada é enviado até você clicar em Enviar e-mail.',
  ],
  'Recipients (To)': ['Destinatarios (Para)', 'Destinatários (Para)'],
  'Copy (CC)': ['Copia (CC)', 'Cópia (CC)'],
  Subject: ['Asunto', 'Assunto'],
  'Message text': ['Texto del mensaje', 'Texto da mensagem'],
  'Send email': ['Enviar correo', 'Enviar e-mail'],
  'Sending email': ['Enviando correo', 'Enviando e-mail'],
  'Preview email': ['Ver el correo', 'Ver o e-mail'],
  'The email was not sent.': ['El correo no se envió.', 'O e-mail não foi enviado.'],
  'The email preview is unavailable.': [
    'La vista previa del correo no está disponible.',
    'A prévia do e-mail não está disponível.',
  ],
  'You will see the exact email (recipients, subject, text and PDF) before anything is sent.': [
    'Verás el correo exacto (destinatarios, asunto, texto y PDF) antes de que se envíe nada.',
    'Você verá o e-mail exato (destinatários, assunto, texto e PDF) antes de qualquer envio.',
  ],
  'The corrected invoice email was not sent.': [
    'El correo con la factura corregida no se envió.',
    'O e-mail com a fatura corrigida não foi enviado.',
  ],
  'Email the corrected invoice to the client (you will review the email first)': [
    'Enviar la factura corregida al cliente por correo (primero revisarás el correo)',
    'Enviar a fatura corrigida ao cliente por e-mail (você revisará o e-mail antes)',
  ],
  'Email confirmation required': ['Hace falta confirmar el correo', 'É preciso confirmar o e-mail'],
  'The email changed after it was previewed. Review it again before sending.': [
    'El correo cambió después de la vista previa. Revísalo de nuevo antes de enviarlo.',
    'O e-mail mudou depois da prévia. Revise-o novamente antes de enviar.',
  ],
  'Valid invoice recipient required': [
    'Escribe un correo de destinatario válido',
    'Digite um e-mail de destinatário válido',
  ],
  'Issued invoice with ready PDF required': [
    'La factura debe estar emitida y con el PDF listo',
    'A fatura precisa estar emitida e com o PDF pronto',
  ],
  'The PDF of the corrected version is not ready yet': [
    'El PDF de la versión corregida aún no está listo',
    'O PDF da versão corrigida ainda não está pronto',
  ],
  'Invitation email is invalid': [
    'El correo de la invitación no es válido',
    'O e-mail do convite não é válido',
  ],
};
