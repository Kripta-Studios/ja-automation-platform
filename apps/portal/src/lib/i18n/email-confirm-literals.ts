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
  // Project files sent by e-mail (with an invoice or from Documents): server messages.
  'Choose at most 20 files.': ['Elige 20 archivos como máximo.', 'Escolha no máximo 20 arquivos.'],
  'Choose at least one file.': ['Elige al menos un archivo.', 'Escolha pelo menos um arquivo.'],
  'Choose the files again.': ['Vuelve a elegir los archivos.', 'Escolha os arquivos novamente.'],
  'A file is chosen twice.': ['Un archivo está elegido dos veces.', 'Um arquivo foi escolhido duas vezes.'],
  'You cannot send one of the chosen files.': [
    'No puedes enviar uno de los archivos elegidos.',
    'Você não pode enviar um dos arquivos escolhidos.',
  ],
  'A chosen file is no longer available. Reload and choose again.': [
    'Uno de los archivos elegidos ya no está disponible. Recarga la página y vuelve a elegir.',
    'Um dos arquivos escolhidos não está mais disponível. Recarregue a página e escolha novamente.',
  ],
  'Choose files of this project only.': [
    'Elige solo archivos de este proyecto.',
    'Escolha apenas arquivos deste projeto.',
  ],
  'A chosen receipt is already in the invoice PDF.': [
    'Uno de los recibos elegidos ya está dentro del PDF de la factura.',
    'Um dos recibos escolhidos já está dentro do PDF da fatura.',
  ],
  'A chosen file type cannot be sent by email.': [
    'Uno de los tipos de archivo elegidos no se puede enviar por correo.',
    'Um dos tipos de arquivo escolhidos não pode ser enviado por e-mail.',
  ],
  'Confirm each sensitive file before sending.': [
    'Confirma cada archivo sensible antes de enviarlo.',
    'Confirme cada arquivo sensível antes de enviar.',
  ],
  'The files are too large for one email. Keep them under 15 MB.': [
    'Los archivos son demasiado grandes para un correo. Mantenlos por debajo de 15 MB.',
    'Os arquivos são grandes demais para um e-mail. Mantenha-os abaixo de 15 MB.',
  ],
  'The invoice PDF and the files are too large for one email. Keep them under 18 MB.': [
    'El PDF de la factura y los archivos son demasiado grandes para un correo. Mantenlos por debajo de 18 MB.',
    'O PDF da fatura e os arquivos são grandes demais para um e-mail. Mantenha-os abaixo de 18 MB.',
  ],
  'A chosen file failed its integrity check. Ask support.': [
    'Uno de los archivos elegidos no superó la comprobación de integridad. Avisa a soporte.',
    'Um dos arquivos escolhidos não passou na verificação de integridade. Avise o suporte.',
  ],
  'The invoice belongs to another project.': [
    'La factura pertenece a otro proyecto.',
    'A fatura pertence a outro projeto.',
  ],
  'Attach each file to one of the two invoices only.': [
    'Adjunta cada archivo solo a una de las dos facturas.',
    'Anexe cada arquivo a apenas uma das duas faturas.',
  ],
  'Write a subject of 1 to 200 characters on one line.': [
    'Escribe un asunto de 1 a 200 caracteres en una sola línea.',
    'Escreva um assunto de 1 a 200 caracteres em uma única linha.',
  ],
  'Write a message of 1 to 5000 characters.': [
    'Escribe un mensaje de 1 a 5000 caracteres.',
    'Escreva uma mensagem de 1 a 5000 caracteres.',
  ],
  'Only finance or the owner can email project files.': [
    'Solo finanzas o el propietario pueden enviar archivos del proyecto por correo.',
    'Apenas o financeiro ou o proprietário podem enviar arquivos do projeto por e-mail.',
  ],
  'A delivery request for these files and this address is already uncertain. Check the mail server before sending again.': [
    'Ya hay un envío incierto de estos archivos a esta dirección. Revisa el servidor de correo antes de enviarlo otra vez.',
    'Já existe um envio incerto destes arquivos para este endereço. Verifique o servidor de e-mail antes de enviar de novo.',
  ],
  'Project not found': ['Proyecto no encontrado', 'Projeto não encontrado'],
  'Active Finance or Owner account required': [
    'Se necesita una cuenta activa de Finanzas o de propietario',
    'É necessária uma conta ativa de Financeiro ou de proprietário',
  ],
  'Project files email idempotency conflict': [
    'Este envío de archivos del proyecto choca con uno anterior. Recarga la página y vuelve a intentarlo.',
    'Este envio de arquivos do projeto conflita com um anterior. Recarregue a página e tente novamente.',
  ],
  'Sign in again to send.': ['Vuelve a iniciar sesión para enviar.', 'Entre novamente para enviar.'],
  'Reload the page and try again.': [
    'Recarga la página y vuelve a intentarlo.',
    'Recarregue a página e tente novamente.',
  ],
  'An invoice can only be emailed to client addresses. Remove the team members or the invoice.': [
    'Una factura solo se puede enviar a direcciones del cliente. Quita a los miembros del equipo o la factura.',
    'Uma fatura só pode ser enviada para endereços do cliente. Remova os membros da equipe ou a fatura.',
  ],
  'You have sent many project-file emails recently. Try again later.': [
    'Has enviado muchos correos con archivos del proyecto hace poco. Vuelve a intentarlo más tarde.',
    'Você enviou muitos e-mails com arquivos do projeto recentemente. Tente novamente mais tarde.',
  ],
  'This email was already sent to these addresses. Change the files or the text to send it again.': [
    'Este correo ya se envió a estas direcciones. Cambia los archivos o el texto para enviarlo otra vez.',
    'Este e-mail já foi enviado para estes endereços. Altere os arquivos ou o texto para enviá-lo de novo.',
  ],
  // Confirmation dialog: project files attached to the e-mail.
  'Total size': ['Tamaño total', 'Tamanho total'],
  'sensitive, confirmed': ['sensible, confirmado', 'sensível, confirmado'],
  // "Send again" after an unclear delivery (invoice send form).
  'Only the owner can send again after an unclear delivery.': [
    'Solo el propietario puede volver a enviarlo después de un envío dudoso.',
    'Só o proprietário pode enviar de novo depois de um envio incerto.',
  ],
};

