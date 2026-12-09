import { projectClientWorkflowLiterals } from './project-client-workflow-literals';
import { explicitCoverageLiterals } from './coverage-literals';
import { crewReviewProblemEnglish } from './crew-review-literals';

/**
 * User-facing literals that predate the typed catalog are covered here while
 * their components are migrated to semantic keys. Every registered literal is
 * backed by an explicit translation entry (or a deliberate semantic message
 * renderer for action keys); free text never enters this catalog.
 */

const exact: Record<string, readonly [string, string]> = {
  'problem.access.localMailboxEmail': [
    'Para crear un buzón, usa una dirección válida @j-aautomation.com con un alias de 2 a 64 caracteres. Si usas un correo externo, desmarca la casilla de crear buzón.',
    'Para criar uma caixa de correio, use um endereço válido @j-aautomation.com com um alias de 2 a 64 caracteres. Para e-mail externo, desmarque a opção de criar caixa de correio.',
  ],
  'problem.access.localMailboxPending': [
    'El acceso a la aplicación para {email} ya está creado, pero no se ha confirmado la creación y vinculación del buzón. No vuelvas a crear el usuario. Revisa el formulario de buzón y reintenta con la misma contraseña inicial.',
    'O acesso ao aplicativo para {email} já foi criado, mas a criação e vinculação da caixa de correio não foram confirmadas. Não crie o usuário novamente. Revise o formulário da caixa de correio e tente novamente com a mesma senha inicial.',
  ],
  'problem.access.localMailboxExists': [
    'Este buzón ya existe. Vincúlalo desde Cuentas de correo o desmarca la casilla para crear solo el acceso a la aplicación.',
    'Esta caixa de correio já existe. Vincule-a em Contas de e-mail ou desmarque a opção para criar apenas o acesso ao aplicativo.',
  ],
  'problem.access.localMailboxUnavailable': [
    'No se pudo comprobar el servidor de correo. No se ha creado el acceso. Reintenta o desmarca la casilla para crear solo el acceso a la aplicación.',
    'Não foi possível verificar o servidor de correio. O acesso não foi criado. Tente novamente ou desmarque a opção para criar apenas o acesso ao aplicativo.',
  ],
  ...projectClientWorkflowLiterals,
  'action.expense.draftAlreadySaved': [
    'El borrador de gasto ya estaba guardado. No se creó un duplicado.',
    'O rascunho de despesa já estava salvo. Nenhum duplicado foi criado.',
  ],
  'action.expense.weekDraftsAlreadySaved': [
    'Estos gastos ya estaban guardados. No se duplicó nada.',
    'Estas despesas já estavam salvas. Nada foi duplicado.',
  ],
  'action.expense.weekDraftsSaved': [
    '{created} gastos guardados como borrador. Envíalos a aprobación cuando quieras.',
    '{created} despesas salvas como rascunho. Envie-as para aprovação quando quiser.',
  ],
  'action.expense.weekSubmitted': [
    'Se enviaron {submitted} gastos a revisión.',
    '{submitted} despesas enviadas para revisão.',
  ],
  'action.planning.assignmentAlreadyPublished': [
    'La asignación ya estaba publicada. No se crearon duplicados.',
    'A atribuição já estava publicada. Nenhum duplicado foi criado.',
  ],
  'action.time.draftAlreadySaved': [
    'El borrador de horas ya estaba guardado. No se creó un duplicado.',
    'O rascunho de horas já estava salvo. Nenhum duplicado foi criado.',
  ],
  'action.validation.unusedIssuerReplacement': [
    'Revisa los campos de la entidad emisora de reemplazo.',
    'Revise os campos da entidade emissora substituta.',
  ],

  'problem.warning.expensePayerFacts': [
    'Introduce el importe, la moneda, el pagador y los datos del recibo.',
    'Informe o valor, a moeda, o pagador e os dados do recibo.',
  ],
  'problem.client.contactLinkedProject': [
    'Este contacto está vinculado a un proyecto. Revisa el contacto del proyecto antes de eliminarlo, o actualiza sus datos.',
    'Este contato está vinculado a um projeto. Revise o contato do projeto antes de excluí-lo ou atualize seus dados.',
  ],
  'problem.correction.recordLocked': [
    'Este registro no se puede cambiar aquí. Contacta con el propietario del proyecto o el administrador designado.',
    'Este registro não pode ser alterado aqui. Entre em contato com o responsável pelo projeto ou o administrador designado.',
  ],
  'problem.time.saveRequestInvalid': [
    'La solicitud para guardar horas falta o no es válida. Abre de nuevo el formulario y revisa los datos antes de guardar.',
    'A solicitação para salvar horas está ausente ou inválida. Reabra o formulário e revise os dados antes de salvar.',
  ],
  'problem.time.saveRetryChanged': [
    'Esta solicitud ya guardó horas con otros datos. Revisa el registro guardado antes de abrir un nuevo formulario.',
    'Esta solicitação já salvou horas com outros dados. Revise o registro salvo antes de abrir um novo formulário.',
  ],
  'Submit all week drafts': [
    'Enviar todos los borradores de la semana',
    'Enviar todos os rascunhos da semana',
  ],
  'Submitting…': ['Enviando…', 'Enviando…'],
  'Finalization unavailable': ['Finalización no disponible', 'Finalização indisponível'],
  'Review invoice issuers': ['Revisar emisores de facturas', 'Revisar emissores de faturas'],
  'This empty period has no confirmed invoice issuer for its final version. You can still download formats marked Ready. Review invoice issuers or choose a period with issued invoices.':
    [
      'Este periodo vacío no tiene un emisor de facturas confirmado para su versión final. Puedes seguir descargando los formatos con estado Listo. Revisa los emisores de facturas o elige un periodo con facturas emitidas.',
      'Este período vazio não tem um emissor de faturas confirmado para sua versão final. Você ainda pode baixar os formatos com status Pronto. Revise os emissores de faturas ou escolha um período com faturas emitidas.',
    ],
  'This version has no confirmed invoice issuer for every currency. You can still download formats marked Ready. Ask an owner to review the invoice issuers before finalizing a new version.':
    [
      'Esta versión no tiene un emisor de facturas confirmado para cada moneda. Puedes seguir descargando los formatos con estado Listo. Pide a un propietario que revise los emisores de facturas antes de finalizar una nueva versión.',
      'Esta versão não tem um emissor de faturas confirmado para cada moeda. Você ainda pode baixar os formatos com status Pronto. Peça a um proprietário que revise os emissores de faturas antes de finalizar uma nova versão.',
    ],
  'This version is not ready to be finalized. You can still download formats marked Ready. Review the source records and invoice issuer setup with an owner.':
    [
      'Esta versión no está lista para finalizarse. Puedes seguir descargando los formatos con estado Listo. Revisa los registros de origen y la configuración del emisor de facturas con un propietario.',
      'Esta versão não está pronta para ser finalizada. Você ainda pode baixar os formatos com status Pronto. Revise os registros de origem e a configuração do emissor de faturas com um proprietário.',
    ],
  'action.billing.readiness.pendingTimeFinanceReview': [
    'Las horas aprobadas aún necesitan revisión financiera. En Aprobaciones → Revisión financiera, elige Facturable o No facturable para cada registro.',
    'As horas aprovadas ainda precisam de revisão financeira. Em Aprovações → Revisão financeira, escolha Faturável ou Não faturável para cada registro.',
  ],
  'Too many verification attempts. Wait before trying again. Your code is still in the form.': [
    'Demasiados intentos de verificación. Espera antes de intentarlo de nuevo. Tu código sigue en el formulario.',
    'Muitas tentativas de verificação. Aguarde antes de tentar novamente. Seu código continua no formulário.',
  ],
  'We could not confirm verification. Check your connection and try again. Your code is still in the form.':
    [
      'No pudimos confirmar la verificación. Comprueba la conexión e inténtalo de nuevo. Tu código sigue en el formulario.',
      'Não foi possível confirmar a verificação. Verifique a conexão e tente novamente. Seu código continua no formulário.',
    ],
  'You enabled MFA for this account. Enter your authenticator code to sign in.': [
    'Activaste MFA para esta cuenta. Introduce el código de tu autenticador para iniciar sesión.',
    'Você ativou MFA para esta conta. Digite o código do seu autenticador para entrar.',
  ],
  'Too many activation attempts. Wait before trying again. Your name and password are still in the form.':
    [
      'Demasiados intentos de activación. Espera antes de intentarlo de nuevo. Tu nombre y contraseña siguen en el formulario.',
      'Muitas tentativas de ativação. Aguarde antes de tentar novamente. Seu nome e senha continuam no formulário.',
    ],
  'Try again in {seconds} seconds.': [
    'Inténtalo de nuevo en {seconds} segundos.',
    'Tente novamente em {seconds} segundos.',
  ],
  'Activation is temporarily unavailable. Please try again. Your name and password are still in the form.':
    [
      'La activación no está disponible temporalmente. Inténtalo de nuevo. Tu nombre y contraseña siguen en el formulario.',
      'A ativação está temporariamente indisponível. Tente novamente. Seu nome e senha continuam no formulário.',
    ],
  'You are offline. Reconnect and try again. Your name and password are still in the form.': [
    'Estás sin conexión. Vuelve a conectarte e inténtalo de nuevo. Tu nombre y contraseña siguen en el formulario.',
    'Você está sem conexão. Reconecte-se e tente novamente. Seu nome e senha continuam no formulário.',
  ],
  'We could not confirm activation. Check your connection and try again. If you already activated the account, return to sign in.':
    [
      'No pudimos confirmar la activación. Comprueba la conexión e inténtalo de nuevo. Si ya activaste la cuenta, vuelve a iniciar sesión.',
      'Não foi possível confirmar a ativação. Verifique a conexão e tente novamente. Se já ativou a conta, volte para entrar.',
    ],
  'Check your full name and password, then try again.': [
    'Revisa tu nombre completo y contraseña y vuelve a intentarlo.',
    'Confira seu nome completo e senha e tente novamente.',
  ],
  'This invitation could not be activated. It may have expired or already been used. Return to sign in if you activated it, or ask an owner for a new invitation.':
    [
      'No se pudo activar esta invitación. Puede haber caducado o haberse usado. Si ya activaste la cuenta, vuelve a iniciar sesión; si no, pide al propietario una nueva invitación.',
      'Não foi possível ativar este convite. Ele pode ter expirado ou já ter sido usado. Se já ativou a conta, volte para entrar; caso contrário, peça um novo convite ao proprietário.',
    ],
  'problem.invoice.pdfNetworkUnavailable': [
    'No se pudo acceder al PDF de la factura. No se modificó la factura. Comprueba la conexión y vuelve a intentarlo.',
    'Não foi possível aceder ao PDF da fatura. A fatura não foi alterada. Verifique a ligação e tente novamente.',
  ],
  'problem.invoice.pdfInvalidResponse': [
    'No se pudo verificar la respuesta del PDF de la factura. No se modificó la factura. Revisa la factura actual antes de volver a intentarlo.',
    'Não foi possível verificar a resposta do PDF da fatura. A fatura não foi alterada. Revise a fatura atual antes de tentar novamente.',
  ],
  'problem.invoice.pdfPopupBlocked': [
    'Tu navegador bloqueó la vista previa del PDF de la factura. Permite ventanas emergentes para este sitio o usa Descargar PDF.',
    'O navegador bloqueou a prévia do PDF da fatura. Permita janelas pop-up para este site ou use Baixar PDF.',
  ],
  'problem.invoice.pdfPreviewFallback': [
    'El PDF verificado de la factura puede abrirse en este navegador o descargarse. Si la vista previa queda en blanco, usa Descargar PDF abajo. Este enlace caduca en una hora; vuelve a abrir el PDF desde la factura para obtener otro.',
    'O PDF verificado da fatura pode abrir neste navegador ou ser baixado. Se a prévia ficar em branco, use Baixar PDF abaixo. Este link expira em uma hora; abra o PDF novamente na fatura para obter outro.',
  ],
  'problem.invoice.pdfSignInRequired': [
    'Tu sesión terminó. Inicia sesión de nuevo y vuelve a la factura para abrir su PDF.',
    'Sua sessão terminou. Entre novamente e volte à fatura para abrir o PDF.',
  ],
  'problem.invoice.pdfUnavailable': [
    'El PDF de esta factura no está disponible para este registro o con tu acceso actual. Revisa la factura y consulta con Finanzas si aún lo necesitas.',
    'O PDF desta fatura não está disponível para este registro ou com o seu acesso atual. Revise a fatura e consulte Finanças se ainda precisar dele.',
  ],
  'problem.invoice.pdfNotReady': [
    'El PDF de esta factura aún se está preparando. Revisa el estado actual de la factura y vuelve a intentarlo cuando esté listo.',
    'O PDF desta fatura ainda está sendo preparado. Revise o estado atual da fatura e tente novamente quando estiver pronto.',
  ],
  'problem.invoice.pdfIntegrityBlocked': [
    'No se pudo verificar el PDF de esta factura, así que se bloqueó su descarga. Pide a Finanzas que revise la factura antes de volver a intentarlo.',
    'Não foi possível verificar o PDF desta fatura, por isso o download foi bloqueado. Peça a Finanças para rever a fatura antes de tentar novamente.',
  ],
  'problem.invoice.pdfServiceUnavailable': [
    'No pudimos preparar el PDF de esta factura. La factura no cambió; vuelve a intentarlo más tarde. Referencia: {correlationId}.',
    'Não foi possível preparar o PDF desta fatura. A fatura não foi alterada; tente novamente mais tarde. Referência: {correlationId}.',
  ],
  'problem.report.pdfSignInRequired': [
    'Tu sesión terminó. Inicia sesión de nuevo y vuelve al informe para abrir su PDF.',
    'Sua sessão terminou. Entre novamente e volte ao relatório para abrir o PDF.',
  ],
  'problem.report.pdfNetworkUnavailable': [
    'No se pudo acceder al PDF del informe. No se modificó el informe. Comprueba la conexión y vuelve a intentarlo.',
    'Não foi possível aceder ao PDF do relatório. O relatório não foi alterado. Verifique a ligação e tente novamente.',
  ],
  'problem.report.pdfInvalidResponse': [
    'No se pudo verificar la respuesta del PDF del informe. No se modificó el informe. Revisa el informe actual antes de volver a intentarlo.',
    'Não foi possível verificar a resposta do PDF do relatório. O relatório não foi alterado. Revise o relatório atual antes de tentar novamente.',
  ],
  'problem.report.pdfPopupBlocked': [
    'Tu navegador bloqueó la vista previa del PDF del informe. Permite ventanas emergentes para este sitio o usa Descargar PDF.',
    'O navegador bloqueou a prévia do PDF do relatório. Permita janelas pop-up para este site ou use Baixar PDF.',
  ],
  'problem.report.pdfPreviewFallback': [
    'El PDF verificado del informe puede abrirse en este navegador o descargarse. Si la vista previa queda en blanco, usa Descargar PDF abajo. Este enlace caduca en una hora; vuelve a abrir el PDF desde el informe para obtener otro.',
    'O PDF verificado do relatório pode abrir neste navegador ou ser baixado. Se a prévia ficar em branco, use Baixar PDF abaixo. Este link expira em uma hora; abra o PDF novamente no relatório para obter outro.',
  ],
  'problem.report.pdfUnavailable': [
    'El PDF de este informe no está disponible para este registro o con tu acceso actual. Revisa los informes a los que puedes acceder o consulta con el responsable del proyecto si aún lo necesitas.',
    'O PDF deste relatório não está disponível para este registro ou com o seu acesso atual. Revise os relatórios a que tem acesso ou entre em contato com o responsável do projeto se ainda precisar dele.',
  ],
  'problem.report.pdfNotReady': [
    'El PDF de este informe aún se está preparando. Revisa el estado actual del informe y vuelve a intentarlo cuando esté listo.',
    'O PDF deste relatório ainda está sendo preparado. Revise o estado atual do relatório e tente novamente quando estiver pronto.',
  ],
  'problem.report.pdfIntegrityBlocked': [
    'No se pudo verificar el PDF de este informe, así que se bloqueó su descarga. Pide a Finanzas que revise el informe antes de volver a intentarlo.',
    'Não foi possível verificar o PDF deste relatório, por isso o download foi bloqueado. Peça a Finanças para rever o relatório antes de tentar novamente.',
  ],
  'problem.report.pdfServiceUnavailable': [
    'No pudimos preparar el PDF de este informe. El informe no cambió; vuelve a intentarlo más tarde. Referencia: {correlationId}.',
    'Não foi possível preparar o PDF deste relatório. O relatório não foi alterado; tente novamente mais tarde. Referência: {correlationId}.',
  ],
  'problem.expenseReceipt.previewReady': ['Recibo verificado listo', 'Recibo verificado pronto'],
  'problem.expenseReceipt.previewFallback': [
    'Si la vista previa no se abre en este navegador, usa el enlace de descarga de abajo.',
    'Se a prévia não abrir neste navegador, use o link de download abaixo.',
  ],
  'problem.expenseReceipt.downloadVerified': [
    'Descargar recibo verificado',
    'Baixar recibo verificado',
  ],
  'problem.warning.billingStreamNoTaxProfile': [
    'No se ha seleccionado un perfil fiscal. Los borradores de este flujo no añadirán impuestos. Revisa el tratamiento fiscal correcto antes de guardar.',
    'Nenhum perfil fiscal foi selecionado. Os rascunhos deste fluxo não adicionarão impostos. Revise o tratamento fiscal correto antes de guardar.',
  ],
  'problem.warning.collectionsLedgerExportNoRows': [
    'No hay facturas emitidas en esta vista para exportar. Revisa Facturación para comprobar si hay facturas listas.',
    'Não há faturas emitidas nesta vista para exportar. Revise Faturamento para verificar se há faturas prontas.',
  ],
  'problem.warning.collectionsLedgerExportFilteredEmpty': [
    'Ninguna factura emitida coincide con los filtros actuales, así que no hay nada que exportar. Borra los filtros o revisa Facturación.',
    'Nenhuma fatura emitida corresponde aos filtros atuais, por isso não há nada para exportar. Limpe os filtros ou revise Faturamento.',
  ],
  'problem.warning.collectionsLedgerExportMissingIssueDates': [
    'Las facturas visibles no tienen fechas de emisión, así que la exportación no puede determinar un período. Revisa esas facturas en Facturación antes de volver a intentarlo.',
    'As faturas visíveis não têm datas de emissão, por isso a exportação não consegue determinar um período. Revise essas faturas em Faturamento antes de tentar novamente.',
  ],
  'problem.remedy.createTaxProfile': ['Crear un perfil fiscal', 'Criar um perfil fiscal'],
  'problem.remedy.clearLedgerFilters': [
    'Borrar los filtros del registro',
    'Limpar os filtros do registro',
  ],
  'problem.remedy.reviewBilling': ['Revisar Facturación', 'Rever Faturamento'],
  'problem.warning.billingInvoiceNeedsSelectedStream': [
    'Un borrador de factura necesita un flujo de facturación activo para el proyecto seleccionado. Configura un flujo a continuación y vuelve a elegir Crear factura.',
    'Um rascunho de fatura precisa de um fluxo de faturação ativo para o projeto selecionado. Configure um fluxo abaixo e volte a escolher Criar fatura.',
  ],
  'problem.warning.billingInvoiceNeedsStream': [
    'Un borrador de factura necesita un flujo de facturación activo. Configura un flujo para un proyecto a continuación y vuelve a elegir Crear factura.',
    'Um rascunho de fatura precisa de um fluxo de faturação ativo. Configure um fluxo para um projeto abaixo e volte a escolher Criar fatura.',
  ],
  'Select a project before saving this offline draft. Your entries are still here.': [
    'Selecciona un proyecto antes de guardar este borrador sin conexión. Tus datos siguen aquí.',
    'Selecione um projeto antes de guardar este rascunho sem ligação. Os dados introduzidos continuam aqui.',
  ],
  'Your offline session is unavailable. Your entries are still here. Reconnect and sign in before saving.':
    [
      'Tu sesión sin conexión no está disponible. Tus datos siguen aquí. Vuelve a conectarte e inicia sesión antes de guardar.',
      'A sua sessão sem ligação não está disponível. Os dados introduzidos continuam aqui. Restabeleça a ligação e inicie sessão antes de guardar.',
    ],
  'This browser has reached its offline storage limit. Your entries are still here. Free up browser storage, then try saving again or reconnect and save online.':
    [
      'Este navegador ha alcanzado el límite de almacenamiento sin conexión. Tus datos siguen aquí. Libera espacio de almacenamiento del navegador y vuelve a intentar guardarlos, o reconéctate y guárdalos en línea.',
      'Este navegador atingiu o limite de armazenamento sem ligação. Os dados introduzidos continuam aqui. Liberte espaço de armazenamento no navegador e tente guardar novamente, ou restabeleça a ligação e salve online.',
    ],
  'Browser storage is unavailable. Your entries are still here. Enable site storage or reconnect and save online.':
    [
      'El almacenamiento del navegador no está disponible. Tus datos siguen aquí. Habilita el almacenamiento para este sitio o reconéctate y guárdalos en línea.',
      'O armazenamento do navegador não está disponível. Os dados introduzidos continuam aqui. Ative o armazenamento para este site ou restabeleça a ligação e salve online.',
    ],
  'The offline draft could not be stored on this device. Your entries are still here. Check browser storage, then try again or reconnect and save online.':
    [
      'No se pudo guardar el borrador sin conexión en este dispositivo. Tus datos siguen aquí. Comprueba el almacenamiento del navegador y vuelve a intentarlo, o reconéctate y guárdalo en línea.',
      'Não foi possível salvar o rascunho sem conexão neste dispositivo. Os dados digitados continuam aqui. Verifique o armazenamento do navegador e tente novamente, ou reconecte-se e salve com conexão.',
    ],
  'Offline drafts need your review': [
    'Los borradores sin conexión necesitan tu revisión',
    'Os rascunhos sem ligação precisam da sua revisão',
  ],
  'Check saved records before discarding a local draft. A sync result may be uncertain or a server record may have changed.':
    [
      'Comprueba los registros guardados antes de descartar un borrador local. El resultado de la sincronización puede ser incierto o un registro del servidor puede haber cambiado.',
      'Verifique os registros guardados antes de descartar um rascunho local. O resultado da sincronização pode ser incerto ou um registro do servidor pode ter mudado.',
    ],
  'Draft needs checking': ['Hay que comprobar el borrador', 'É necessário verificar o rascunho'],
  'Check saved records before retrying this draft.': [
    'Comprueba los registros guardados antes de volver a intentar este borrador.',
    'Verifique os registros guardados antes de tentar novamente este rascunho.',
  ],
  'Draft was rejected': ['El borrador fue rechazado', 'O rascunho foi rejeitado'],
  'Server record changed': ['El registro del servidor cambió', 'O registro do servidor mudou'],
  'Check saved records': ['Comprobar registros guardados', 'Verificar registros guardados'],
  'Retry this draft after review': [
    'Reintentar este borrador después de revisarlo',
    'Tentar novamente este rascunho após a revisão',
  ],
  'Some offline drafts synced; others may also have saved. Review saved records and remaining drafts before retrying.':
    [
      'Algunos borradores sin conexión se sincronizaron; otros también podrían haberse guardado. Revisa los registros guardados y los borradores pendientes antes de volver a intentarlo.',
      'Alguns rascunhos sem ligação foram sincronizados; outros também podem ter sido guardados. Revise os registros guardados e os rascunhos pendentes antes de tentar novamente.',
    ],
  'The sync result could not be confirmed. Offline drafts remain on this device. Check saved records before retrying.':
    [
      'No se pudo confirmar el resultado de la sincronización. Los borradores sin conexión siguen en este dispositivo. Comprueba los registros guardados antes de volver a intentarlo.',
      'Não foi possível confirmar o resultado da sincronização. Os rascunhos sem ligação continuam neste dispositivo. Verifique os registros guardados antes de tentar novamente.',
    ],
  'Some offline drafts synced, but your session ended. Sign in again and review saved records and remaining drafts before retrying.':
    [
      'Algunos borradores sin conexión se sincronizaron, pero tu sesión terminó. Vuelve a iniciar sesión y revisa los registros guardados y los borradores pendientes antes de volver a intentarlo.',
      'Alguns rascunhos sem ligação foram sincronizados, mas a sua sessão terminou. Inicie sessão novamente e revise os registros guardados e os rascunhos pendentes antes de tentar novamente.',
    ],
  'Your session ended. Offline drafts remain on this device. Sign in again and review saved records before retrying.':
    [
      'Tu sesión terminó. Los borradores sin conexión siguen en este dispositivo. Vuelve a iniciar sesión y revisa los registros guardados antes de volver a intentarlo.',
      'A sua sessão terminou. Os rascunhos sem ligação continuam neste dispositivo. Inicie sessão novamente e revise os registros guardados antes de tentar novamente.',
    ],
  'Some offline drafts synced; the sync service is unavailable for others. Review saved records and remaining drafts, then try again later.':
    [
      'Algunos borradores sin conexión se sincronizaron; el servicio de sincronización no está disponible para los demás. Revisa los registros guardados y los borradores pendientes; inténtalo más tarde.',
      'Alguns rascunhos sem ligação foram sincronizados; o serviço de sincronização está indisponível para os restantes. Revise os registros guardados e os rascunhos pendentes; tente novamente mais tarde.',
    ],
  'The sync service is unavailable. Offline drafts remain on this device. Check saved records, then try again later.':
    [
      'El servicio de sincronización no está disponible. Los borradores sin conexión siguen en este dispositivo. Comprueba los registros guardados e inténtalo más tarde.',
      'O serviço de sincronização está indisponível. Os rascunhos sem ligação continuam neste dispositivo. Verifique os registros guardados e tente novamente mais tarde.',
    ],
  'Some offline drafts synced; another draft or receipt needs review. Check saved records and the remaining draft before retrying.':
    [
      'Algunos borradores sin conexión se sincronizaron; otro borrador o recibo necesita revisión. Comprueba los registros guardados y el borrador pendiente antes de volver a intentarlo.',
      'Alguns rascunhos sem ligação foram sincronizados; outro rascunho ou recibo precisa de revisão. Verifique os registros guardados e o rascunho pendente antes de tentar novamente.',
    ],
  'An offline draft or receipt could not be prepared. Review the draft and receipt on this device before retrying.':
    [
      'No se pudo preparar un borrador o recibo sin conexión. Revisa el borrador y el recibo en este dispositivo antes de volver a intentarlo.',
      'Não foi possível preparar um rascunho ou recibo sem ligação. Revise o rascunho e o recibo neste dispositivo antes de tentar novamente.',
    ],
  'Some offline drafts synced; others could not. Review saved records and remaining drafts before retrying.':
    [
      'Algunos borradores sin conexión se sincronizaron; otros no. Revisa los registros guardados y los borradores pendientes antes de volver a intentarlo.',
      'Alguns rascunhos sem ligação foram sincronizados; outros não. Revise os registros guardados e os rascunhos pendentes antes de tentar novamente.',
    ],
  'Offline drafts could not sync. Review saved records and remaining drafts before retrying.': [
    'No se pudieron sincronizar los borradores sin conexión. Revisa los registros guardados y los borradores pendientes antes de volver a intentarlo.',
    'Não foi possível sincronizar os rascunhos sem ligação. Revise os registros guardados e os rascunhos pendentes antes de tentar novamente.',
  ],
  'Server records changed while offline. Review conflicts, saved records, and remaining drafts before retrying.':
    [
      'Los registros del servidor cambiaron mientras estabas sin conexión. Revisa los conflictos, los registros guardados y los borradores pendientes antes de volver a intentarlo.',
      'Os registros do servidor mudaram enquanto estava sem ligação. Revise os conflitos, os registros guardados e os rascunhos pendentes antes de tentar novamente.',
    ],
  'Some offline drafts were rejected and remain on this device. Review each draft and current record before retrying.':
    [
      'Algunos borradores sin conexión fueron rechazados y siguen en este dispositivo. Revisa cada borrador y el registro actual antes de volver a intentarlo.',
      'Alguns rascunhos sem ligação foram rejeitados e continuam neste dispositivo. Revise cada rascunho e o registro atual antes de tentar novamente.',
    ],
  'Offline drafts synced.': [
    'Los borradores sin conexión se sincronizaron.',
    'Os rascunhos sem ligação foram sincronizados.',
  ],
  'Offline sync could not finish. Review saved drafts before retrying.': [
    'No se pudo completar la sincronización sin conexión. Revisa los borradores guardados antes de volver a intentarlo.',
    'Não foi possível concluir a sincronização sem ligação. Revise os rascunhos guardados antes de tentar novamente.',
  ],
  'problem.warning.expenseTimeLinkReview': [
    'Este gasto quedará vinculado al registro de horas seleccionado en su historial de revisión. Comprueba que el registro y la fecha del gasto corresponden al mismo trabajo antes de guardar.',
    'Esta despesa ficará vinculada ao registro de horas selecionado no histórico de análise. Confirme que o registro e a data da despesa se referem ao mesmo trabalho antes de salvar.',
  ],
  'problem.remedy.reviewSelectedTimeEntry': [
    'Revisa el registro de horas seleccionado y la fecha del gasto.',
    'Revise o registro de horas selecionado e a data da despesa.',
  ],
  // Expense updates cannot add or replace a receipt; never promise upload after draft creation.
  'problem.warning.expenseDraftReceiptMissing': [
    'Puede que se necesite un recibo antes de aprobar este gasto. Si tienes uno, adjunta una imagen o un PDF antes de guardar. Puedes guardar este borrador sin recibo.',
    'Pode ser necessário um recibo antes da aprovação desta despesa. Se tiver um, anexe uma imagem ou PDF antes de salvar. Você pode salvar este rascunho sem recibo.',
  ],
  'problem.remedy.attachReceiptOrSaveDraft': [
    'Adjunta un recibo antes de guardar si lo tienes.',
    'Anexe um recibo antes de salvar, se tiver um.',
  ],
  'problem.crew.dayProjectUnavailableOwner': [
    'Este proyecto ya no está disponible para el trabajo del equipo. Elige un proyecto disponible o revisa su estado actual.',
    'Este projeto já não está disponível para o trabalho da equipe. Escolha um projeto disponível ou revise o seu estado atual.',
  ],
  'problem.crew.dayProjectUnavailableChief': [
    'Tu acceso al equipo de este proyecto ha cambiado, o el proyecto ya no está disponible para ese trabajo. Elige un proyecto disponible o contacta con el propietario.',
    'O seu acesso à equipe deste projeto mudou, ou o projeto já não está disponível para esse trabalho. Escolha um projeto disponível ou entre em contato com o responsável pelo projeto.',
  ],
  'problem.crew.dayProjectRequiredOwner': [
    'No hay ningún proyecto disponible para el trabajo del equipo. Revisa el estado y las asignaciones del proyecto antes de designar un jefe de equipo.',
    'Não há projetos disponíveis para o trabalho da equipe. Revise o estado e as atribuições do projeto antes de designar um chefe de equipe.',
  ],
  'problem.crew.dayProjectRequiredChief': [
    'No hay ninguna delegación activa del equipo disponible. Contacta con el propietario del proyecto para revisar tu acceso.',
    'Não existe nenhuma delegação ativa da equipe disponível. Entre em contato com o responsável pelo projeto para rever o seu acesso.',
  ],
  'problem.crew.dayProjectSelectionRequired': [
    'Elige un proyecto disponible para ver el trabajo del equipo.',
    'Escolha um projeto disponível para ver o trabalho da equipe.',
  ],
  'problem.crew.dayDateInvalid': [
    'Introduce una fecha de trabajo real en formato AAAA-MM-DD para ver las horas del equipo.',
    'Informe uma data de trabalho válida no formato AAAA-MM-DD para ver as horas da equipe.',
  ],
  'problem.crew.dayOutsideAssignment': [
    'No tienes asignación en este proyecto para la fecha de trabajo seleccionada. Elige una fecha dentro de tu asignación o pide al propietario del proyecto que la revise.',
    'Você não está atribuído a este projeto na data de trabalho selecionada. Escolha uma data dentro da sua atribuição ou peça ao responsável pelo projeto para a rever.',
  ],
  'problem.crew.dayProjectDuplicate': [
    'El filtro de proyecto se ha enviado más de una vez. Conserva una sola selección de proyecto.',
    'O filtro de projeto foi enviado mais de uma vez. Mantenha apenas uma seleção de projeto.',
  ],
  'problem.crew.dayDateDuplicate': [
    'La fecha de trabajo se ha enviado más de una vez. Conserva una sola fecha.',
    'A data de trabalho foi enviada mais de uma vez. Mantenha apenas uma data.',
  ],
  'problem.crew.dayFilterNotApplied': [
    'No se han cargado registros ni repartos del equipo para estos filtros. Corrige los campos y vuelve a intentarlo.',
    'Não foram carregados registros nem repartições da equipe para estes filtros. Corrija os campos e tente novamente.',
  ],
  'problem.crew.dayProjectUnavailableOption': [
    'Proyecto seleccionado anteriormente (no disponible)',
    'Projeto selecionado anteriormente (indisponível)',
  ],
  'problem.invoiceDraftPreview.signInRequired': [
    'Inicia sesión de nuevo antes de descargar la vista previa de esta factura.',
    'Entre novamente antes de baixar a prévia desta fatura.',
  ],
  'problem.invoiceDraftPreview.sessionExpired': [
    'Tu sesión terminó. Inicia sesión de nuevo y vuelve a intentar la vista previa.',
    'Sua sessão terminou. Entre novamente e tente baixar a prévia outra vez.',
  ],
  'problem.invoiceDraftPreview.accountDisabled': [
    'Tu cuenta ya no está activa. Contacta con una persona propietaria para recuperar el acceso.',
    'Sua conta não está mais ativa. Entre em contato com uma pessoa proprietária para recuperar o acesso.',
  ],
  'problem.invoiceDraftPreview.accessDenied': [
    'Este rol no puede descargar vistas previas de facturas. Pide a una persona propietaria que revise tu acceso.',
    'Esta função não pode baixar prévias de faturas. Peça a uma pessoa proprietária para revisar seu acesso.',
  ],
  'problem.invoiceDraftPreview.invoiceUnavailable': [
    'Esta factura no está disponible. Vuelve a Facturación y elige una factura a la que tengas acceso.',
    'Esta fatura não está disponível. Volte para Faturamento e escolha uma fatura à qual você tenha acesso.',
  ],
  'problem.invoiceDraftPreview.stateUnavailable': [
    'Esta factura ahora está {status}. La vista previa solo está disponible mientras la factura esté en borrador o aprobada.',
    'Esta fatura agora está {status}. A prévia só está disponível enquanto a fatura estiver em rascunho ou aprovada.',
  ],
  'problem.invoiceDraftPreview.linesMissing': [
    'Este borrador no tiene líneas para la vista previa. Revisa las líneas antes de descargarlo.',
    'Este rascunho não tem itens para a prévia. Revise os itens antes de baixar.',
  ],
  'problem.invoiceDraftPreview.amountInvalid': [
    'Un importe de la factura no es válido. Revisa los importes antes de descargarla.',
    'Um valor da fatura é inválido. Revise os valores antes de baixar.',
  ],
  'problem.invoiceDraftPreview.subtotalMismatch': [
    'Las líneas de la factura ya no coinciden con su subtotal. Revisa los totales actuales del borrador antes de descargarlo.',
    'Os itens da fatura não correspondem mais ao subtotal. Revise os totais atuais do rascunho antes de baixar.',
  ],
  'problem.invoiceDraftPreview.issuerMissing': [
    'Este borrador no tiene una entidad emisora canónica para su período. Pide a una persona propietaria que revise la asignación de entidad legal.',
    'Este rascunho não tem uma entidade emissora canônica para o período. Peça a uma pessoa proprietária para revisar a atribuição da entidade legal.',
  ],
  'problem.invoiceDraftPreview.issuerNotEffective': [
    'La entidad emisora no está vigente para este proyecto y período. Pide a una persona propietaria que revise las fechas de asignación.',
    'A entidade emissora não está vigente para este projeto e período. Peça a uma pessoa proprietária para revisar as datas da atribuição.',
  ],
  'problem.invoiceDraftPreview.currencyMismatch': [
    'La moneda de la entidad emisora difiere de la de esta factura. Pide a una persona propietaria que revise la configuración de facturación.',
    'A moeda da entidade emissora é diferente da moeda desta fatura. Peça a uma pessoa proprietária para revisar a configuração de faturamento.',
  ],
  'problem.invoiceDraftPreview.unavailable': [
    'No pudimos preparar la vista previa del borrador. No se modificó nada; vuelve a intentarlo. Referencia: {correlationId}.',
    'Não foi possível preparar a prévia do rascunho. Nada foi alterado; tente novamente. Referência: {correlationId}.',
  ],
  'problem.invoiceDraftPreview.networkUnavailable': [
    'No se pudo confirmar la descarga de la vista previa. No se modificó nada; vuelve a intentarla.',
    'Não foi possível confirmar o download da prévia. Nada foi alterado; tente novamente.',
  ],
  'problem.invoiceDraftPreview.reviewInvoice': [
    'Revisar los detalles de la factura',
    'Revisar os detalhes da fatura',
  ],
  'problem.invoiceDraftPreview.reviewBilling': ['Revisar Facturación', 'Revisar Faturamento'],
  'problem.invoiceDraftPreview.reviewLegalEntity': [
    'Revisar las entidades legales',
    'Revisar as entidades legais',
  ],
  'problem.invoiceDraftPreview.retryPreview': [
    'Volver a intentar la vista previa',
    'Tentar baixar a prévia novamente',
  ],
  'problem.collectionsLedgerExport.signInRequired': [
    'Inicia sesión antes de descargar el registro de cobros.',
    'Entre antes de baixar o registro de cobranças.',
  ],
  'problem.collectionsLedgerExport.sessionExpired': [
    'Tu sesión terminó. Inicia sesión de nuevo y vuelve a intentar la descarga.',
    'Sua sessão terminou. Entre novamente e tente baixar o arquivo outra vez.',
  ],
  'problem.collectionsLedgerExport.accountDisabled': [
    'Tu cuenta ya no está activa. Contacta con una persona propietaria para recuperar el acceso.',
    'Sua conta não está mais ativa. Entre em contato com uma pessoa proprietária para recuperar o acesso.',
  ],
  'problem.collectionsLedgerExport.accessDenied': [
    'Solo una persona propietaria o administradora de Finanzas puede descargar este registro. Contacta con una persona propietaria para revisar el acceso.',
    'Somente uma pessoa proprietária ou administradora de Finanças pode baixar este registro. Entre em contato com uma pessoa proprietária para revisar o acesso.',
  ],
  'problem.collectionsLedgerExport.formatInvalid': [
    'Elige CSV o Excel para descargar el registro.',
    'Escolha CSV ou Excel para baixar o registro.',
  ],
  'problem.collectionsLedgerExport.periodIncomplete': [
    'Introduce una fecha de inicio y una de fin para el período del registro.',
    'Informe uma data de início e uma de fim para o período do registro.',
  ],
  'problem.collectionsLedgerExport.periodDateInvalid': [
    'Introduce fechas reales del calendario para el período del registro.',
    'Informe datas válidas do calendário para o período do registro.',
  ],
  'problem.collectionsLedgerExport.periodRangeReversed': [
    'La fecha de fin es anterior a la de inicio. Elige una fecha de fin igual o posterior.',
    'A data de fim é anterior à de início. Escolha uma data de fim igual ou posterior.',
  ],
  'problem.collectionsLedgerExport.filterDuplicate': [
    'Un filtro del registro aparece más de una vez. Deja un solo valor por filtro.',
    'Um filtro do registro foi informado mais de uma vez. Mantenha um valor por filtro.',
  ],
  'problem.collectionsLedgerExport.filterTooLong': [
    'Un filtro del registro es demasiado largo. Acorta el campo señalado y vuelve a intentarlo.',
    'Um filtro do registro é longo demais. Reduza o campo destacado e tente novamente.',
  ],
  'problem.collectionsLedgerExport.reportInvalid': [
    'Elige un informe de cobros de la lista.',
    'Escolha um relatório de cobranças da lista.',
  ],
  'problem.collectionsLedgerExport.reportCsvOnly': [
    'Este informe de cobros solo se puede descargar en CSV. Elige CSV y vuelve a intentarlo.',
    'Este relatório de cobranças só pode ser baixado em CSV. Escolha CSV e tente novamente.',
  ],
  'problem.collectionsLedgerExport.currencyInvalid': [
    'Elige USD, EUR o BRL para el filtro de moneda.',
    'Escolha USD, EUR ou BRL para o filtro de moeda.',
  ],
  'problem.collectionsLedgerExport.agingInvalid': [
    'Elige un intervalo de antigüedad de la lista.',
    'Escolha uma faixa de vencimento da lista.',
  ],
  'problem.collectionsLedgerExport.unavailable': [
    'No pudimos preparar la descarga del registro. No se modificó ningún registro; vuelve a intentarlo. Referencia: {correlationId}.',
    'Não foi possível preparar o download do registro. Nenhum registro foi alterado; tente novamente. Referência: {correlationId}.',
  ],
  'problem.collectionsLedgerExport.networkUnavailable': [
    'Se interrumpió la conexión de descarga del registro. No se modificó ningún registro. Comprueba la conexión y vuelve a intentarlo.',
    'A conexão do download do registro foi interrompida. Nenhum registro foi alterado. Verifique a conexão e tente novamente.',
  ],
  'problem.collectionsLedgerExport.reviewFilters': [
    'Revisar los filtros del registro',
    'Revisar os filtros do registro',
  ],
  'problem.collectionsLedgerExport.retryDownload': [
    'Volver a intentar la descarga',
    'Tentar baixar novamente',
  ],
  'problem.projectFinanceExport.signInRequired': [
    'Inicia sesión de nuevo antes de descargar la exportación financiera de este proyecto.',
    'Entre novamente antes de baixar a exportação financeira deste projeto.',
  ],
  'problem.projectFinanceExport.sessionExpired': [
    'Tu sesión terminó. Inicia sesión de nuevo y vuelve a intentar la descarga.',
    'Sua sessão terminou. Entre novamente e tente baixar novamente.',
  ],
  'problem.projectFinanceExport.accountDisabled': [
    'Tu cuenta ya no está activa. Contacta con una persona propietaria para recuperar el acceso.',
    'Sua conta não está mais ativa. Entre em contato com uma pessoa proprietária para recuperar o acesso.',
  ],
  'problem.projectFinanceExport.financeRoleRequired': [
    'Solo una persona propietaria, administradora de Finanzas o auditora puede descargar la exportación financiera de este proyecto.',
    'Somente uma pessoa proprietária, administradora de Finanças ou auditora pode baixar a exportação financeira deste projeto.',
  ],
  'problem.projectFinanceExport.projectAccessChanged': [
    'Ya no puedes descargar los datos financieros de este proyecto. Pide a una persona propietaria que revise tu acceso.',
    'Você não pode mais baixar os dados financeiros deste projeto. Peça a uma pessoa proprietária para revisar seu acesso.',
  ],
  'problem.projectFinanceExport.periodDateDuplicate': [
    'Una fecha del período financiero aparece más de una vez. Deja una fecha de inicio y una de fin.',
    'Uma data do período financeiro foi informada mais de uma vez. Mantenha uma data de início e uma de fim.',
  ],
  'problem.projectFinanceExport.periodDateIncomplete': [
    'Introduce una fecha de inicio y una de fin para esta exportación financiera.',
    'Informe uma data de início e uma de fim para esta exportação financeira.',
  ],
  'problem.projectFinanceExport.periodDateInvalid': [
    'Introduce fechas reales del calendario para esta exportación financiera.',
    'Informe datas válidas do calendário para esta exportação financeira.',
  ],
  'problem.projectFinanceExport.periodRangeReversed': [
    'La fecha de fin de la exportación financiera es anterior a la de inicio. Elige una fecha de fin posterior.',
    'A data de fim da exportação financeira é anterior à de início. Escolha uma data de fim posterior.',
  ],
  'problem.projectFinanceExport.unavailable': [
    'No pudimos preparar la exportación financiera. No se guardó nada; vuelve a intentar la descarga. Referencia: {correlationId}.',
    'Não foi possível preparar a exportação financeira. Nada foi salvo; tente baixar novamente. Referência: {correlationId}.',
  ],
  'problem.projectFinanceExport.networkUnavailable': [
    'No se pudo confirmar la descarga. Comprueba la conexión y vuelve a intentar la exportación financiera.',
    'Não foi possível confirmar o download. Verifique a conexão e tente baixar a exportação financeira novamente.',
  ],
  'problem.projectFinanceExport.reviewPeriod': [
    'Revisar el período financiero',
    'Revisar o período financeiro',
  ],
  'problem.projectFinanceExport.retry': [
    'Volver a intentar la exportación financiera',
    'Tentar baixar a exportação financeira novamente',
  ],
  'problem.projectCalculation.periodDateInvalid': [
    'Introduce fechas de inicio y fin válidas para el período de cálculo de este proyecto.',
    'Informe datas de início e fim válidas para o período de cálculo deste projeto.',
  ],
  'problem.projectCalculation.periodRangeReversed': [
    'La fecha de fin del período es anterior a la de inicio. Elige una fecha de fin igual o posterior a la de inicio.',
    'A data de fim do período é anterior à de início. Escolha uma data de fim igual ou posterior à de início.',
  ],
  'problem.projectCalculation.periodDateDuplicate': [
    'Una fecha del período de cálculo aparece más de una vez. Deja una fecha de inicio y una de fin.',
    'Uma data do período de cálculo foi informada mais de uma vez. Mantenha uma data de início e uma de fim.',
  ],
  'problem.projectCalculation.periodNotApplied': [
    'El cálculo no estará disponible hasta que corrijas estas fechas.',
    'O cálculo ficará indisponível até que você corrija essas datas.',
  ],
  'problem.projectCalculation.periodFilter': ['Período de cálculo', 'Período de cálculo'],
  'problem.projectCalculation.reviewPeriod': [
    'Revisar el período de cálculo',
    'Revisar o período de cálculo',
  ],
  'problem.reports.reviewPeriodDateInvalid': [
    'Introduce fechas de inicio y fin reales para el período de revisión.',
    'Informe datas de início e fim válidas para o período de revisão.',
  ],
  'problem.reports.reviewPeriodDateDuplicate': [
    'Una fecha del período de revisión aparece más de una vez. Deja una fecha de inicio y una de fin.',
    'Uma data do período de revisão foi informada mais de uma vez. Mantenha uma data de início e uma de fim.',
  ],
  'problem.reports.reviewPeriodRangeReversed': [
    'La fecha de fin es anterior a la de inicio. Elige una fecha de fin igual o posterior a la de inicio.',
    'A data de fim é anterior à de início. Escolha uma data de fim igual ou posterior à de início.',
  ],
  'problem.reports.reviewProjectUnavailable': [
    'El proyecto seleccionado ya no está disponible para revisión. Elige uno de la lista actual.',
    'O projeto selecionado não está mais disponível para revisão. Escolha um da lista atual.',
  ],
  'problem.reports.reviewProjectDuplicate': [
    'El filtro de proyecto aparece más de una vez. Deja una sola selección y revisa el período.',
    'O filtro de projeto foi informado mais de uma vez. Mantenha uma seleção e revise o período.',
  ],
  'problem.reports.reviewProjectRequired': [
    'Selecciona un proyecto de la lista actual antes de cargar su período de revisión.',
    'Selecione um projeto da lista atual antes de carregar o período de revisão.',
  ],
  'problem.reports.reviewFilterNotApplied': [
    'La cola de informes no se ha cargado. Corrige estos filtros para verla.',
    'A fila de relatórios não foi carregada. Corrija esses filtros para vê-la.',
  ],
  'problem.expenseExport.signInRequired': [
    'Inicia sesión de nuevo antes de descargar los gastos.',
    'Entre novamente antes de baixar as despesas.',
  ],
  'problem.expenseExport.sessionExpired': [
    'Tu sesión terminó. Inicia sesión de nuevo y vuelve a intentar la descarga.',
    'Sua sessão terminou. Entre novamente e tente baixar o arquivo outra vez.',
  ],
  'problem.expenseExport.accountDisabled': [
    'Tu cuenta ya no está activa. Contacta con una persona propietaria para recuperar el acceso.',
    'Sua conta não está mais ativa. Entre em contato com uma pessoa proprietária para recuperar o acesso.',
  ],
  'problem.expenseExport.workerScopeDenied': [
    'Solo puedes exportar tus propios gastos. Selecciona tus registros y vuelve a intentarlo.',
    'Você só pode exportar suas próprias despesas. Selecione seus registros e tente novamente.',
  ],
  'problem.expenseExport.accessDenied': [
    'No puedes descargar estos gastos. Revisa tu acceso con una persona propietaria.',
    'Você não pode baixar estas despesas. Revise seu acesso com uma pessoa proprietária.',
  ],
  'problem.expenseExport.reimbursementScopeDenied': [
    'Este rol no puede filtrar gastos por estado de reembolso. Quita ese filtro y vuelve a intentarlo.',
    'Esta função não pode filtrar despesas pelo status de reembolso. Remova o filtro e tente novamente.',
  ],
  'problem.expenseExport.dateInvalid': [
    'Introduce fechas de inicio y fin reales antes de descargar los gastos.',
    'Informe datas de início e fim válidas antes de baixar as despesas.',
  ],
  'problem.expenseExport.dateOrderInvalid': [
    'La fecha de fin es anterior a la de inicio. Elige una fecha de fin igual o posterior a la de inicio.',
    'A data de fim é anterior à de início. Escolha uma data de fim igual ou posterior à de início.',
  ],
  'problem.expenseExport.formatInvalid': [
    'Elige PDF, Excel o CSV para esta descarga.',
    'Escolha PDF, Excel ou CSV para este download.',
  ],
  'problem.expenseExport.receiptInvalid': [
    'Elige un filtro de comprobantes de la lista.',
    'Escolha um filtro de comprovantes da lista.',
  ],
  'problem.expenseExport.filterTooLong': [
    'Un filtro supera los 500 caracteres. Acórtalo y vuelve a intentarlo.',
    'Um filtro excede 500 caracteres. Reduza-o e tente novamente.',
  ],
  'problem.expenseExport.filterDuplicate': [
    'Un filtro de descarga aparece más de una vez. Deja un solo valor por filtro y vuelve a intentarlo.',
    'Um filtro do download foi informado mais de uma vez. Mantenha um valor por filtro e tente novamente.',
  ],
  'problem.expenseExport.currencyInvalid': [
    'Elige USD, EUR o BRL para el filtro de moneda.',
    'Escolha USD, EUR ou BRL para o filtro de moeda.',
  ],
  'problem.expenseExport.statusInvalid': [
    'Elige un estado de gasto de la lista.',
    'Escolha um status de despesa da lista.',
  ],
  'problem.expenseExport.reimbursementInvalid': [
    'Elige un estado de reembolso admitido.',
    'Escolha um status de reembolso aceito.',
  ],
  'problem.expenseExport.unavailable': [
    'No pudimos preparar la exportación. No se guardó nada; vuelve a intentar la descarga. Referencia: {correlationId}.',
    'Não foi possível preparar a exportação. Nada foi salvo; tente baixar novamente. Referência: {correlationId}.',
  ],
  'problem.expenseExport.networkUnavailable': [
    'Se interrumpió la conexión de descarga. No se modificó ningún gasto. Comprueba la conexión y vuelve a intentar la descarga.',
    'A conexão do download foi interrompida. Nenhuma despesa foi alterada. Verifique a conexão e tente baixar novamente.',
  ],
  'problem.expenseExport.retryDownload': [
    'Volver a intentar la descarga',
    'Tentar baixar novamente',
  ],
  'problem.expenseExport.reviewFilters': [
    'Revisar los filtros de exportación',
    'Revisar os filtros da exportação',
  ],
  'problem.expenseExport.reviewOwnExpenses': [
    'Revisar tus propios gastos',
    'Revisar suas próprias despesas',
  ],
  'problem.reportAttachment.signInRequired': [
    'Tu sesión terminó. Vuelve a iniciar sesión y revisa los adjuntos actuales antes de continuar.',
    'Sua sessão terminou. Entre novamente e revise os anexos atuais antes de continuar.',
  ],
  'problem.remedy.contactAccessOwner': [
    'Contactar con una persona propietaria para revisar el acceso',
    'Entrar em contato com uma pessoa proprietária para revisar o acesso',
  ],
  'problem.document.duplicateContent': [
    'Ya hay un archivo con el mismo contenido. No se guardó otro documento. Revisa los documentos a los que tienes acceso antes de elegir otro archivo.',
    'Já existe um arquivo com o mesmo conteúdo. Nenhum novo documento foi salvo. Revise os documentos aos quais você tem acesso antes de escolher outro arquivo.',
  ],
  'problem.expense.receiptAlreadyAttached': [
    'Este recibo ya está adjunto a tu gasto del {spentOn} ({expense}). No se guardó otro gasto. Abre ese gasto o elige otra foto.',
    'Este recibo já está anexado à sua despesa de {spentOn} ({expense}). Nenhuma nova despesa foi salva. Abra essa despesa ou escolha outra foto.',
  ],
  'problem.expense.receiptDuplicateContent': [
    'Este recibo coincide con contenido privado ya guardado. No se guardó otro gasto. Revisa los gastos a los que tienes acceso o contacta con la persona responsable del proyecto.',
    'Este recibo corresponde a conteúdo privado já salvo. Nenhuma nova despesa foi salva. Revise as despesas às quais você tem acesso ou entre em contato com a pessoa responsável pelo projeto.',
  ],
  'problem.expenseLookup.signInRequired': [
    'Tu sesión terminó. Inicia sesión de nuevo para cargar las opciones de gastos.',
    'Sua sessão terminou. Entre novamente para carregar as opções de despesas.',
  ],
  'problem.expenseLookup.accountDisabled': [
    'Tu cuenta ya no está activa. Contacta con una persona propietaria antes de usar las opciones de gastos.',
    'Sua conta não está mais ativa. Entre em contato com uma pessoa proprietária antes de usar as opções de despesas.',
  ],
  'problem.expenseLookup.descriptionFiltersInvalid': [
    'Elige un proyecto, trabajador y fecha válidos para cargar la descripción sugerida.',
    'Escolha um projeto, colaborador e data válidos para carregar a descrição sugerida.',
  ],
  'problem.expenseLookup.timeFiltersInvalid': [
    'Elige un proyecto y una fecha válidos para cargar las horas relacionadas.',
    'Escolha um projeto e uma data válidos para carregar os registros de horas relacionados.',
  ],
  'problem.expenseLookup.crewFiltersInvalid': [
    'Elige un proyecto y una fecha válidos para cargar el equipo.',
    'Escolha um projeto e uma data válidos para carregar a equipe.',
  ],
  'problem.expenseLookup.descriptionScopeDenied': [
    'El trabajador elegido no tiene una asignación activa o acceso permitido para este proyecto y fecha. Revisa la selección o contacta con una persona propietaria.',
    'O colaborador escolhido não tem atribuição ativa ou acesso permitido para este projeto e data. Revise a seleção ou entre em contato com uma pessoa proprietária.',
  ],
  'problem.expenseLookup.timeScopeDenied': [
    'Las horas relacionadas no están disponibles para este proyecto, fecha o acceso actual. Revisa la selección o contacta con una persona propietaria.',
    'Os registros de horas relacionados não estão disponíveis para este projeto, data ou acesso atual. Revise a seleção ou entre em contato com uma pessoa proprietária.',
  ],
  'problem.expenseLookup.crewScopeDenied': [
    'El equipo no está disponible para este proyecto, fecha o acceso actual. Revisa la selección o contacta con una persona propietaria.',
    'A equipe não está disponível para este projeto, data ou acesso atual. Revise a seleção ou entre em contato com uma pessoa proprietária.',
  ],
  'problem.expenseLookup.unavailable': [
    'No se pudieron cargar las opciones de gastos. Inténtalo de nuevo; si el problema continúa, facilita la referencia al equipo de soporte.',
    'Não foi possível carregar as opções de despesas. Tente novamente; se o problema continuar, informe a referência ao suporte.',
  ],
  'problem.expenseLookup.reviewExpenseForm': [
    'Revisar el formulario de gastos',
    'Revisar o formulário de despesas',
  ],
  'problem.expenseLookup.retryOptions': [
    'Volver a cargar las opciones',
    'Carregar as opções novamente',
  ],
  'problem.expenseLookup.enterDescriptionManually': [
    'No se pudo cargar la descripción sugerida. Escribe una descripción antes de guardar.',
    'Não foi possível carregar a descrição sugerida. Digite uma descrição antes de salvar.',
  ],
  'problem.expenseLookup.selectedCrewUnverified': [
    'Integrante del equipo seleccionado (disponibilidad sin verificar)',
    'Integrante da equipe selecionado (disponibilidade não verificada)',
  ],
  'problem.expenseLookup.selectedTimeUnverified': [
    'Horas seleccionadas (disponibilidad sin verificar)',
    'Horas selecionadas (disponibilidade não verificada)',
  ],
  'problem.expenseLookup.originalTimeDateMismatch': [
    'Las horas enlazadas pertenecen a la fecha anterior. Elige horas de la nueva fecha o elimina el enlace antes de guardar.',
    'As horas vinculadas pertencem à data anterior. Escolha horas da nova data ou remova o vínculo antes de salvar.',
  ],
  'problem.mfa.signInRequired': [
    'Tu sesión terminó. Inicia sesión de nuevo y revisa el estado de MFA antes de cambiarlo.',
    'Sua sessão terminou. Entre novamente e confira o estado da MFA antes de alterá-lo.',
  ],
  'problem.mfa.actionInvalid': [
    'Elige una acción de MFA válida desde la seguridad de la cuenta.',
    'Escolha uma ação de MFA válida na segurança da conta.',
  ],
  'problem.mfa.codeInvalid': [
    'Introduce el código de seis dígitos de tu aplicación de autenticación.',
    'Digite o código de seis dígitos do aplicativo autenticador.',
  ],
  'problem.mfa.alreadyEnrolled': [
    'MFA ya está configurada para esta cuenta. Revisa su estado antes de volver a iniciar la configuración.',
    'A MFA já está configurada para esta conta. Confira o estado antes de iniciar a configuração novamente.',
  ],
  'problem.mfa.auditUnavailable': [
    'No se pudo confirmar el cambio de MFA en el registro de seguridad. Revisa el estado actual antes de intentarlo de nuevo.',
    'Não foi possível confirmar a alteração da MFA no registro de segurança. Confira o estado atual antes de tentar novamente.',
  ],
  'problem.mfa.changeStateUncertain': [
    'El cambio de MFA podría haberse aplicado y no se pudo verificar el estado anterior. Revisa el estado actual y contacta con una persona propietaria antes de intentarlo de nuevo.',
    'A alteração da MFA pode ter sido aplicada e não foi possível verificar o estado anterior. Confira o estado atual e entre em contato com uma pessoa proprietária antes de tentar novamente.',
  ],
  'problem.mfa.verificationRejected': [
    'No se aceptó el código de autenticación. Comprueba el código actual e inténtalo de nuevo.',
    'O código de autenticação não foi aceito. Confira o código atual e tente novamente.',
  ],
  'problem.mfa.requestRejected': [
    'No se aceptó la solicitud de MFA. Revisa la seguridad de la cuenta antes de intentarlo de nuevo.',
    'A solicitação de MFA não foi aceita. Revise a segurança da conta antes de tentar novamente.',
  ],
  'problem.mfa.changeConflict': [
    'La configuración de MFA cambió mientras trabajabas. Revisa el estado actual antes de intentarlo de nuevo.',
    'As configurações de MFA mudaram enquanto você trabalhava. Confira o estado atual antes de tentar novamente.',
  ],
  'problem.mfa.changeNotPermitted': [
    'Esta cuenta no puede realizar ese cambio de MFA. Contacta con una persona propietaria para obtener ayuda.',
    'Esta conta não pode fazer essa alteração de MFA. Entre em contato com uma pessoa proprietária para obter ajuda.',
  ],
  'problem.mfa.changeUnavailable': [
    'No se pudo confirmar el cambio de MFA. Revisa el estado actual antes de intentarlo de nuevo.',
    'Não foi possível confirmar a alteração da MFA. Confira o estado atual antes de tentar novamente.',
  ],
  'problem.mfa.networkOutcomeUnknown': [
    'La solicitud de MFA no devolvió un resultado fiable. Revisa el estado actual antes de intentarlo de nuevo; si no está claro, contacta con una persona propietaria.',
    'A solicitação de MFA não retornou um resultado confiável. Confira o estado atual antes de tentar novamente; se houver dúvida, entre em contato com uma pessoa proprietária.',
  ],
  'problem.time.accountInactive': [
    'Tu cuenta ya no está activa. Contacta con una persona propietaria para revisar el acceso antes de guardar horas.',
    'Sua conta não está mais ativa. Entre em contato com uma pessoa proprietária para revisar o acesso antes de salvar horas.',
  ],
  'problem.time.readOnlyRole': [
    'Tu rol de solo lectura no puede cambiar entradas de tiempo. Contacta con la persona responsable del proyecto para revisar el acceso.',
    'Sua função somente leitura não pode alterar registros de horas. Entre em contato com a pessoa responsável pelo projeto para revisar o acesso.',
  ],
  'problem.report.readOnlyRole': [
    'Tu rol de solo lectura no puede cambiar informes. Contacta con la persona responsable del proyecto para revisar el acceso.',
    'Sua função somente leitura não pode alterar relatórios. Entre em contato com a pessoa responsável pelo projeto para revisar o acesso.',
  ],
  'problem.report.recordReviewHistoryLocked': [
    'Este registro tiene historial de revisión y no se puede eliminar. Solicita una corrección auditada.',
    'Este registro tem histórico de revisão e não pode ser excluído. Solicite uma correção auditada.',
  ],
  'problem.time.recordUnavailable': [
    'Esta entrada de tiempo ya no está disponible. Revisa las entradas actuales.',
    'Este registro de horas não está mais disponível. Revise os registros atuais.',
  ],
  'problem.time.ownerEntryRequired': [
    'Solo una persona propietaria activa puede registrar horas de otro trabajador. Contacta con la persona responsable del proyecto.',
    'Somente uma pessoa proprietária ativa pode registrar horas de outro trabalhador. Entre em contato com a pessoa responsável pelo projeto.',
  ],
  'problem.time.sessionEnded': [
    'Tu sesión terminó. Vuelve a iniciar sesión y revisa la entrada de tiempo antes de guardarla.',
    'Sua sessão terminou. Entre novamente e revise o registro de horas antes de salvá-lo.',
  ],
  'problem.time.othersOwnDraft': [
    'Son horas que la persona guardó ella misma. Solo ella (o el propietario) puede cambiarlas, borrarlas o enviarlas.',
    'São horas que a própria pessoa salvou. Só ela (ou o proprietário) pode alterá-las, excluí-las ou enviá-las.',
  ],
  'problem.time.ownershipRequired': [
    'No puedes registrar horas de este trabajador. Contacta con la persona responsable del proyecto para revisar el acceso.',
    'Você não pode registrar horas deste trabalhador. Entre em contato com a pessoa responsável pelo projeto para revisar o acesso.',
  ],
  'problem.time.correctionDraftImmutable': [
    'Este borrador de corrección de tiempo forma parte del historial de auditoría y no se puede eliminar. Revisa su registro actual.',
    'Este rascunho de correção de horas faz parte do histórico de auditoria e não pode ser excluído. Revise o registro atual.',
  ],
  'problem.report.recordUnavailable': [
    'Este registro ya no está disponible. Revisa la lista actual antes de intentarlo de nuevo.',
    'Este registro não está mais disponível. Revise a lista atual antes de tentar novamente.',
  ],
  'problem.report.creatorAccessRequired': [
    'Solo quien creó el borrador o una persona propietaria puede eliminar este registro. Contacta con la persona responsable del proyecto.',
    'Somente quem criou o rascunho ou uma pessoa proprietária pode excluir este registro. Entre em contato com a pessoa responsável pelo projeto.',
  ],
  'problem.report.financiallyLinked': [
    'Este registro está bloqueado. Envía su referencia y la corrección solicitada a tu administrador designado. No crees un duplicado.',
    'Este registro está bloqueado. Envie sua referência e a correção solicitada ao administrador designado. Não crie uma duplicata.',
  ],
  'problem.report.correctionDraftImmutable': [
    'Este borrador de corrección forma parte del historial de auditoría y no se puede eliminar. Revisa su registro actual.',
    'Este rascunho de correção faz parte do histórico de auditoria e não pode ser excluído. Revise o registro atual.',
  ],
  'problem.report.technicalChangesLinked': [
    'Este informe técnico tiene cambios vinculados. Revisa esos cambios antes de eliminar el borrador.',
    'Este relatório técnico tem alterações vinculadas. Revise essas alterações antes de excluir o rascunho.',
  ],
  'problem.report.linkedTimeRecord': [
    'Esta entrada de tiempo está vinculada a otro registro. Revisa los vínculos y solicita una corrección documentada.',
    'Este registro de horas está vinculado a outro registro. Revise os vínculos e solicite uma correção documentada.',
  ],
  'problem.report.accessRequired': [
    'No puedes abrir este informe. Contacta con la persona responsable del proyecto para revisar el acceso.',
    'Você não pode abrir este relatório. Entre em contato com a pessoa responsável pelo projeto para revisar o acesso.',
  ],
  'problem.report.submissionAccessRequired': [
    'No puedes enviar este informe. Contacta con la persona responsable del proyecto para revisar el acceso.',
    'Você não pode enviar este relatório. Entre em contato com a pessoa responsável pelo projeto para revisar o acesso.',
  ],
  'problem.reportAttachment.recordUnavailable': [
    'El informe o el adjunto ya no está disponible. Revisa el informe actual antes de continuar.',
    'O relatório ou anexo não está mais disponível. Revise o relatório atual antes de continuar.',
  ],
  'problem.reportAttachment.downloadNotFound': [
    'No se encontró este adjunto del informe o no se puede abrir. Revisa los adjuntos a los que tienes acceso en el informe actual.',
    'Este anexo do relatório não foi encontrado ou não pode ser aberto. Revise os anexos aos quais você tem acesso no relatório atual.',
  ],
  'problem.reportAttachment.downloadNotReady': [
    'Este adjunto aún no está listo para descargar. Puede estar en proceso o ya no estar vinculado. Revisa su estado actual en el informe.',
    'Este anexo ainda não está pronto para baixar. Ele pode estar em processamento ou não estar mais vinculado. Revise o estado atual no relatório.',
  ],
  'problem.reportAttachment.downloadUnavailable': [
    'No se pudo verificar el adjunto para descargarlo. Revisa el informe y contacta con su responsable si aún necesitas el archivo.',
    'Não foi possível verificar o anexo para download. Revise o relatório e contate a pessoa responsável se ainda precisar do arquivo.',
  ],
  'problem.reportAttachment.downloadUnexpected': [
    'No pudimos confirmar esta descarga. Revisa el informe antes de volver a intentarlo. Referencia: {correlationId}.',
    'Não foi possível confirmar este download. Revise o relatório antes de tentar novamente. Referência: {correlationId}.',
  ],
  'problem.reportAttachment.downloadNetworkUnavailable': [
    'No se pudo acceder al adjunto. El informe no cambió. Comprueba la conexión y vuelve a intentar la descarga.',
    'Não foi possível acessar o anexo. O relatório não foi alterado. Verifique a conexão e tente baixar novamente.',
  ],
  'problem.reportAttachment.downloadInvalidResponse': [
    'No se pudo verificar la respuesta del adjunto. El informe no cambió. Revisa los adjuntos actuales antes de volver a intentarlo.',
    'Não foi possível verificar a resposta do anexo. O relatório não foi alterado. Revise os anexos atuais antes de tentar novamente.',
  ],
  'problem.reportAttachment.accessRequired': [
    'Ya no puedes cambiar los adjuntos de este informe. Contacta con la persona responsable del informe.',
    'Você não pode mais alterar os anexos deste relatório. Entre em contato com a pessoa responsável pelo relatório.',
  ],
  'problem.reportAttachment.fileInvalid': [
    'Elige un archivo PDF, ZIP, de imagen o de texto de hasta 50 MB cuyo nombre y contenido coincidan con el tipo de archivo.',
    'Escolha um arquivo PDF, ZIP, de imagem ou de texto de até 50 MB cujo nome e conteúdo correspondam ao tipo de arquivo.',
  ],
  'problem.reportAttachment.fieldsInvalid': [
    'Revisa el tipo de adjunto y los demás campos antes de cargar el archivo.',
    'Revise o tipo de anexo e os demais campos antes de enviar o arquivo.',
  ],
  'problem.reportAttachment.dailyKindRequired': [
    'Los informes diarios solo aceptan adjuntos diarios. Elige Adjunto diario.',
    'Relatórios diários aceitam apenas anexos diários. Escolha Anexo diário.',
  ],
  'problem.reportAttachment.technicalKindInvalid': [
    'Elige un tipo válido: Adjunto técnico, Copia PLC anterior o Copia PLC posterior.',
    'Escolha um tipo válido: Anexo técnico, Backup PLC anterior ou Backup PLC posterior.',
  ],
  'problem.reportAttachment.staleVersion': [
    'El informe cambió mientras se cargaba el archivo. Revisa la versión actual y vuelve a elegir el adjunto si aún hace falta.',
    'O relatório mudou durante o envio do arquivo. Revise a versão atual e selecione o anexo novamente se ainda for necessário.',
  ],
  'problem.reportAttachment.reportLocked': [
    'Este informe ya está aprobado o finalizado. Abre un borrador de corrección auditado antes de añadir adjuntos.',
    'Este relatório já foi aprovado ou finalizado. Abra um rascunho de correção auditado antes de adicionar anexos.',
  ],
  'problem.reportAttachment.predecessorChanged': [
    'El adjunto que elegiste para reemplazar cambió o ya tiene un sucesor. Revisa los adjuntos actuales y elige uno disponible.',
    'O anexo escolhido para substituição mudou ou já tem um sucessor. Revise os anexos atuais e escolha um disponível.',
  ],
  'problem.reportAttachment.duplicateContent': [
    'Ya existe un archivo con el mismo contenido. No se guardó otro adjunto. Revisa los adjuntos a los que tienes acceso o consulta con la persona responsable del informe.',
    'Já existe um arquivo com o mesmo conteúdo. Nenhum novo anexo foi salvo. Revise os anexos aos quais você tem acesso ou consulte a pessoa responsável pelo relatório.',
  ],
  'problem.reportAttachment.immutable': [
    'Este adjunto ya forma parte del historial del informe y no se puede cancelar. Usa un borrador de corrección para reemplazarlo.',
    'Este anexo já faz parte do histórico do relatório e não pode ser cancelado. Use um rascunho de correção para substituí-lo.',
  ],
  'problem.reportAttachment.changed': [
    'El adjunto cambió durante esta acción. Revisa la lista actual antes de continuar.',
    'O anexo mudou durante esta ação. Revise a lista atual antes de continuar.',
  ],
  'problem.reportAttachment.unexpected': [
    'No pudimos confirmar si se completó la acción sobre el adjunto. Revisa los adjuntos actuales antes de intentarlo de nuevo.',
    'Não foi possível confirmar se a ação no anexo foi concluída. Revise os anexos atuais antes de tentar novamente.',
  ],
  'problem.reportAttachment.uploadUncertain': [
    'Se perdió la respuesta de la carga. Comprueba los adjuntos actuales en otra pestaña antes de enviar el archivo otra vez.',
    'A resposta do envio foi perdida. Confira os anexos atuais em outra aba antes de enviar o arquivo novamente.',
  ],
  'problem.reportAttachment.cancelUncertain': [
    'Se perdió la respuesta de la cancelación. Comprueba si el adjunto sigue presente antes de volver a cancelar.',
    'A resposta do cancelamento foi perdida. Confira se o anexo ainda aparece antes de cancelar novamente.',
  ],
  'problem.reportAttachment.reviewCurrent': [
    'Revisar los adjuntos actuales en otra pestaña',
    'Verificar os anexos atuais em outra aba',
  ],
  'problem.reportAttachment.referenceLabel': ['Referencia:', 'Referência:'],
  'Attach the file again before retrying.': [
    'Adjunta el archivo de nuevo antes de intentarlo otra vez.',
    'Anexe o arquivo novamente antes de tentar outra vez.',
  ],
  'problem.access.userSelectionInvalid': [
    'La persona seleccionada ya no está disponible. Revisa el directorio del equipo antes de guardar.',
    'A pessoa selecionada não está mais disponível. Revise o diretório da equipe antes de salvar.',
  ],
  'problem.access.personSelectionRequired': [
    'Selecciona una persona antes de continuar.',
    'Selecione uma pessoa antes de continuar.',
  ],
  'problem.access.nameRequired': [
    'Introduce un nombre antes de guardar.',
    'Informe um nome antes de salvar.',
  ],
  'problem.access.emailRequired': [
    'Introduce un correo electrónico antes de guardar.',
    'Informe um endereço de e-mail antes de salvar.',
  ],
  'problem.access.roleRequired': [
    'Elige un rol antes de guardar.',
    'Escolha uma função antes de salvar.',
  ],
  'problem.access.confirmationMismatch': [
    'Escribe exactamente el correo actual para confirmar este cambio.',
    'Digite exatamente o e-mail atual para confirmar esta alteração.',
  ],
  'problem.access.roleChangeFieldsInvalid': [
    'Selecciona un usuario y un rol y confirma el correo actual antes de cambiar el acceso.',
    'Selecione um usuário e uma função e confirme o e-mail atual antes de alterar o acesso.',
  ],
  'problem.access.offboardFieldsInvalid': [
    'Selecciona un usuario y confirma el correo actual antes de quitar el acceso al portal.',
    'Selecione um usuário e confirme o e-mail atual antes de remover o acesso ao portal.',
  ],
  'problem.billing.planningDatesInvalid': [
    'Revisa la fecha prevista de emisión, la fecha de cobro y la versión del registro antes de guardar.',
    'Verifique a data prevista de emissão, a data de recebimento e a versão do registro antes de salvar.',
  ],
  'problem.billing.streamFieldsInvalid': [
    'Revisa los campos de la línea de facturación y elige un proyecto, una frecuencia, una moneda y unas fechas válidos.',
    'Verifique os campos do fluxo de faturamento e escolha projeto, frequência, moeda e datas válidos.',
  ],
  'problem.billing.streamEffectiveDateOverlap': [
    'Ya hay una línea de facturación que comienza en esta fecha o después. Revisa la línea existente y elige una fecha de vigencia posterior si corresponde.',
    'Já existe um fluxo de faturamento que começa nesta data ou depois. Revise o fluxo existente e escolha uma data de vigência posterior, se for apropriado.',
  ],
  'problem.billing.expensesRequireLaborStream': [
    'Los gastos solo pueden incluirse en una línea de facturación de mano de obra. Desactiva Incluir gastos o elige una línea de mano de obra antes de guardar.',
    'As despesas só podem ser incluídas em um fluxo de faturamento de mão de obra. Desative Incluir despesas ou escolha um fluxo de mão de obra antes de salvar.',
  ],
  'problem.billing.expenseBillingModeOverlap': [
    'La facturación conjunta de mano de obra y la facturación separada de gastos no pueden solaparse para este proyecto. Revisa la línea existente y sus fechas de vigencia antes de elegir un modo.',
    'O faturamento conjunto de mão de obra e o faturamento separado de despesas não podem se sobrepor neste projeto. Revise o fluxo existente e suas datas de vigência antes de escolher um modo.',
  ],
  'problem.billing.automaticIssuanceDisabled': [
    'La emisión y el envío automáticos de facturas están desactivados. Desactiva Emitir automáticamente y Enviar automáticamente; después revisa cada borrador antes de emitirlo o enviarlo manualmente.',
    'A emissão e o envio automáticos de faturas estão desativados. Desative Emitir automaticamente e Enviar automaticamente; depois revise cada rascunho antes de emiti-lo ou enviá-lo manualmente.',
  ],
  'problem.billing.streamApprovedInvoiceBlocksArchive': [
    'Esta línea de facturación tiene una factura aprobada. Revisa esa factura y emítela o recalcúlala antes de archivar la línea.',
    'Este fluxo de faturamento tem uma fatura aprovada. Revise essa fatura e emita-a ou recalcule-a antes de arquivar o fluxo.',
  ],
  'problem.billing.activeStreamUnavailable': [
    'Esta línea de facturación ya está archivada o dejó de estar disponible. Revisa la configuración y la lista actual de líneas antes de hacer otro cambio.',
    'Este fluxo de faturamento já foi arquivado ou não está mais disponível. Revise a configuração e a lista atual de fluxos antes de fazer outra alteração.',
  ],
  'Turn off Include expenses or choose a labor stream.': [
    'Desactiva Incluir gastos o elige una línea de mano de obra.',
    'Desative Incluir despesas ou escolha um fluxo de mão de obra.',
  ],
  'Turn off Include expenses or review the separate expense stream.': [
    'Desactiva Incluir gastos o revisa la línea separada de gastos.',
    'Desative Incluir despesas ou revise o fluxo separado de despesas.',
  ],
  'Choose a nonoverlapping effective date or review the existing stream.': [
    'Elige una fecha de vigencia que no se solape o revisa la línea existente.',
    'Escolha uma data de vigência sem sobreposição ou revise o fluxo existente.',
  ],
  'Automatic issue is unavailable.': [
    'La emisión automática no está disponible.',
    'A emissão automática não está disponível.',
  ],
  'Automatic sending is unavailable.': [
    'El envío automático no está disponible.',
    'O envio automático não está disponível.',
  ],
  'problem.billing.legalEntityFieldsInvalid': [
    'Revisa el nombre, código, dirección y moneda de la entidad legal antes de guardar.',
    'Verifique o nome, código, endereço e moeda da entidade legal antes de salvar.',
  ],
  'problem.billing.issuerCodeExists': [
    'Ya hay una entidad emisora que usa este código. Revisa las entidades emisoras existentes e introduce otro código.',
    'Já existe uma entidade emissora com este código. Revise as entidades emissoras existentes e informe outro código.',
  ],
  'problem.billing.issuerApprovedInvoiceBlocksArchive': [
    'Esta entidad emisora tiene una factura aprobada. Revísala y emítela o recalcúlala antes de decidir si archivar la entidad emisora.',
    'Esta entidade emissora tem uma fatura aprovada. Revise-a e emita-a ou recalcule-a antes de decidir se arquiva a entidade emissora.',
  ],
  'problem.billing.issuerIdentifierTooLong': [
    'El identificador fiscal o de registro debe tener 1.000 caracteres o menos. Acórtalo antes de guardar la entidad emisora.',
    'O identificador fiscal ou de registro deve ter no máximo 1.000 caracteres. Encurte-o antes de guardar a entidade emissora.',
  ],
  'problem.billing.issuerUnavailable': [
    'Esta entidad emisora ya no está activa. Revisa las entidades emisoras actuales antes de modificarla.',
    'Esta entidade emissora já não está ativa. Revise as entidades emissoras atuais antes de a alterar.',
  ],
  'problem.billing.issuerNameInvalid': [
    'Introduce un nombre de entidad emisora de entre 1 y 300 caracteres.',
    'Informe um nome de entidade emissora com 1 a 300 caracteres.',
  ],
  'problem.billing.issuerAddressInvalid': [
    'Introduce una dirección de entidad emisora de entre 1 y 2.000 caracteres.',
    'Informe uma morada de entidade emissora com 1 a 2.000 caracteres.',
  ],
  'problem.billing.numberPolicyFieldsInvalid': [
    'Revisa el prefijo y los dígitos de la factura, la fecha de vigencia y la fecha de aprobación contable.',
    'Verifique o prefixo e os dígitos da fatura, a data de vigência e a data de aprovação contábil.',
  ],
  'problem.billing.taxProfileFieldsInvalid': [
    'Revisa el nombre, la moneda, la fecha de vigencia y el tipo del componente del perfil fiscal.',
    'Verifique o nome, a moeda, a data de vigência e a alíquota do componente do perfil tributário.',
  ],
  'problem.billing.taxProfileIssuerCurrencyMismatch': [
    'La entidad emisora seleccionada usa otra moneda. Revisa la entidad emisora y elige su moneda u otra entidad adecuada antes de guardar el perfil fiscal.',
    'A entidade emissora selecionada usa outra moeda. Revise a entidade emissora e escolha a sua moeda ou outra entidade adequada antes de salvar o perfil tributário.',
  ],
  'problem.billing.packDeploymentIdentityMissing': [
    'No se puede crear el paquete contable porque falta la configuración de identidad de este entorno. Contacta con soporte para restaurarla antes de crear el paquete.',
    'Não é possível criar o pacote contábil porque falta a configuração de identidade deste ambiente. Entre em contato com o suporte para a restaurar antes de criar o pacote.',
  ],
  'problem.billing.packIssuerEffectiveDateGap': [
    'Un emisor no tiene una revisión legal vigente al final del periodo de este paquete contable. Contacta con soporte para revisar el historial fechado del emisor. Se conserva el periodo elegido; cambiar los datos actuales del emisor no repara la cobertura histórica.',
    'Um emissor não possui uma revisão legal vigente no fim do período deste pacote contábil. Contate o suporte para revisar o histórico datado do emissor. O período escolhido é mantido; alterar os dados atuais do emissor não corrige a cobertura histórica.',
  ],
  'problem.billing.packIssuerCoverageEnds': [
    'El emisor “{issuerName}” ({currency}) solo tiene datos legales hasta el {coveredUntil}, así que un paquete que termina el {periodEnd} no puede incluir sus facturas y gastos en {currency}. Elige fechas que terminen el {coveredUntil} o antes, o abre Empresa y numeración y dale a este emisor datos legales para todo el periodo (o pasa sus proyectos a un emisor activo en {currency}).',
    'O emissor “{issuerName}” ({currency}) só tem dados legais até {coveredUntil}, então um pacote que termina em {periodEnd} não pode incluir suas faturas e despesas em {currency}. Escolha datas que terminem em {coveredUntil} ou antes, ou abra Empresa e numeração e dê a este emissor dados legais para todo o período (ou mova seus projetos para um emissor ativo em {currency}).',
  ],
  'problem.billing.packExpenseNeedsProjectCurrency': [
    'El gasto de {amount} del {spentOn} (proyecto {projectNumber}) no tiene un importe verificado en {projectCurrency}, la moneda del proyecto. Abre el gasto y corrige su moneda o importe (o devuélvelo al trabajador) y vuelve a generar el paquete, o elige fechas que no incluyan el {spentOn}.',
    'A despesa de {amount} de {spentOn} (projeto {projectNumber}) não tem um valor verificado em {projectCurrency}, a moeda do projeto. Abra a despesa e corrija a moeda ou o valor (ou devolva ao trabalhador) e gere o pacote novamente, ou escolha datas que deixem de fora {spentOn}.',
  ],
  'problem.remedy.reviewIssuer': ['Abrir emisores', 'Abrir emissores'],
  'problem.remedy.openExpense': ['Abrir el gasto', 'Abrir a despesa'],
  'problem.billing.packSourceReconciliationRequired': [
    'Este paquete contable no concilia con sus fuentes financieras conservadas. Contacta con soporte para revisar las obligaciones y su historial. Se conservan las fechas elegidas; revertir un pago o cambiar registros históricos no resuelve el problema.',
    'Este pacote contábil não concilia com suas fontes financeiras preservadas. Contate o suporte para revisar as obrigações e o histórico. As datas escolhidas são mantidas; reverter um pagamento ou alterar registros históricos não resolve o problema.',
  ],
  'problem.billing.packExpenseCurrencyReviewRequired': [
    'Un gasto aprobado necesita importes verificados en la moneda del proyecto para crear este paquete contable. Abre el gasto y corrige su moneda o importe (o devuélvelo al trabajador) y vuelve a generar el paquete. Se conserva el periodo seleccionado.',
    'Uma despesa aprovada precisa de valores verificados na moeda do projeto para criar este pacote contábil. Abra a despesa e corrija a moeda ou o valor (ou devolva ao trabalhador) e gere o pacote novamente. O período selecionado é mantido.',
  ],
  'problem.remedy.contactSupport': ['Contactar con soporte', 'Contactar o suporte'],
  'problem.billing.streamSelectionRequired': [
    'Elige una línea de facturación antes de cambiarla o archivarla.',
    'Escolha um fluxo de faturamento antes de alterá-lo ou arquivá-lo.',
  ],
  'problem.billing.fixedAmountInvalid': [
    'Indica un importe fijo exacto que no sea negativo antes de guardar la línea de facturación.',
    'Informe um valor fixo exato não negativo antes de salvar o fluxo de faturamento.',
  ],
  'problem.billing.legalEntitySelectionRequired': [
    'Elige una entidad legal antes de cambiarla o archivarla.',
    'Escolha uma entidade legal antes de alterá-la ou arquivá-la.',
  ],
  'problem.billing.taxProfileSelectionRequired': [
    'Elige un perfil fiscal antes de cambiarlo o archivarlo.',
    'Escolha um perfil tributário antes de alterá-lo ou arquivá-lo.',
  ],
  'problem.billing.draftPeriodInvalid': [
    'Elige una línea de facturación y fechas de inicio y fin válidas para el borrador.',
    'Escolha um fluxo de faturamento e datas de início e fim válidas para o rascunho.',
  ],
  'problem.billing.adjustmentFieldsInvalid': [
    'Elige una factura e indica un tipo, importe y motivo válidos para el ajuste.',
    'Escolha uma fatura e informe tipo, valor e motivo válidos para o ajuste.',
  ],
  'problem.billing.invoiceSelectionInvalid': [
    'Elige una factura válida antes de continuar.',
    'Escolha uma fatura válida antes de continuar.',
  ],
  'problem.billing.paymentFieldsInvalid': [
    'Revisa el importe, la moneda, la fecha de recepción, la referencia y la clave de solicitud del pago.',
    'Verifique o valor, a moeda, a data de recebimento, a referência e a chave de solicitação do pagamento.',
  ],
  'problem.billing.reversalFieldsInvalid': [
    'Revisa el importe, la fecha de vigencia, el motivo y la clave de solicitud de la reversión.',
    'Verifique o valor, a data de vigência, o motivo e a chave de solicitação da reversão.',
  ],
  'problem.billing.readOnlyRole': [
    'Tu rol actual puede ver los registros de facturación, pero no modificarlos. Contacta con un administrador de Finanzas para revisar el acceso.',
    'Sua função atual pode ver os registros de faturamento, mas não alterá-los. Entre em contato com um administrador financeiro para revisar o acesso.',
  ],
  'problem.billing.invalidForm': [
    'No se pudo leer el formulario de facturación. Vuelve a cargar la página y envíalo de nuevo.',
    'Não foi possível ler o formulário de faturamento. Recarregue a página e envie novamente.',
  ],
  'problem.billing.amountOutOfRange': [
    'Este importe es demasiado grande para procesarlo. Revisa el libro de pagos e introduce un importe menor.',
    'Este valor é grande demais para processamento. Revise o livro de pagamentos e informe um valor menor.',
  ],
  'problem.billing.accountInactive': [
    'Tu cuenta ya no está activa. Contacta con una persona propietaria para revisar el acceso.',
    'Sua conta não está mais ativa. Entre em contato com uma pessoa proprietária para revisar o acesso.',
  ],
  'problem.billing.readinessSignInRequired': [
    'Tu sesión terminó. Inicia sesión de nuevo antes de comprobar el periodo de facturación.',
    'Sua sessão terminou. Entre novamente antes de verificar o período de faturamento.',
  ],
  'problem.billing.readinessSelectionInvalid': [
    'Elige una línea de facturación y fechas de inicio y fin válidas antes de comprobar el periodo.',
    'Escolha um fluxo de faturamento e datas de início e fim válidas antes de verificar o período.',
  ],
  'problem.billing.readinessAccountInactive': [
    'Tu cuenta ya no está activa. Contacta con una persona propietaria para revisar el acceso a facturación.',
    'Sua conta não está mais ativa. Entre em contato com uma pessoa proprietária para revisar o acesso ao faturamento.',
  ],
  'problem.billing.readinessAccessRequired': [
    'Tu rol actual no puede comprobar este periodo de facturación. Contacta con un administrador de Finanzas para revisar el acceso.',
    'Sua função atual não pode verificar este período de faturamento. Entre em contato com um administrador financeiro para revisar o acesso.',
  ],
  'problem.billing.readinessStreamUnavailable': [
    'Esta línea de facturación ya no está disponible. Revisa la configuración y elige una línea activa.',
    'Este fluxo de faturamento não está mais disponível. Revise a configuração e escolha um fluxo ativo.',
  ],
  'problem.billing.readinessOutsideEffectiveDates': [
    'Las fechas elegidas quedan fuera de la vigencia de esta línea de facturación. Revisa la configuración y el periodo.',
    'As datas escolhidas estão fora da vigência deste fluxo de faturamento. Revise a configuração e o período.',
  ],
  'problem.billing.readinessCadenceMismatch': [
    'Las fechas elegidas no coinciden con la frecuencia configurada. Elige un periodo completo para esta línea.',
    'As datas escolhidas não correspondem à frequência configurada. Escolha um período completo para este fluxo.',
  ],
  'problem.billing.readinessPeriodInvalid': [
    'El periodo elegido no es válido. Revisa las fechas de inicio y fin antes de comprobarlo de nuevo.',
    'O período escolhido não é válido. Revise as datas de início e fim antes de verificar novamente.',
  ],
  'problem.billing.readinessUnavailable': [
    'No se pudo comprobar este periodo ahora. Vuelve a comprobarlo; esta comprobación no crea ningún borrador de factura.',
    'Não foi possível verificar este período agora. Verifique novamente; esta verificação não cria um rascunho de fatura.',
  ],
  'problem.billing.closePeriodFieldsInvalid': [
    'Elige una línea de facturación y fechas válidas antes de cerrar el período.',
    'Escolha um fluxo de faturamento e datas válidas antes de fechar o período.',
  ],
  'problem.billing.voidFieldsInvalid': [
    'Elige una factura e indica un motivo y una clave de solicitud antes de anularla.',
    'Escolha uma fatura e informe motivo e chave de solicitação antes de anulá-la.',
  ],
  'problem.billing.emailChoiceRequired': [
    'Elige si se enviará el correo de la factura antes de continuar.',
    'Escolha se o e-mail da fatura será enviado antes de continuar.',
  ],
  'problem.billing.sendFieldsInvalid': [
    'Elige una factura y utiliza una clave de solicitud válida antes de marcarla como enviada.',
    'Escolha uma fatura e use uma chave de solicitação válida antes de marcá-la como enviada.',
  ],
  'problem.billing.accountingPeriodInvalid': [
    'Elige fechas de inicio y fin válidas para el paquete contable. Si dejas ambas vacías, se usa el mes completo anterior.',
    'Escolha datas de início e fim válidas para o pacote contábil. Se ambas ficarem vazias, será usado o mês completo anterior.',
  ],
  'problem.billing.accountingPeriodTooShort': [
    'Elige un período contable de al menos dos fechas de calendario.',
    'Escolha um período contábil de pelo menos duas datas do calendário.',
  ],
  'problem.accountingPack.sourceChanged': [
    'Los registros de origen cambiaron después de generar este paquete contable. Revisa los cambios y genera explícitamente una nueva versión antes de descargar los archivos del período actual.',
    'Os registros de origem mudaram após a geração deste pacote contábil. Revise as mudanças e gere explicitamente uma nova versão antes de baixar os arquivos do período atual.',
  ],
  'problem.localizedPdf.retryNotFailed': [
    'Este PDF no está en estado fallido. Actualiza su estado antes de reintentarlo.',
    'Este PDF não está com falha. Atualize o status antes de tentar novamente.',
  ],
  'problem.localizedPdf.retryNotAllowed': [
    'Este fallo del PDF no permite reintento. Revisa el registro actual y pide a un propietario autorizado que investigue antes de solicitar otro PDF.',
    'Esta falha do PDF não permite nova tentativa. Revise o registro atual e peça a um proprietário autorizado que investigue antes de solicitar outro PDF.',
  ],
  'problem.localizedPdf.retryLimitReached': [
    'Este PDF alcanzó el límite de reintentos. Pide a un propietario autorizado que revise el fallo antes de solicitar otro PDF.',
    'Este PDF atingiu o limite de tentativas. Peça a um proprietário autorizado que revise a falha antes de solicitar outro PDF.',
  ],
  'problem.localizedPdf.retryStale': [
    'El PDF cambió durante el reintento. Actualiza su estado antes de realizar otra acción.',
    'O PDF mudou durante a nova tentativa. Atualize o status antes de fazer outra ação.',
  ],
  'problem.localizedPdf.downloadPending': [
    'Este PDF aún se está preparando. Actualiza su estado y descárgalo cuando esté listo.',
    'Este PDF ainda está sendo preparado. Atualize o status e baixe quando estiver pronto.',
  ],
  'problem.localizedPdf.downloadFailed': [
    'No se pudo preparar este PDF. Actualiza su estado y reintenta solo si el registro actualizado ofrece esa opción.',
    'Não foi possível preparar este PDF. Atualize o status e tente novamente somente se o registro atualizado oferecer essa opção.',
  ],
  'problem.localizedPdf.downloadIntegrity': [
    'El PDF no superó la verificación de integridad y se bloqueó la descarga. Pide a un propietario autorizado que revise el archivo.',
    'O PDF falhou na verificação de integridade e o download foi bloqueado. Peça a um proprietário autorizado que revise o arquivo.',
  ],
  'problem.localizedPdf.downloadUnavailable': [
    'Este PDF no está disponible o tu acceso cambió. Actualiza el registro y solicita un PDF actual si tienes permiso.',
    'Este PDF não está disponível ou seu acesso mudou. Atualize o registro e solicite um PDF atual se tiver permissão.',
  ],
  'problem.localizedPdf.downloadStale': [
    'Este PDF ya no está listo para descargar. Actualiza su estado antes de intentarlo de nuevo.',
    'Este PDF não está mais pronto para baixar. Atualize o status antes de tentar novamente.',
  ],
  'problem.localizedPdf.requestInvalid': [
    'La solicitud del PDF no es válida. Revisa el documento y el idioma seleccionados e inténtalo de nuevo.',
    'A solicitação do PDF é inválida. Revise o documento e o idioma selecionados e tente novamente.',
  ],
  'problem.localizedPdf.requestChanged': [
    'El origen del PDF o los datos de la solicitud cambiaron desde que se hizo por primera vez. Revisa el registro actual antes de generarlo de nuevo.',
    'A origem do PDF ou os dados da solicitação mudaram desde o primeiro pedido. Revise o registro atual antes de gerar novamente.',
  ],
  'problem.localizedPdf.downloadNetwork': [
    'No se pudo confirmar la descarga del PDF. Comprueba su estado antes de intentarlo de nuevo.',
    'Não foi possível confirmar o download do PDF. Verifique o status antes de tentar novamente.',
  ],
  'problem.localizedPdf.retryUncertain': [
    'No se pudo confirmar si comenzó el reintento del PDF. Actualiza su estado antes de volver a intentarlo; no se iniciará otro reintento mientras el estado sea desconocido.',
    'Não foi possível confirmar se a nova tentativa do PDF começou. Atualize o status antes de tentar novamente; outra tentativa não será iniciada enquanto o status for desconhecido.',
  ],
  'problem.localizedPdf.retryStillFailed': [
    'La comprobación muestra que este PDF sigue fallido. Revisa el error actual y vuelve a intentarlo solo si la opción sigue disponible.',
    'A verificação mostra que este PDF ainda falhou. Revise o erro atual e tente novamente apenas se a opção continuar disponível.',
  ],
  'problem.localizedPdf.requestUncertain': [
    'No se pudo confirmar si comenzó la generación del PDF. Actualiza su estado antes de solicitarlo de nuevo; no se enviará otra solicitud mientras el estado sea desconocido.',
    'Não foi possível confirmar se a geração do PDF começou. Atualize o status antes de solicitar novamente; outro pedido não será enviado enquanto o status for desconhecido.',
  ],
  'problem.localizedPdf.requestStillFailed': [
    'La comprobación muestra que el PDF de este idioma sigue fallido. Revisa el error actual antes de solicitar una nueva generación.',
    'A verificação mostra que o PDF deste idioma ainda falhou. Revise o erro atual antes de solicitar uma nova geração.',
  ],
  'problem.localizedPdf.invoiceSnapshotRequired': [
    'Esta factura no tiene una copia emitida con la que generar el PDF. Revisa el estado de la factura antes de solicitarlo.',
    'Esta fatura não tem uma cópia emitida para gerar o PDF. Revise o status da fatura antes de solicitar.',
  ],
  'problem.localizedPdf.unexpected': [
    'No pudimos confirmar esta acción del PDF. Comprueba el estado actual del PDF antes de intentarlo de nuevo. Referencia: {correlationId}.',
    'Não foi possível confirmar esta ação do PDF. Verifique o status atual do PDF antes de tentar novamente. Referência: {correlationId}.',
  ],
  'problem.accountingPack.exportProcessing': [
    'La exportación {format} aún se está preparando. Comprueba el estado de este paquete contable antes de descargarla.',
    'A exportação {format} ainda está sendo preparada. Verifique o status deste pacote contábil antes de baixar.',
  ],
  'problem.accountingPack.exportFailedRetryable': [
    'La exportación {format} falló; otros formatos pueden seguir disponibles. Revisa el paquete y vuelve a intentar este formato.',
    'A exportação {format} falhou; outros formatos podem continuar disponíveis. Revise o pacote e tente novamente este formato.',
  ],
  'problem.accountingPack.exportUnavailable': [
    'La exportación {format} no está disponible. Revisa el estado del paquete contable y los registros de origen antes de intentarlo de nuevo.',
    'A exportação {format} não está disponível. Revise o status do pacote contábil e os registros de origem antes de tentar novamente.',
  ],
  'problem.accountingPack.retryNotReady': [
    'La exportación {format} no está en un estado fallido que permita reintentarla. Comprueba su estado actual.',
    'A exportação {format} não está em um estado de falha que permita uma nova tentativa. Verifique o status atual.',
  ],
  'problem.accountingPack.retryLimit': [
    'La exportación {format} alcanzó el límite de reintentos. Pide al propietario o al equipo de Finanzas que revise el paquete.',
    'A exportação {format} atingiu o limite de tentativas. Peça ao proprietário ou à equipe de Finanças que revise o pacote.',
  ],
  'problem.accountingPack.alreadyReady': [
    'La exportación {format} ya está lista. Descarga el archivo existente.',
    'A exportação {format} já está pronta. Baixe o arquivo existente.',
  ],
  'problem.accountingPack.finalImmutable': [
    'Este paquete contable es final y no se puede reintentar. Revisa el paquete final o consulta con Finanzas.',
    'Este pacote contábil é final e não pode ser tentado novamente. Revise o pacote final ou consulte a equipe de Finanças.',
  ],
  'problem.accountingPack.signInRequired': [
    'Inicia sesión para revisar este paquete contable.',
    'Entre na sua conta para revisar este pacote contábil.',
  ],
  'problem.accountingPack.notFound': [
    'Este paquete contable no está disponible.',
    'Este pacote contábil não está disponível.',
  ],
  'problem.accountingPack.retryKeyInvalid': [
    'No se pudo identificar esta solicitud de reintento de forma segura. Revisa el estado del paquete contable antes de volver a intentarlo.',
    'Não foi possível identificar esta solicitação de nova tentativa com segurança. Revise o status do pacote contábil antes de tentar novamente.',
  ],
  'problem.accountingPack.exportServiceUnavailable': [
    'No pudimos verificar si el archivo {format} está disponible. Revisa el estado de este paquete contable antes de volver a intentarlo. Referencia: {correlationId}.',
    'Não foi possível verificar se o arquivo {format} está disponível. Revise o status deste pacote contábil antes de tentar novamente. Referência: {correlationId}.',
  ],
  'problem.accountingPack.retryServiceUnavailable': [
    'No se envió el reintento porque el acceso al paquete contable no está disponible temporalmente. Revisa los paquetes a los que puedes acceder antes de volver a intentarlo. Referencia: {correlationId}.',
    'A nova tentativa não foi enviada porque o acesso ao pacote contábil está temporariamente indisponível. Revise os pacotes a que tem acesso antes de tentar novamente. Referência: {correlationId}.',
  ],
  'problem.workerStatement.signInRequired': [
    'Inicia sesión para ver tu informe de remuneración.',
    'Entre na sua conta para ver seu demonstrativo de remuneração.',
  ],
  'problem.workerStatement.roleRequired': [
    'Los informes de remuneración solo están disponibles para trabajadores y jefes de proyecto que consultan su propia remuneración.',
    'Os demonstrativos de remuneração estão disponíveis apenas para trabalhadores e gerentes de projeto que consultam a própria remuneração.',
  ],
  'problem.workerStatement.notFound': [
    'Este informe de remuneración no está disponible. Abre Mi remuneración para revisar tus informes.',
    'Este demonstrativo de remuneração não está disponível. Abra Minha remuneração para revisar seus demonstrativos.',
  ],
  'problem.workerStatement.periodInvalid': [
    'Elige fechas válidas de inicio y fin; la fecha de inicio debe ser igual o anterior a la de fin.',
    'Escolha datas válidas de início e fim; a data inicial deve ser igual ou anterior à final.',
  ],
  'problem.pay.periodInvalid': [
    'Elige una única fecha válida de inicio y fin; la fecha de fin debe ser igual o posterior a la de inicio.',
    'Escolha uma única data válida de início e fim; a data final deve ser igual ou posterior à inicial.',
  ],
  'problem.pay.startInvalid': [
    'Introduce una única fecha de inicio real en formato AAAA-MM-DD.',
    'Informe uma única data de início válida no formato AAAA-MM-DD.',
  ],
  'problem.pay.endInvalid': [
    'Introduce una única fecha de fin real en formato AAAA-MM-DD.',
    'Informe uma única data final válida no formato AAAA-MM-DD.',
  ],
  'problem.pay.endBeforeStart': [
    'La fecha de fin debe ser igual o posterior a la de inicio. Cambia una de las fechas y vuelve a aplicar el período.',
    'A data final deve ser igual ou posterior à inicial. Altere uma das datas e aplique o período novamente.',
  ],
  'problem.workerStatement.localeInvalid': [
    'Elige inglés, español o portugués.',
    'Escolha inglês, espanhol ou português.',
  ],
  'problem.workerStatement.requestInvalid': [
    'La solicitud del informe está incompleta. Revisa el período e inténtalo de nuevo.',
    'A solicitação do demonstrativo está incompleta. Revise o período e tente novamente.',
  ],
  'problem.workerStatement.requestKeyInvalid': [
    'No se pudo relacionar esta solicitud de forma segura. Revisa Mi remuneración antes de solicitarla de nuevo.',
    'Não foi possível relacionar esta solicitação com segurança. Revise Minha remuneração antes de solicitar novamente.',
  ],
  'problem.workerStatement.refreshInvalid': [
    'La opción de actualización no es válida. Revisa Mi remuneración e inténtalo de nuevo.',
    'A opção de atualização é inválida. Revise Minha remuneração e tente novamente.',
  ],
  'problem.workerStatement.idempotencyConflict': [
    'Esta clave de solicitud ya se usó con otros datos del informe. Revisa Mi remuneración antes de solicitarlo de nuevo.',
    'Esta chave de solicitação já foi usada com outros dados do demonstrativo. Revise Minha remuneração antes de solicitar novamente.',
  ],
  'problem.workerStatement.retryNotFailed': [
    'El estado de este informe cambió. Revisa su estado actual antes de intentarlo de nuevo.',
    'O status deste demonstrativo mudou. Revise o status atual antes de tentar novamente.',
  ],
  'problem.workerStatement.retryNotAllowed': [
    'No se puede reintentar este informe fallido. Pide ayuda al propietario o al equipo de Finanzas.',
    'Não é possível tentar novamente este demonstrativo com falha. Peça ajuda ao proprietário ou à equipe de Finanças.',
  ],
  'problem.workerStatement.outdated': [
    'Este extracto se hizo con un formato anterior y ya no se puede abrir. Genera uno nuevo para este período.',
    'Este demonstrativo foi feito com um formato anterior e não pode mais ser aberto. Gere um novo para este período.',
  ],
  'problem.workerStatement.retryLimit': [
    'Este informe alcanzó su límite de reintentos. Pide ayuda al propietario o al equipo de Finanzas.',
    'Este demonstrativo atingiu o limite de tentativas. Peça ajuda ao proprietário ou à equipe de Finanças.',
  ],
  'problem.workerStatement.retryChanged': [
    'Este informe cambió mientras se intentaba de nuevo. Revisa su estado actual antes de repetir la acción.',
    'Este demonstrativo mudou durante a nova tentativa. Revise o status atual antes de repetir a ação.',
  ],
  'problem.workerStatement.artifactPending': [
    'Este informe aún se está preparando. Comprueba su estado dentro de poco.',
    'Este demonstrativo ainda está sendo preparado. Verifique o status em breve.',
  ],
  'problem.workerStatement.artifactFailed': [
    'No se pudo preparar este informe. Revisa su estado y vuelve a intentarlo si se ofrece esa opción.',
    'Não foi possível preparar este demonstrativo. Revise o status e tente novamente se essa opção estiver disponível.',
  ],
  'problem.workerStatement.renderFailed': [
    'No se pudo generar el informe. Reintenta este archivo si se ofrece la opción; si no, consulta al propietario o al equipo de Finanzas.',
    'Não foi possível gerar o demonstrativo. Tente este arquivo novamente se a opção estiver disponível; caso contrário, consulte o proprietário ou a equipe de Finanças.',
  ],
  'problem.workerStatement.processingInterrupted': [
    'El procesamiento del informe se detuvo antes de terminar. Reintenta este archivo si se ofrece la opción; si no, consulta al propietario o al equipo de Finanzas.',
    'O processamento do demonstrativo parou antes de terminar. Tente este arquivo novamente se a opção estiver disponível; caso contrário, consulte o proprietário ou a equipe de Finanças.',
  ],
  'problem.workerStatement.integrityFailed': [
    'El archivo de este informe no superó la comprobación de integridad. Pide ayuda al propietario o al equipo de Finanzas.',
    'O arquivo deste demonstrativo não passou na verificação de integridade. Peça ajuda ao proprietário ou à equipe de Finanças.',
  ],
  'problem.workerStatement.sourceInvalid': [
    'No se pudieron preparar los datos del informe. Pide al propietario o al equipo de Finanzas que revise los registros de origen antes de solicitarlo de nuevo.',
    'Não foi possível preparar os dados do demonstrativo. Peça ao proprietário ou à equipe de Finanças que revise os registros de origem antes de solicitar novamente.',
  ],
  'problem.workerStatement.serviceUnavailable': [
    'La generación de informes no está disponible temporalmente. Comprueba en Mi remuneración si el informe ya está listo antes de intentarlo de nuevo.',
    'A geração de demonstrativos está temporariamente indisponível. Confira em Minha remuneração se o demonstrativo já está pronto antes de tentar novamente.',
  ],
  'problem.workerStatement.unexpected': [
    'No pudimos confirmar si se completó la acción del informe. Comprueba Mi remuneración antes de intentarlo de nuevo. Referencia: {correlationId}.',
    'Não foi possível confirmar se a ação do demonstrativo foi concluída. Confira Minha remuneração antes de tentar novamente. Referência: {correlationId}.',
  ],
  'problem.workerStatement.networkUncertain': [
    'No pudimos confirmar si se completó la solicitud del informe. Comprueba su estado antes de solicitarlo de nuevo.',
    'Não foi possível confirmar se a solicitação do demonstrativo foi concluída. Verifique o status antes de solicitar novamente.',
  ],
  'problem.workerStatement.downloadNetworkUnavailable': [
    'No se pudo acceder al archivo del informe. El informe no cambió. Comprueba la conexión y vuelve a usar Descargar.',
    'Não foi possível aceder ao arquivo do demonstrativo. O demonstrativo não mudou. Verifique a ligação e use Baixar novamente.',
  ],
  'problem.workerStatement.downloadInvalidResponse': [
    'No se pudo verificar el archivo del informe. El informe no cambió. Comprueba su estado en Mi remuneración antes de volver a descargarlo.',
    'Não foi possível verificar o arquivo do demonstrativo. O demonstrativo não mudou. Verifique o status em Minha remuneração antes de baixar novamente.',
  ],
  'problem.workerStatement.downloadStatusUnknown': [
    'No se pudo descargar el archivo ni comprobar su estado actual. Comprueba el estado en Mi remuneración antes de volver a descargarlo o solicitar otro informe.',
    'Não foi possível baixar o arquivo nem verificar seu status atual. Verifique o status em Minha remuneração antes de baixar novamente ou solicitar outro demonstrativo.',
  ],
  'problem.workerStatement.signInAgain': ['Volver a iniciar sesión', 'Entrar novamente'],
  'problem.workerStatement.returnToWork': [
    'Volver a tu área de trabajo',
    'Voltar ao seu espaço de trabalho',
  ],
  'problem.workerStatement.queued': [
    'El informe se está preparando. Su estado se actualizará aquí.',
    'O demonstrativo está sendo preparado. O status será atualizado aqui.',
  ],
  'problem.workerStatement.ready': [
    'Tu informe está listo para descargar.',
    'Seu demonstrativo está pronto para baixar.',
  ],
  'problem.workerStatement.retryAction': ['Reintentar informe', 'Tentar demonstrativo novamente'],
  'problem.workerStatement.retrySameRequest': [
    'Reintentar la misma solicitud de informe',
    'Tentar novamente a mesma solicitação de demonstrativo',
  ],
  'problem.workerStatement.checkStatus': [
    'Comprobar estado del informe',
    'Verificar status do demonstrativo',
  ],
  'problem.billing.discountInvalid': [
    'Indica un importe exacto de descuento válido antes de guardar el borrador de factura.',
    'Informe um valor exato de desconto válido antes de salvar o rascunho da fatura.',
  ],
  'problem.report.autosaveRequestInvalid': [
    'Selecciona un informe diario o de PLC para guardarlo automáticamente.',
    'Selecione um relatório diário ou de PLC para salvar automaticamente.',
  ],
  'problem.report.autosaveStateChanged': [
    'Este informe está {status}. El guardado automático solo está disponible para borradores o informes devueltos para cambios. Revisa el informe actual antes de guardar.',
    'Este relatório está {status}. O salvamento automático está disponível apenas para rascunhos ou relatórios devolvidos para alterações. Revise o relatório atual antes de salvar.',
  ],
  'problem.report.autosaveTypeChanged': [
    'Este informe tiene un tipo diferente al del formulario abierto. Revisa el informe actual antes de guardar.',
    'Este relatório tem um tipo diferente do formulário aberto. Revise o relatório atual antes de salvar.',
  ],
  'problem.report.deleteRequestInvalid': [
    'Selecciona un borrador con su versión actual antes de eliminarlo.',
    'Selecione um rascunho com sua versão atual antes de excluí-lo.',
  ],
  'problem.correction.reasonRequired': [
    'Explica por qué se necesita el borrador corregido.',
    'Explique por que o rascunho corrigido é necessário.',
  ],
  'problem.correction.requestInvalid': [
    'Selecciona un registro e indica un nuevo ID de solicitud de corrección.',
    'Selecione um registro e informe um novo ID de solicitação de correção.',
  ],
  'problem.correction.patchInvalid': [
    'No se pudieron leer los campos revisados. Revisa la corrección e inténtalo de nuevo.',
    'Não foi possível ler os campos revisados. Revise a correção e tente novamente.',
  ],
  'problem.correction.changesRequired': [
    'Cambia al menos un campo operativo antes de crear un borrador corregido.',
    'Altere pelo menos um campo operacional antes de criar um rascunho corrigido.',
  ],
  'problem.correction.withdrawReasonInvalid': [
    'Explica la retirada con al menos tres caracteres.',
    'Explique a retirada com pelo menos três caracteres.',
  ],
  'problem.correction.withdrawRequestInvalid': [
    'Selecciona un borrador corregido con su versión actual antes de retirarlo.',
    'Selecione um rascunho corrigido com sua versão atual antes de retirá-lo.',
  ],
  'problem.report.periodSelectionInvalid': [
    'Selecciona un proyecto y un período válido antes de generar informes.',
    'Selecione um projeto e um período válido antes de gerar relatórios.',
  ],
  'problem.report.technicalChangeFieldsInvalid': [
    'Revisa los campos señalados del cambio técnico antes de guardar.',
    'Revise os campos destacados da alteração técnica antes de salvar.',
  ],
  'problem.report.submissionFieldsInvalid': [
    'Selecciona un tipo de informe y su versión actual antes de enviarlo.',
    'Selecione um tipo de relatório e sua versão atual antes de enviar.',
  ],
  'problem.report.technicalChangeSubmissionInvalid': [
    'Selecciona un cambio técnico con su versión actual antes de enviarlo.',
    'Selecione uma alteração técnica com sua versão atual antes de enviar.',
  ],
  'problem.report.technicalChangeProjectAccessRequired': [
    'No puedes guardar un cambio para este proyecto. Contacta con el propietario del proyecto para revisar el acceso.',
    'Você não pode salvar uma alteração para este projeto. Entre em contato com o responsável pelo projeto para revisar o acesso.',
  ],
  'problem.report.technicalChangeSubmissionAccessRequired': [
    'No puedes enviar este cambio técnico. Contacta con el propietario del proyecto para revisar el acceso.',
    'Você não pode enviar esta alteração técnica. Entre em contato com o responsável pelo projeto para revisar o acesso.',
  ],
  'problem.report.technicalChangeProjectNotActive': [
    'El proyecto ya no está activo para enviar cambios técnicos. Contacta con el propietario del proyecto para revisar su estado.',
    'O projeto não está mais ativo para enviar alterações técnicas. Entre em contato com o responsável pelo projeto para revisar o status.',
  ],
  'problem.report.technicalChangeAssignmentRequired': [
    'Una asignación vigente al proyecto debe cubrir este cambio. Contacta con el propietario del proyecto para revisar el acceso.',
    'Uma atribuição vigente ao projeto deve cobrir esta alteração. Entre em contato com o responsável pelo projeto para revisar o acesso.',
  ],
  'problem.report.technicalChangeSubmissionChanged': [
    'Este cambio técnico se modificó o ya no es un borrador. Revisa la versión actual antes de enviarlo.',
    'Esta alteração técnica mudou ou não é mais um rascunho. Revise a versão atual antes de enviá-la.',
  ],
  'problem.report.technicalChangeReportMismatch': [
    'Selecciona un informe técnico del mismo proyecto que este cambio.',
    'Selecione um relatório técnico do mesmo projeto desta alteração.',
  ],
  'problem.report.technicalChangeSafetyDetailsRequired': [
    'Indica la validación y el plan de reversión de este cambio con impacto en la seguridad.',
    'Informe a validação e o plano de reversão desta alteração com impacto na segurança.',
  ],
  'problem.planning.fieldsInvalid': [
    'Revisa los campos señalados de la asignación de planificación antes de guardar.',
    'Revise os campos destacados da atribuição de planejamento antes de salvar.',
  ],
  'problem.planning.projectOptionsEmpty': [
    'No hay ningún proyecto disponible para planificar. Puede ser necesario revisar el estado de los proyectos o las asignaciones de trabajadores antes de publicar un turno.',
    'Nenhum projeto está disponível para planejamento. Talvez seja necessário revisar o status dos projetos ou as atribuições dos trabalhadores antes de publicar um turno.',
  ],
  'problem.operational.projectOptionsEmpty': [
    'No hay ningún proyecto disponible en este formulario. Puede ser necesario revisar el acceso, las fechas de asignación o el estado del proyecto antes de registrar el trabajo.',
    'Nenhum projeto está disponível neste formulário. Talvez seja necessário revisar o acesso, as datas de atribuição ou o status do projeto antes de registrar o trabalho.',
  ],
  'problem.operational.workerOptionsEmpty': [
    'No hay ningún trabajador activo disponible para seleccionar en este formulario. Es necesario revisar el estado o el acceso de los trabajadores antes de crear un registro para otra persona.',
    'Nenhum trabalhador ativo está disponível para seleção neste formulário. É necessário revisar o status ou o acesso dos trabalhadores antes de criar um registro para outra pessoa.',
  ],
  'problem.operational.selectedProjectUnavailable': [
    'El proyecto seleccionado no está disponible en este formulario. Es posible que hayan cambiado el acceso, el estado o las fechas de asignación.',
    'O projeto selecionado está indisponível neste formulário. O acesso, o status ou as datas de atribuição podem ter mudado.',
  ],
  'problem.warning.financeClassificationBillingOnly': [
    'Esta clasificación afecta a la facturación al cliente. El reembolso al trabajador se decide por separado; revisa ambos antes de guardar.',
    'Esta classificação afeta a cobrança ao cliente. O reembolso ao trabalhador é decidido separadamente; revise ambos antes de salvar.',
  ],
  'Access restricted': ['Acceso restringido', 'Acesso restrito'],
  'problem.warning.workerPaymentActualEvent': [
    'Registrar este pago confirma que se transfirió dinero. Comprueba el importe, la fecha y la referencia con el registro bancario antes de continuar.',
    'Registrar este pagamento confirma que o dinheiro foi transferido. Confira o valor, a data e a referência com o registro bancário antes de continuar.',
  ],
  'problem.warning.operationalApprovalFinanceSeparate': [
    'Aprobar confirma los datos del tiempo o gasto. Comprueba el registro y los justificantes antes de completar su revisión operativa.',
    'A aprovação confirma os fatos das horas ou despesas. Confira o registro e os comprovantes antes de concluir a revisão operacional.',
  ],
  'problem.warning.operationalReturnFactualCorrection': [
    'Devolver el registro pide al autor que corrija sus datos. Indica el cambio concreto necesario y comprueba el estado resultante.',
    'Devolver o registro pede ao autor que corrija os dados. Indique a alteração específica necessária e confira o status resultante.',
  ],
  'problem.warning.timeSubmitReview': [
    'Enviar este borrador remite el registro de horas a revisión. Ya no se puede editar directamente; los cambios posteriores usan el proceso de corrección.',
    'Enviar este rascunho encaminha o registro de horas para revisão. A edição direta deixa de estar disponível; alterações posteriores usam o processo de correção.',
  ],
  'problem.warning.timeWeekSubmitAllDrafts': [
    'Enviar esta semana remite a revisión los {count} registros de horas en borrador del {weekStart} al {weekEnd}, junto con los gastos de comida en borrador vinculados desde Registrar horas. Revisa cada registro antes de continuar.',
    'Enviar esta semana encaminha para revisão os {count} registros de horas em rascunho de {weekStart} a {weekEnd}, além das despesas de refeição em rascunho vinculadas pelo Registro de horas. Revise cada registro antes de continuar.',
  ],
  'problem.warning.projectLifecycleAssignments': [
    'No se pueden crear nuevas asignaciones mientras {projectName} esté En cierre o Cerrado. Revisa las asignaciones y el estado del proyecto antes de cambiarlo a {status}.',
    'Não é possível criar novas atribuições enquanto {projectName} estiver Em fechamento ou Fechado. Revise as atribuições e o status do projeto antes de alterá-lo para {status}.',
  ],
  'problem.warning.supplierTimeBatchSubmission': [
    'Los {count} registros de horas en borrador seleccionados, con fechas {dates}, se enviarán a revisión. Después, cualquier cambio requiere una corrección. Revisa los registros seleccionados antes de continuar.',
    'Os {count} registros de horas em rascunho selecionados, com datas {dates}, serão enviados para revisão. Depois, qualquer alteração exige uma correção. Revise os registros selecionados antes de continuar.',
  ],
  'problem.warning.supplierTimeSubmission': [
    'El registro de horas en borrador del {dates} se enviará a revisión. Después, cualquier cambio requiere una corrección. Revísalo antes de continuar.',
    'O registro de horas em rascunho de {dates} será enviado para revisão. Depois, qualquer alteração exige uma correção. Revise-o antes de continuar.',
  ],
  'problem.warning.billingDiscardDraft': [
    'Descartar este borrador puede liberar registros de origen reservados y devolver el período de facturación a Listo. Revisa la factura, sus orígenes y el período antes de continuar.',
    'Descartar este rascunho pode liberar registros de origem reservados e devolver o período de faturamento a Pronto. Revise a fatura, suas origens e o período antes de continuar.',
  ],
  'problem.warning.billingDiscardApproved': [
    'Descartar esta factura aprobada elimina su aprobación y puede liberar registros de origen reservados y reabrir el período de facturación. Revisa la factura y sus orígenes antes de continuar.',
    'Descartar esta fatura aprovada remove sua aprovação e pode liberar registros de origem reservados e reabrir o período de faturamento. Revise a fatura e suas origens antes de continuar.',
  ],
  'problem.warning.billingArchiveStream': [
    'Archivar desactiva este flujo de facturación para períodos futuros. Antes, las facturas aprobadas que lo usan deben emitirse o recalcularse. Revisa esas facturas antes de continuar.',
    'Arquivar desativa este fluxo de faturamento para períodos futuros. Antes, as faturas aprovadas que o utilizam devem ser emitidas ou recalculadas. Revise essas faturas antes de continuar.',
  ],
  'problem.warning.billingDiscardSourceLinkedFinance': [
    'Finanzas no puede descartar este borrador porque tiene líneas de factura o registros de origen vinculados. Revisa la factura y la vía de corrección permitida, o pide al propietario que revise el caso.',
    'Finanças não pode descartar este rascunho porque ele tem linhas de fatura ou registros de origem vinculados. Revise a fatura e a opção de correção permitida, ou peça ao proprietário que analise o caso.',
  ],
  'problem.billing.historicalIssueMarkers': [
    'Esta factura aparece como Borrador o Aprobada, pero ya tiene número de factura o fecha de emisión. No cambies su estado desde estos controles. Revisa su historial y usa la corrección de una factura emitida si corresponde.',
    'Esta fatura aparece como Rascunho ou Aprovada, mas já tem número de fatura ou data de emissão. Não altere seu status por estes controles. Revise o histórico e use a correção de uma fatura emitida quando aplicável.',
  ],
  'problem.warning.expensePayerSeparateTreatment': [
    'Quién pagó indica el pagador real. El reembolso al trabajador y la facturación al cliente se deciden por separado según la política aplicable; seleccionar al pagador no aprueba ninguno de ellos.',
    'Quem pagou registra o pagador real. O reembolso ao trabalhador e a cobrança ao cliente são decididos separadamente conforme a política aplicável; selecionar o pagador não aprova nenhum deles.',
  ],
  'problem.warning.reportAttachmentCorrectionAvailable': [
    'Este informe está aprobado. Sus adjuntos no se pueden cambiar. Crea un borrador de corrección auditado para añadir evidencia nueva a la corrección.',
    'Este relatório está aprovado. Seus anexos não podem ser alterados. Crie um rascunho de correção auditado para adicionar novas evidências à correção.',
  ],
  'problem.warning.reportAttachmentContactOwner': [
    'Este informe está aprobado o finalizado. Sus adjuntos no se pueden cambiar. Pide al propietario del proyecto que revise la vía de corrección permitida antes de añadir evidencia nueva.',
    'Este relatório está aprovado ou finalizado. Seus anexos não podem ser alterados. Peça ao responsável pelo projeto que revise a opção de correção permitida antes de adicionar novas evidências.',
  ],
  'problem.warning.reportAttachmentReviewHistory': [
    'Este informe está aprobado o finalizado. Sus adjuntos no se pueden cambiar. Revisa su historial y cualquier corrección existente para determinar el siguiente paso permitido.',
    'Este relatório está aprovado ou finalizado. Seus anexos não podem ser alterados. Revise o histórico e qualquer correção existente para determinar o próximo passo permitido.',
  ],
  'problem.warning.reportDeleteDraft': [
    'Eliminar este borrador quita el registro de origen y deja constancia en la auditoría. Revisa los campos del borrador antes de eliminarlo.',
    'Excluir este rascunho remove o registro de origem e registra a ação na auditoria. Revise os campos do rascunho antes de excluí-lo.',
  ],
  'problem.remedy.reviewReportHistory': [
    'Revisar historial del informe',
    'Revisar histórico do relatório',
  ],
  'problem.billing.warningDraftPeriodScope': [
    'Solo los registros aprobados, aptos y aún no facturados dentro de las fechas seleccionadas entran en este borrador. Revisa el período y los registros pendientes antes de guardar.',
    'Somente registros aprovados, elegíveis e ainda não faturados dentro das datas selecionadas entram neste rascunho. Revise o período e os registros pendentes antes de salvar.',
  ],
  'problem.billing.noActiveIssuerForProjectCurrency': [
    'No hay ningún emisor de facturas activo disponible para {projectName} en {currency}. Un propietario debe configurar un emisor activo en esa moneda antes de guardar este flujo de facturación.',
    'Não há emissor de faturas ativo disponível para {projectName} em {currency}. Um proprietário deve configurar um emissor ativo nessa moeda antes de salvar este fluxo de faturamento.',
  ],
  'problem.billing.warningIssueLocksDraft': [
    'La emisión asigna el número de factura y fija el borrador aprobado como una versión emitida inmutable. Revisa la factura y el idioma del informe antes de emitirla.',
    'A emissão atribui o número da fatura e fixa o rascunho aprovado como uma versão emitida imutável. Revise a fatura e o idioma do relatório antes de emitir.',
  ],
  'problem.billing.warningDeliveryUncertain': [
    'Una entrega anterior por correo está marcada como incierta. Comprueba su estado antes de enviar otra copia.',
    'Uma entrega anterior por e-mail está marcada como incerta. Verifique o status antes de enviar outra cópia.',
  ],
  'problem.billing.warningAdjustmentAudit': [
    'Crear este ajuste registra una línea auditada en un borrador aparte de abono, cargo o corrección. La factura emitida no cambia. Revisa el nuevo borrador antes de aprobarlo.',
    'Criar este ajuste registra uma linha auditada em um rascunho separado de crédito, débito ou correção. A fatura emitida permanece inalterada. Revise o novo rascunho antes da aprovação.',
  ],
  'problem.accounting.warningPackNewVersion': [
    'Revisa los archivos generados antes de finalizar. Si los registros de origen cambian después, genera una nueva versión del paquete; los paquetes finalizados permanecen como historial.',
    'Revise os arquivos gerados antes de finalizar. Se os registros de origem mudarem depois, gere uma nova versão do pacote; os pacotes finalizados permanecem no histórico.',
  ],
  'Review selected period': ['Revisar el período seleccionado', 'Revisar o período selecionado'],
  'Review delivery status': ['Revisar el estado de entrega', 'Revisar o status da entrega'],
  'problem.remedy.reviewOperationalRecord': ['Revisar este registro', 'Revisar este registro'],
  'problem.remedy.reviewPdfRecord': [
    'Revisar el registro actual de este documento',
    'Revisar o registro atual deste documento',
  ],
  'problem.remedy.contactPdfOwner': [
    'Contactar con un propietario autorizado sobre este PDF',
    'Entrar em contato com um proprietário autorizado sobre este PDF',
  ],
  'problem.remedy.reviewTimeDraft': ['Revisar el borrador de horas', 'Revisar o rascunho de horas'],
  'problem.remedy.reviewWeekDrafts': [
    'Revisar los borradores de la semana',
    'Revisar os rascunhos da semana',
  ],
  'problem.remedy.reviewExpensePayer': ['Revisar quién pagó', 'Revisar quem pagou'],
  'Review worker compensation settlement': [
    'Revisar la liquidación del trabajador',
    'Revisar a liquidação do trabalhador',
  ],
  'problem.operational.assignmentUnavailableForDate': [
    'No hay ninguna asignación que cubra a este trabajador en esta fecha. Elige otra fecha o solicita que revisen la asignación.',
    'Nenhuma atribuição cobre este trabalhador nesta data. Escolha outra data ou solicite a revisão da atribuição.',
  ],
  'problem.planning.cancelFieldsInvalid': [
    'Selecciona una asignación de planificación con su versión actual antes de cancelarla.',
    'Selecione uma atribuição de planejamento com sua versão atual antes de cancelar.',
  ],
  'problem.workforce.skillFieldsInvalid': [
    'Indica un código y un nombre de competencia válidos antes de guardar.',
    'Informe um código e um nome de competência válidos antes de salvar.',
  ],
  'problem.workforce.workerSkillFieldsInvalid': [
    'Selecciona un trabajador, una competencia y un nivel válido antes de guardar.',
    'Selecione um trabalhador, uma competência e um nível válido antes de salvar.',
  ],
  'problem.workforce.skillSelectionRequired': [
    'Selecciona una competencia antes de continuar.',
    'Selecione uma competência antes de continuar.',
  ],
  'problem.workforce.workerSkillSelectionRequired': [
    'Selecciona un trabajador y una competencia antes de quitarla.',
    'Selecione um trabalhador e uma competência antes de removê-la.',
  ],
  'problem.workforce.availabilityFieldsInvalid': [
    'Selecciona un trabajador, un estado de disponibilidad y fechas válidas antes de guardar.',
    'Selecione um trabalhador, um status de disponibilidade e datas válidas antes de salvar.',
  ],
  'problem.client.fieldsInvalid': [
    'Faltan datos del cliente o algunos no son válidos. Corrige los campos señalados antes de guardar.',
    'Alguns dados do cliente estão ausentes ou inválidos. Corrija os campos destacados antes de salvar.',
  ],
  'problem.client.timezoneInvalid': [
    'Indica una zona horaria válida, como Europe/Madrid o UTC, y vuelve a guardar.',
    'Informe um fuso horário válido, como Europe/Madrid ou UTC, e salve novamente.',
  ],
  'problem.client.codeAlreadyUsed': [
    'Este código de cliente ya está en uso. Introduce otro código o revisa el cliente existente.',
    'Este código de cliente já está em uso. Informe outro código ou revise o cliente existente.',
  ],
  'problem.operational.routeRestricted': [
    'Tu cuenta no tiene acceso a esta página. Vuelve a una sección disponible para tu perfil.',
    'Sua conta não tem acesso a esta página. Volte a uma seção disponível para seu perfil.',
  ],
  'problem.warning.workerPayMissingCompensationRuleOne': [
    'Un registro de horas queda fuera de la estimación de tu remuneración porque no hay una regla aplicable o la moneda de la regla no coincide con la del proyecto.',
    'Um registro de horas fica fora da estimativa da sua remuneração porque não há uma regra aplicável ou a moeda da regra não corresponde à do projeto.',
  ],
  'problem.warning.workerPayMissingCompensationRuleMany': [
    '{count} registros de horas quedan fuera de la estimación de tu remuneración porque no hay reglas aplicables o sus monedas no coinciden con las de los proyectos.',
    '{count} registros de horas ficam fora da estimativa da sua remuneração porque não há regras aplicáveis ou suas moedas não correspondem às dos projetos.',
  ],
  'problem.client.contactFieldsInvalid': [
    'Faltan datos del contacto o algunos no son válidos. Corrige los campos señalados antes de guardar.',
    'Alguns dados do contato estão ausentes ou inválidos. Corrija os campos destacados antes de salvar.',
  ],
  'problem.project.idRequired': [
    'Selecciona un proyecto antes de continuar.',
    'Selecione um projeto antes de continuar.',
  ],
  'problem.projectDetail.periodDateInvalid': [
    'Introduce fechas de inicio y fin válidas para el período financiero de este proyecto.',
    'Informe datas de início e fim válidas para o período financeiro deste projeto.',
  ],
  'problem.projectDetail.timezoneInvalid': [
    'La zona horaria de este proyecto no es válida. Un propietario debe corregirla en Editar proyecto antes de revisar la configuración de facturación.',
    'O fuso horário deste projeto é inválido. Um proprietário deve corrigi-lo em Editar projeto antes de revisar a configuração de faturamento.',
  ],
  'problem.workerPay.filterDuplicate': [
    'Un filtro de la revisión de pagos aparece más de una vez. Deja un valor por campo y vuelve a aplicar el período.',
    'Um filtro da revisão de pagamentos foi informado mais de uma vez. Mantenha um valor por campo e aplique o período novamente.',
  ],
  'problem.workerPay.periodDateInvalid': [
    'Introduce fechas de inicio y fin válidas para revisar el pago de la persona trabajadora.',
    'Informe datas de início e fim válidas para revisar o pagamento da pessoa trabalhadora.',
  ],
  'problem.workerPay.periodRangeReversed': [
    'La fecha de fin es anterior a la de inicio. Elige una fecha de fin igual o posterior a la de inicio.',
    'A data de fim é anterior à de início. Escolha uma data de fim igual ou posterior à de início.',
  ],
  'problem.workerPay.workerUnavailable': [
    'La persona seleccionada ya no está disponible para esta revisión. Elige otra persona y vuelve a aplicar el período.',
    'A pessoa selecionada não está mais disponível para esta revisão. Escolha outra pessoa e aplique o período novamente.',
  ],
  'problem.workerPay.unavailableWorkerOption': [
    'La persona seleccionada ya no está disponible',
    'A pessoa selecionada não está mais disponível',
  ],
  'problem.workerPay.filterNotApplied': [
    'Los importes y registros no se muestran hasta que corrijas estos filtros.',
    'Os valores e registros não serão exibidos até que você corrija esses filtros.',
  ],
  'problem.projectDetail.periodDateDuplicate': [
    'Una fecha del período financiero aparece más de una vez. Deja una fecha de inicio y una de fin y revisa el período.',
    'Uma data do período financeiro foi informada mais de uma vez. Mantenha uma data de início e uma de fim e revise o período.',
  ],
  'problem.projectDetail.periodRangeReversed': [
    'La fecha de fin del período es anterior a la de inicio. Elige una fecha de fin igual o posterior a la de inicio.',
    'A data de fim do período é anterior à de início. Escolha uma data de fim igual ou posterior à de início.',
  ],
  'problem.projectDetail.periodNotApplied': [
    'Las cifras financieras no estarán disponibles hasta que corrijas estas fechas.',
    'Os valores financeiros ficarão indisponíveis até que você corrija essas datas.',
  ],
  'problem.projectDetail.periodFilter': ['Período financiero', 'Período financeiro'],
  'problem.projectDetail.reviewPeriod': [
    'Revisar el período financiero',
    'Revisar o período financeiro',
  ],
  'problem.project.versionRequired': [
    'Falta la versión del proyecto o no es válida. Revisa el proyecto actual antes de continuar.',
    'A versão do projeto está ausente ou é inválida. Revise o projeto atual antes de continuar.',
  ],
  'problem.project.fieldsInvalid': [
    'Faltan datos del proyecto o selecciones iniciales de trabajadores, o algunos no son válidos. Corrige los campos señalados.',
    'Dados do projeto ou seleções iniciais de trabalhadores estão ausentes ou inválidos. Corrija os campos destacados.',
  ],
  'problem.project.initialWorkersRequireFinanceSetup': [
    'Crea primero el proyecto y después asigna a cada trabajador con el coste interno, la remuneración y las fechas de vigencia autorizados.',
    'Crie primeiro o projeto e depois atribua cada trabalhador com custo interno, remuneração e datas de vigência autorizados.',
  ],
  'problem.milestone.fieldsInvalid': [
    'Faltan datos del hito o algunos no son válidos. Corrige los campos señalados.',
    'Dados do marco estão ausentes ou inválidos. Corrija os campos destacados.',
  ],
  'problem.milestone.recordInvalid': [
    'La referencia o versión del hito no es válida. Revisa el hito actual antes de enviarlo.',
    'A referência ou versão do marco é inválida. Revise o marco atual antes de enviar.',
  ],
  'problem.project.scheduleFieldsInvalid': [
    'Faltan días, fechas u horas del calendario, o algunos no son válidos. Corrige los campos señalados.',
    'Dias, datas ou horas do cronograma estão ausentes ou inválidos. Corrija os campos destacados.',
  ],
  'problem.project.scheduleTimezoneInvalid': [
    'Introduce una zona horaria IANA válida, como Europe/Madrid o UTC, y vuelve a guardar.',
    'Informe um fuso horário IANA válido, como Europe/Madrid ou UTC, e salve novamente.',
  ],
  'problem.project.timezoneInvalid': [
    'Introduce una zona horaria IANA válida, como Europe/Madrid o UTC, y vuelve a guardar.',
    'Informe um fuso horário IANA válido, como Europe/Madrid ou UTC, e salve novamente.',
  ],
  'problem.assignment.fieldsInvalid': [
    'Faltan datos de proyecto, trabajador, fecha u horario de la asignación, o algunos no son válidos. Corrige los campos señalados.',
    'Dados de projeto, trabalhador, data ou horário da atribuição estão ausentes ou inválidos. Corrija os campos destacados.',
  ],
  'problem.assignment.financeTermsRequired': [
    'Indica el coste interno por hora, la tarifa y base de remuneración y las fechas de vigencia antes de asignar al trabajador.',
    'Informe o custo interno por hora, o valor e a base da remuneração e as datas de vigência antes de atribuir o trabalhador.',
  ],
  'problem.assignment.financeDatesMismatch': [
    'La vigencia financiera debe cubrir exactamente las fechas de la asignación. Corrige las fechas indicadas.',
    'A vigência financeira deve cobrir exatamente as datas da atribuição. Corrija as datas indicadas.',
  ],
  'problem.assignment.financeRuleOverlap': [
    'Ya existen condiciones financieras para este trabajador, proyecto y período. Revisa las reglas vigentes antes de asignarlo.',
    'Já existem condições financeiras para este trabalhador, projeto e período. Revise as regras vigentes antes de atribuí-lo.',
  ],
  'problem.assignment.financeSaveBlocked': [
    'No se pudo guardar la asignación junto con sus condiciones financieras. No se guardó ninguna parte. Revisa los datos y vuelve a intentarlo.',
    'Não foi possível salvar a atribuição com as condições financeiras. Nenhuma parte foi salva. Revise os dados e tente novamente.',
  ],
  'problem.assignment.financeSetupRequired': [
    'Esta asignación necesita un coste interno y una remuneración que cubran todas sus fechas. Pide al propietario del proyecto que configure las condiciones antes de volver a intentarlo.',
    'Esta atribuição precisa de custo interno e remuneração que cubram todas as suas datas. Peça ao proprietário do projeto para configurar as condições antes de tentar novamente.',
  ],
  'problem.assignment.financeCoverageRequired': [
    'Las nuevas fechas de asignación necesitan coste interno y remuneración que las cubran. Pide que se configuren las condiciones antes de ampliar las fechas.',
    'As novas datas da atribuição precisam de custo interno e remuneração que as cubram. Peça a configuração das condições antes de ampliar as datas.',
  ],
  'problem.assignment.startOutsideProjectDates': [
    'La fecha de inicio de la asignación debe estar dentro de las fechas del proyecto. Revisa la fecha del proyecto o elige otro inicio.',
    'A data de início da atribuição deve estar dentro das datas do projeto. Revise a data do projeto ou escolha outro início.',
  ],
  'problem.approval.timeCostAndCompensationRequired': [
    'No se puede completar la revisión financiera de {workerName} en {projectName} ({workDate}): faltan el coste interno y la remuneración. Configúralos antes de volver a revisar el registro.',
    'Não é possível concluir a revisão financeira de {workerName} em {projectName} ({workDate}): faltam o custo interno e a remuneração. Configure-os antes de revisar o registro novamente.',
  ],
  'problem.approval.timeCostRequired': [
    'No se puede completar la revisión financiera de {workerName} en {projectName} ({workDate}): falta el coste interno. Configúralo antes de volver a revisar el registro.',
    'Não é possível concluir a revisão financeira de {workerName} em {projectName} ({workDate}): falta o custo interno. Configure-o antes de revisar o registro novamente.',
  ],
  'problem.approval.timeCompensationRequired': [
    'No se puede completar la revisión financiera de {workerName} en {projectName} ({workDate}): falta la remuneración del trabajador. Configúrala antes de volver a revisar el registro.',
    'Não é possível concluir a revisão financeira de {workerName} em {projectName} ({workDate}): falta a remuneração do trabalhador. Configure-a antes de revisar o registro novamente.',
  ],
  'problem.client.idRequired': [
    'Selecciona un cliente antes de continuar.',
    'Selecione um cliente antes de continuar.',
  ],
  'problem.client.versionRequired': [
    'Falta la versión del cliente o no es válida. Revisa el cliente actual antes de continuar.',
    'A versão do cliente está ausente ou é inválida. Revise o cliente atual antes de continuar.',
  ],
  'problem.client.transitionStatusInvalid': [
    'Elige un estado válido para el cliente antes de guardar.',
    'Escolha um status válido para o cliente antes de salvar.',
  ],
  'problem.client.transitionReasonRequired': [
    'Indica un motivo para cambiar el estado del cliente.',
    'Informe um motivo para alterar o status do cliente.',
  ],
  'problem.project.transitionStatusInvalid': [
    'Elige un estado válido para el proyecto antes de guardar.',
    'Escolha um status válido para o projeto antes de salvar.',
  ],
  'problem.project.transitionReasonRequired': [
    'Indica un motivo para cambiar el estado del proyecto.',
    'Informe um motivo para alterar o status do projeto.',
  ],
  'problem.client.contactIdRequired': [
    'Selecciona un contacto del cliente antes de continuar.',
    'Selecione um contato do cliente antes de continuar.',
  ],
  'problem.assignment.idRequired': [
    'Selecciona una asignación antes de continuar.',
    'Selecione uma atribuição antes de continuar.',
  ],
  'problem.assignment.removalReasonRequired': [
    'Indica un motivo para retirar la asignación.',
    'Informe um motivo para remover a atribuição.',
  ],
  'problem.time.projectInvalid': [
    'Elige un proyecto válido antes de guardar el tiempo.',
    'Escolha um projeto válido antes de salvar o tempo.',
  ],
  'problem.time.workDateInvalid': [
    'Indica una fecha de trabajo válida. Una asignación activa debe cubrir esa fecha.',
    'Informe uma data de trabalho válida. Uma atribuição ativa deve cobrir essa data.',
  ],
  'problem.time.categoryInvalid': [
    'Elige una categoría de tiempo válida.',
    'Escolha uma categoria de tempo válida.',
  ],
  'problem.time.summaryInvalid': [
    'Describe el trabajo con entre 3 y 5.000 caracteres.',
    'Descreva o trabalho com 3 a 5.000 caracteres.',
  ],
  'problem.time.clockInvalid': [
    'Indica las horas de inicio y fin en formato HH:mm.',
    'Informe os horários de início e término no formato HH:mm.',
  ],
  'problem.time.activityCodeInvalid': [
    'Indica un código de actividad de 100 caracteres como máximo.',
    'Informe um código de atividade com no máximo 100 caracteres.',
  ],
  'problem.time.recordInvalid': [
    'El ID o la versión del registro de tiempo no es válido. Revisa la entrada actual antes de intentarlo de nuevo.',
    'O ID ou a versão do registro de tempo é inválido. Revise a entrada atual antes de tentar novamente.',
  ],
  'problem.time.fieldsInvalid': [
    'Revisa los campos de tiempo resaltados antes de guardar.',
    'Revise os campos de tempo destacados antes de salvar.',
  ],
  'problem.time.batchEntriesInvalid': [
    'No se pudieron leer las entradas del lote. Revisa los borradores diarios y vuelve a guardar.',
    'Não foi possível ler as entradas do lote. Revise os rascunhos diários e salve novamente.',
  ],
  'problem.time.batchCountInvalid': [
    'Elige entre 1 y 31 entradas diarias para este lote.',
    'Escolha de 1 a 31 entradas diárias para este lote.',
  ],
  'problem.time.batchEntryInvalid': [
    'Una entrada diaria tiene datos inválidos de proyecto, fecha, categoría, duración o trabajo. Revisa el lote antes de guardar.',
    'Uma entrada diária tem dados inválidos de projeto, data, categoria, duração ou trabalho. Revise o lote antes de salvar.',
  ],
  'problem.time.sheetWeekSent': [
    'Esta semana ya se envió para aprobación, así que su hoja firmada se queda adjunta.',
    'Esta semana já foi enviada para aprovação, então a folha assinada continua anexada.',
  ],
  'problem.time.sheetRemoveScope': [
    'Solo quien adjuntó esta hoja puede quitarla.',
    'Somente quem anexou esta folha pode removê-la.',
  ],
  'problem.time.sheetScope': [
    'Solo puedes adjuntar una hoja firmada a una semana de un proyecto al que la persona está asignada.',
    'Só é possível anexar uma folha assinada a uma semana de um projeto ao qual a pessoa está atribuída.',
  ],
  'problem.time.sheetFile': [
    'Usa un PDF o una foto de la hoja firmada (hasta 20 MB).',
    'Use um PDF ou uma foto da folha assinada (até 20 MB).',
  ],
  'problem.time.sheetDuplicate': [
    'Este archivo ya está guardado. Elige la hoja firmada de esta semana.',
    'Este arquivo já está salvo. Escolha a folha assinada desta semana.',
  ],
  'problem.time.cellDetailInvalid': [
    'Revisa el inicio, el fin y la pausa de este día. Deja inicio y fin vacíos para escribir solo las horas.',
    'Confira o início, o fim e a pausa deste dia. Deixe início e fim vazios para digitar só as horas.',
  ],
  'problem.time.ownerAssignmentExtension': [
    'Esta persona no tiene asignación en este proyecto para ese día. Amplía o crea la asignación y guarda, o elige otro día.',
    'Esta pessoa não tem atribuição neste projeto para esse dia. Estenda ou crie a atribuição e salve, ou escolha outro dia.',
  ],
  'problem.expense.ownerAssignmentExtension': [
    'Esta persona no tiene asignación en este proyecto para ese día. Amplía o crea la asignación y guarda el gasto, o elige otro día.',
    'Esta pessoa não tem atribuição neste projeto para esse dia. Estenda ou crie a atribuição e salve a despesa, ou escolha outro dia.',
  ],
  'problem.time.saveApproveOwnerOnly': [
    'Solo el propietario puede aprobar horas al registrarlas para otra persona.',
    'Somente o proprietário pode aprovar horas ao registrá-las para outra pessoa.',
  ],
  'problem.time.sentNotApproved': [
    'Las horas se guardaron y enviaron, pero no se pudieron aprobar aquí. Apruébalas en Aprobaciones.',
    'As horas foram salvas e enviadas, mas não puderam ser aprovadas aqui. Aprove-as em Aprovações.',
  ],
  'problem.time.batchOwnerRequired': [
    'Solo un propietario puede crear borradores de tiempo para otro trabajador. Contacta con el propietario del proyecto.',
    'Somente um proprietário pode criar rascunhos de tempo para outro trabalhador. Entre em contato com o proprietário do projeto.',
  ],
  'problem.time.linkedExpenseMealsOnly': [
    'En Registrar tiempo solo se pueden añadir comidas.',
    'Em Registrar tempo, somente refeições podem ser adicionadas.',
  ],
  'problem.time.linkedMealRequestInvalid': [
    'Falta el ID de la solicitud de tiempo y comida o no es válido. Actualiza el formulario y revisa las entradas antes de guardar.',
    'O ID da solicitação de tempo e refeição está ausente ou é inválido. Atualize o formulário e revise as entradas antes de salvar.',
  ],
  'problem.time.linkedMealFieldsInvalid': [
    'Revisa los datos de comida resaltados antes de guardar los borradores de tiempo y gasto.',
    'Revise os dados de refeição destacados antes de salvar os rascunhos de tempo e despesa.',
  ],
  'problem.time.sourceWeekSame': [
    'Elige una semana de origen diferente.',
    'Escolha uma semana de origem diferente.',
  ],
  'problem.time.copyWeekInvalid': [
    'Selecciona fechas válidas de origen y destino antes de copiar una semana.',
    'Selecione datas válidas de origem e destino antes de copiar uma semana.',
  ],
  'problem.time.weekSelectionInvalid': [
    'Los borradores de la semana seleccionada no son válidos. Revisa la semana actual y reintenta.',
    'Os rascunhos da semana selecionada são inválidos. Revise a semana atual e tente novamente.',
  ],
  'problem.expense.projectInvalid': [
    'Elige un proyecto válido antes de guardar este gasto.',
    'Escolha um projeto válido antes de salvar esta despesa.',
  ],
  'problem.expense.dateInvalid': [
    'Indica una fecha de gasto válida. Una asignación activa debe cubrir esa fecha.',
    'Informe uma data de despesa válida. Uma atribuição ativa deve cobrir essa data.',
  ],
  'problem.expense.vendorInvalid': [
    'Indica un proveedor de 200 caracteres como máximo.',
    'Informe um fornecedor com no máximo 200 caracteres.',
  ],
  'problem.expense.descriptionInvalid': [
    'Describe el gasto con entre 3 y 5.000 caracteres.',
    'Descreva a despesa com 3 a 5.000 caracteres.',
  ],
  'problem.expense.currencyInvalid': [
    'Elige una moneda válida para el gasto.',
    'Escolha uma moeda válida para a despesa.',
  ],
  'problem.expense.payerInvalid': [
    'Indica quién pagó realmente este gasto.',
    'Informe quem realmente pagou esta despesa.',
  ],
  'problem.expense.paymentMethodInvalid': [
    'Indica un método de pago de 80 caracteres como máximo.',
    'Informe uma forma de pagamento com no máximo 80 caracteres.',
  ],
  'problem.expense.receiptSelectionInvalid': [
    'Elige un recibo válido y confirmado para este proyecto o adjúntalo de nuevo.',
    'Escolha um recibo válido e confirmado para este projeto ou anexe-o novamente.',
  ],
  'problem.expense.recordInvalid': [
    'El ID o la versión del registro de gasto no es válido. Revisa el gasto actual antes de intentarlo de nuevo.',
    'O ID ou a versão do registro de despesa é inválido. Revise a despesa atual antes de tentar novamente.',
  ],
  'problem.expense.recordUnavailable': [
    'Este gasto ya no está disponible. Revisa la lista de gastos antes de intentarlo de nuevo.',
    'Esta despesa não está mais disponível. Revise a lista de despesas antes de tentar novamente.',
  ],
  'problem.expense.crewRequestIdInvalid': [
    'Actualiza el formulario de gastos del equipo e inténtalo de nuevo. Falta el ID de solicitud o no es válido.',
    'Atualize o formulário de despesas da equipe e tente novamente. O ID da solicitação está ausente ou é inválido.',
  ],
  'problem.expense.amountTooLarge': [
    'El importe del gasto es demasiado grande para guardarlo. Introduce un importe menor.',
    'O valor da despesa é grande demais para salvar. Informe um valor menor.',
  ],
  'problem.expense.projectAccessRequired': [
    'Ya no tienes acceso a este gasto del proyecto. Contacta con el responsable del proyecto.',
    'Você não tem mais acesso a esta despesa do projeto. Entre em contato com o responsável pelo projeto.',
  ],
  'problem.expense.ownershipRequired': [
    'Solo el trabajador que registró este gasto o un propietario puede cambiar este borrador.',
    'Somente o trabalhador que registrou esta despesa ou um proprietário pode alterar este rascunho.',
  ],
  'problem.expense.crewAccessRequired': [
    'Tu acceso al equipo ya no cubre este gasto. Contacta con el responsable del proyecto.',
    'Seu acesso à equipe não cobre mais esta despesa. Entre em contato com o responsável pelo projeto.',
  ],
  'problem.expense.crewTimeAccessRequired': [
    'Elige un registro de tiempo del equipo que hayas anotado para este trabajador e inténtalo de nuevo.',
    'Escolha um registro de horas da equipe que você lançou para este trabalhador e tente novamente.',
  ],
  'problem.expense.ownerEntryRequired': [
    'Solo un propietario puede registrar aquí un gasto para otro trabajador.',
    'Somente um proprietário pode registrar uma despesa para outro trabalhador aqui.',
  ],
  'problem.expense.projectTimezoneRequired': [
    'Hay que revisar la zona horaria del proyecto antes de registrar gastos del equipo. Contacta con el responsable del proyecto.',
    'É preciso revisar o fuso horário do projeto antes de registrar despesas da equipe. Entre em contato com o responsável pelo projeto.',
  ],
  'problem.expense.fieldsInvalid': [
    'Revisa los campos de gasto resaltados antes de guardar.',
    'Revise os campos de despesa destacados antes de salvar.',
  ],
  'problem.expense.notSaved': [
    'El gasto no se guardó. Inténtalo de nuevo; si vuelve a fallar, usa «Añadir varios» o avisa a J&A.',
    'A despesa não foi salva. Tente de novo; se falhar outra vez, use «Adicionar várias» ou avise a J&A.',
  ],
  'problem.expense.receiptTypeOrSize': [
    'Elige un recibo JPG, PNG, WebP, HEIC, HEIF o PDF de menos de 10 MB.',
    'Escolha um recibo JPG, PNG, WebP, HEIC, HEIF ou PDF com menos de 10 MB.',
  ],
  'problem.expense.receiptContentInvalid': [
    'El contenido del recibo no coincide con el tipo de archivo. Elige un recibo válido y adjúntalo de nuevo.',
    'O conteúdo do recibo não corresponde ao tipo de arquivo. Escolha um recibo válido e anexe-o novamente.',
  ],
  'problem.expense.receiptPathInvalid': [
    'No se pudo usar el nombre del archivo del recibo. Cámbiale el nombre y adjúntalo de nuevo.',
    'Não foi possível usar o nome do arquivo do recibo. Renomeie-o e anexe-o novamente.',
  ],
  'problem.finance.input.projectReimbursement': [
    'Revisa el modo de reembolso a trabajadores del proyecto, la versión y el motivo.',
    'Revise o modo de reembolso aos trabalhadores do projeto, a versão e o motivo.',
  ],
  'problem.finance.input.workerReimbursement': [
    'Revisa el modo de reembolso del trabajador, la versión y el motivo.',
    'Revise o modo de reembolso do trabalhador, a versão e o motivo.',
  ],
  'problem.finance.input.assignmentExpensePolicy': [
    'Revisa las fechas, el pagador, el reembolso al trabajador, la recuperación del cliente y el motivo de la política de gastos.',
    'Revise as datas, o pagador, o reembolso ao trabalhador, a recuperação do cliente e o motivo da política de despesas.',
  ],
  'problem.finance.input.assignmentCommercialFallback': [
    'Revisa las opciones comerciales alternativas y la versión de la asignación.',
    'Revise as opções comerciais alternativas e a versão da atribuição.',
  ],
  'problem.finance.input.assignmentCommercialReferences': [
    'Revisa las referencias de las reglas comerciales y la versión de la asignación.',
    'Revise as referências das regras comerciais e a versão da atribuição.',
  ],
  'problem.finance.input.legalEntityRevision': [
    'Revisa las fechas, la identidad, la moneda, la dirección y el motivo de la entidad emisora.',
    'Revise as datas, a identidade, a moeda, o endereço e o motivo da entidade emissora.',
  ],
  'problem.finance.input.projectLegalEntityAssignment': [
    'Revisa la entidad emisora del proyecto y su período de vigencia.',
    'Revise a entidade emissora do projeto e seu período de vigência.',
  ],
  'problem.finance.input.expenseClassification': [
    'Revisa el tratamiento comercial, la tasa impositiva y la versión de este gasto.',
    'Revise o tratamento comercial, a alíquota de imposto e a versão desta despesa.',
  ],
  'problem.finance.input.expensePlanningDates': [
    'Revisa las fechas previstas del gasto.',
    'Revise as datas planejadas da despesa.',
  ],
  'problem.finance.input.settlementPlanning': [
    'Revisa la fecha prevista de pago de la liquidación del trabajador.',
    'Revise a data prevista de pagamento da liquidação do trabalhador.',
  ],
  'problem.finance.input.projectCommercialPolicy': [
    'Revisa los campos de la política comercial del proyecto.',
    'Revise os campos da política comercial do projeto.',
  ],
  'problem.finance.input.compensationRule': [
    'Revisa la tarifa, el alcance y las fechas de vigencia de la regla de remuneración del trabajador.',
    'Revise a taxa, o escopo e as datas de vigência da regra de remuneração do trabalhador.',
  ],
  'problem.finance.input.compensationRuleReference': [
    'Elige una regla de remuneración vigente antes de cambiarla.',
    'Escolha uma regra de remuneração vigente antes de alterá-la.',
  ],
  'problem.finance.input.settlementPeriod': [
    'Revisa el período de liquidación de la remuneración del trabajador.',
    'Revise o período de liquidação da remuneração do trabalhador.',
  ],
  'problem.finance.input.compensationPayment': [
    'Revisa el destinatario, el importe, la fecha y la referencia del pago al trabajador.',
    'Revise o beneficiário, o valor, a data e a referência do pagamento ao trabalhador.',
  ],
  'problem.finance.input.paymentReversal': [
    'Revisa la referencia y el motivo de la reversión del pago al trabajador.',
    'Revise a referência e o motivo do estorno do pagamento ao trabalhador.',
  ],
  'problem.finance.input.reimbursement': [
    'Revisa el gasto, el importe y la referencia de pago del reembolso al trabajador.',
    'Revise a despesa, o valor e a referência de pagamento do reembolso ao trabalhador.',
  ],
  'problem.finance.input.clientLaborRate': [
    'Revisa el alcance, el importe y las fechas de vigencia de la tarifa laboral del cliente.',
    'Revise o escopo, o valor e as datas de vigência da taxa de mão de obra do cliente.',
  ],
  'problem.finance.input.clientRateReference': [
    'Elige una tarifa laboral vigente del cliente antes de cambiarla.',
    'Escolha uma taxa de mão de obra vigente do cliente antes de alterá-la.',
  ],
  'problem.finance.input.internalCostRule': [
    'Revisa el alcance, el importe y las fechas de vigencia de la regla de costes internos.',
    'Revise o escopo, o valor e as datas de vigência da regra de custos internos.',
  ],
  'problem.finance.input.internalCostReference': [
    'Elige una regla de costes internos vigente antes de cambiarla.',
    'Escolha uma regra de custos internos vigente antes de alterá-la.',
  ],
  'problem.finance.input.assignmentOverride': [
    'Revisa el alcance, la tarifa y las fechas de vigencia del ajuste de tarifa de la asignación.',
    'Revise o escopo, a taxa e as datas de vigência da substituição da taxa da atribuição.',
  ],
  'Review activity inbox': ['Revisar bandeja de actividad', 'Revisar caixa de atividades'],
  'problem.notification.saveUnconfirmed': [
    'No se pudo confirmar el guardado. Revisa la bandeja de actividad antes de reintentar; puede que ya esté marcada como leída.',
    'Não foi possível confirmar o salvamento. Revise a caixa de atividades antes de tentar novamente; a notificação pode já estar marcada como lida.',
  ],
  'Finance reviewed': ['Revisado por Finanzas', 'Revisado pela equipe financeira'],
  'Entered values': ['Valores introducidos', 'Valores informados'],
  'problem.access.invalidForm': [
    'No se pudo leer el formulario enviado. Recárgalo e introduce los datos de nuevo.',
    'Não foi possível ler o formulário enviado. Recarregue-o e informe os dados novamente.',
  ],
  'problem.billing.accountingPeriodEndBeforeStart': [
    'El fin del período contable debe ser igual o posterior al inicio. Elige una fecha de fin posterior.',
    'O fim do período contábil deve ser igual ou posterior ao início. Escolha uma data de término posterior.',
  ],
  'Choose an end date on or after the start date.': [
    'Elige una fecha de fin igual o posterior a la de inicio.',
    'Escolha uma data de término igual ou posterior à data de início.',
  ],
  'problem.notification.accessChanged': [
    'Tu cuenta ya no está activa. Contacta con un propietario para revisar el acceso.',
    'Sua conta não está mais ativa. Entre em contato com um proprietário para revisar o acesso.',
  ],
  'problem.access.directoryInputInvalid': [
    'Corrige los campos resaltados del buzón o la invitación antes de continuar.',
    'Corrija os campos destacados da caixa de correio ou do convite antes de continuar.',
  ],
  'problem.access.workerNameInvalid': [
    'Introduce un nombre de 160 caracteres como máximo.',
    'Informe um nome com, no máximo, 160 caracteres.',
  ],
  'problem.access.workerEmailInvalid': [
    'Introduce una dirección de correo válida de 254 caracteres como máximo.',
    'Informe um endereço de correio eletrónico válido com, no máximo, 254 caracteres.',
  ],
  'problem.access.workerRoleInvalid': [
    'Elige un rol disponible en la lista de roles de esta persona.',
    'Escolha uma função disponível na lista de funções desta pessoa.',
  ],
  'problem.access.workerProfileChanged': [
    'El perfil de esta persona cambió mientras guardabas. Revisa el perfil actual antes de volver a intentarlo.',
    'O perfil desta pessoa mudou enquanto guardava. Revise o perfil atual antes de tentar novamente.',
  ],
  'problem.access.invitationEmailChoiceInvalid': [
    'Elige si quieres enviar el correo de invitación.',
    'Escolha se deseja enviar o e-mail de convite.',
  ],
  'problem.access.invitationExpiryInvalid': [
    'Elige una caducidad de la invitación entre 1 y 14 días.',
    'Escolha um prazo de validade do convite entre 1 e 14 dias.',
  ],
  'problem.access.invitationRoleInvalid': [
    'Elige un rol permitido para la invitación.',
    'Escolha uma função permitida para o convite.',
  ],
  'problem.access.mailboxAccountInvalid': [
    'La referencia del buzón no es válida. Elige una cuenta del directorio actual.',
    'A referência da caixa de correio é inválida. Escolha uma conta do diretório atual.',
  ],
  'problem.access.mailboxConfirmationInvalid': [
    'Confirma el correo actual del buzón antes de cambiar su contraseña.',
    'Confirme o e-mail atual da caixa de correio antes de alterar a senha.',
  ],
  'problem.access.mailboxDeploymentMismatch': [
    'El buzón seleccionado está fuera de esta instalación. Revisa la configuración del directorio.',
    'A caixa de correio selecionada está fora desta implantação. Revise a configuração do diretório.',
  ],
  'problem.access.mailboxDestroyAuditPending': [
    'El buzón se eliminó, pero falta registrar el cambio en el portal. Comprueba el directorio y reintenta con la misma referencia para completar el registro.',
    'A caixa de correio foi excluída, mas o registro no portal está pendente. Verifique o diretório e tente novamente com a mesma referência para concluir o registro.',
  ],
  'problem.access.mailboxDestroyConfirmationInvalid': [
    'Escribe la confirmación requerida antes de eliminar este buzón.',
    'Digite a confirmação exigida antes de excluir esta caixa de correio.',
  ],
  'problem.access.mailboxNameInvalid': [
    'Indica un nombre de buzón de 1 a 160 caracteres.',
    'Informe um nome de caixa de correio de 1 a 160 caracteres.',
  ],
  'problem.access.mailboxOperationRejected': [
    'El servicio de correo rechazó este cambio. Revisa el estado de la cuenta antes de reintentar.',
    'O serviço de e-mail rejeitou esta alteração. Revise o estado da conta antes de tentar novamente.',
  ],
  'problem.access.mailboxPasswordAuditPending': [
    'Puede que la contraseña del buzón ya haya cambiado, pero falta registrarlo en el portal. Comprueba la cuenta y reintenta con la misma referencia.',
    'A senha da caixa de correio pode já ter mudado, mas o registro no portal está pendente. Verifique a conta e tente novamente com a mesma referência.',
  ],
  'problem.access.mailboxRequestKeyInvalid': [
    'La referencia de la solicitud de buzón no es válida. Recarga el formulario antes de reintentar.',
    'A referência da solicitação da caixa de correio é inválida. Recarregue o formulário antes de tentar novamente.',
  ],
  'problem.access.mailboxRequestKeyReused': [
    'Esta referencia ya se usó para otra acción de buzón. Revisa la cuenta actual antes de iniciar otra solicitud.',
    'Esta referência já foi usada em outra ação de caixa de correio. Revise a conta atual antes de iniciar outra solicitação.',
  ],
  'problem.access.mailboxResultUncertain': [
    'El buzón puede haber cambiado, pero el resultado guardado no está disponible. Comprueba la cuenta antes de reintentar con la misma referencia.',
    'A caixa de correio pode ter mudado, mas o resultado salvo não está disponível. Verifique a conta antes de tentar novamente com a mesma referência.',
  ],
  'problem.access.mailboxRoleInvalid': [
    'Elige un rol de portal permitido para este buzón.',
    'Escolha uma função do portal permitida para esta caixa de correio.',
  ],
  'problem.access.mailboxSelectionDuplicate': [
    'Seleccionaste el mismo buzón más de una vez. Deja una sola selección por correo.',
    'A mesma caixa de correio foi selecionada mais de uma vez. Mantenha uma seleção por e-mail.',
  ],
  'problem.access.mailboxSelectionRequired': [
    'Elige al menos un buzón.',
    'Escolha pelo menos uma caixa de correio.',
  ],
  'problem.access.mailboxServiceConfiguration': [
    'El acceso al servicio de correo no está configurado. Contacta con el propietario antes de reintentar.',
    'O acesso ao serviço de e-mail não está configurado. Entre em contato com o proprietário antes de tentar novamente.',
  ],
  'problem.access.mailboxServicePermission': [
    'Los permisos del servicio de correo impiden este cambio. Contacta con el propietario para revisar el acceso.',
    'As permissões do serviço de e-mail impedem esta alteração. Entre em contato com o proprietário para revisar o acesso.',
  ],
  'problem.access.mailboxServiceUnavailable': [
    'El servicio de correo no está disponible. El cambio puede haberse guardado; comprueba el directorio antes de reintentar con la misma referencia.',
    'O serviço de e-mail está indisponível. A alteração pode ter sido salva; verifique o diretório antes de tentar novamente com a mesma referência.',
  ],
  'problem.access.ownerIdentityConflict': [
    'Hay que revisar los registros de identidad del propietario antes de continuar la sincronización de buzones.',
    'Os registros de identidade do proprietário precisam de revisão antes de continuar a sincronização das caixas de correio.',
  ],
  'problem.access.ownerMailboxMissing': [
    'Falta el buzón del propietario designado. Revisa el directorio antes de sincronizar.',
    'A caixa de correio do proprietário designado está ausente. Revise o diretório antes de sincronizar.',
  ],
  'problem.access.ownerRequired': [
    'Solo un propietario puede cambiar el acceso de invitaciones o buzones. Contacta con un propietario.',
    'Somente um proprietário pode alterar o acesso de convites ou caixas de correio. Entre em contato com um proprietário.',
  ],
  'A billing contact name or billing email is required': [
    'Indica un nombre de contacto o un correo de facturación.',
    'Informe um nome de contato ou um e-mail de faturamento.',
  ],
  'A reason is required': ['Indica un motivo.', 'Informe um motivo.'],
  'An overtime threshold is required when overtime is enabled': [
    'Indica el umbral de horas extras al activar las horas extras.',
    'Informe o limite de horas extras ao ativar as horas extras.',
  ],
  'Availability end must follow start': [
    'El fin de la disponibilidad debe ser posterior al inicio.',
    'O fim da disponibilidade deve ser posterior ao início.',
  ],
  'Availability id and version are required together': [
    'Indica juntos el identificador y la versión de la disponibilidad.',
    'Informe juntos o identificador e a versão da disponibilidade.',
  ],
  'Break minutes require a time interval': [
    'Indica un intervalo horario para registrar minutos de pausa.',
    'Informe um intervalo de horário para registrar minutos de pausa.',
  ],
  'Break must leave positive working time': [
    'La pausa debe dejar tiempo de trabajo positivo.',
    'A pausa deve deixar tempo de trabalho positivo.',
  ],
  'Effective to must follow effective from': [
    'La fecha de fin de vigencia debe ser posterior a la de inicio.',
    'O fim da vigência deve ser posterior ao início.',
  ],
  'End time must be later on the same day': [
    'La hora de fin debe ser posterior a la de inicio en el mismo día.',
    'O horário de término deve ser posterior ao início no mesmo dia.',
  ],
  'Minutes are required when no time interval is provided': [
    'Indica los minutos si no introduces un intervalo horario.',
    'Informe os minutos se não houver um intervalo de horário.',
  ],
  'Safety-impacting changes require rollback detail': [
    'Los cambios que afectan a la seguridad requieren instrucciones de reversión.',
    'Alterações que afetam a segurança exigem instruções de reversão.',
  ],
  'Safety-impacting changes require validation detail': [
    'Los cambios que afectan a la seguridad requieren detalles de validación.',
    'Alterações que afetam a segurança exigem detalhes de validação.',
  ],
  'Start and end time are required together': [
    'Indica juntas las horas de inicio y fin.',
    'Informe juntos os horários de início e término.',
  ],
  'The overtime threshold must be empty when overtime is disabled': [
    'Deja vacío el umbral de horas extras si están desactivadas.',
    'Deixe o limite de horas extras vazio quando estiverem desativadas.',
  ],
  'Review the billing period dates.': [
    'Revisa las fechas del período de facturación.',
    'Revise as datas do período de faturamento.',
  ],
  'Enter an amount within the available balance.': [
    'Introduce un importe dentro del saldo disponible.',
    'Informe um valor dentro do saldo disponível.',
  ],
  'Use no more than 200 characters.': [
    'Usa como máximo 200 caracteres.',
    'Use no máximo 200 caracteres.',
  ],
  'Choose a date on or after the payment date and no later than today.': [
    'Elige una fecha igual o posterior al pago y no posterior a hoy.',
    'Escolha uma data igual ou posterior ao pagamento e não posterior a hoje.',
  ],
  'Choose a date on or after invoice issue and no later than today.': [
    'Elige una fecha igual o posterior a la emisión de la factura y no posterior a hoy.',
    'Escolha uma data igual ou posterior à emissão da fatura e não posterior a hoje.',
  ],
  'Choose a later end date.': [
    'Elige una fecha de fin posterior.',
    'Escolha uma data de término posterior.',
  ],
  'problem.billing.invoiceNotFound': [
    'Esta factura ya no está disponible. Revisa el registro de facturas antes de continuar.',
    'Esta fatura não está mais disponível. Revise o registro de faturas antes de continuar.',
  ],
  'problem.billing.packNotFound': [
    'Este paquete contable ya no está disponible. Actualiza la lista de paquetes antes de continuar.',
    'Este pacote contábil não está mais disponível. Atualize a lista de pacotes antes de continuar.',
  ],
  'problem.billing.periodInvalid': [
    'El período de facturación está invertido o no coincide con la periodicidad de la serie. Revisa las fechas y la serie seleccionadas.',
    'O período de faturamento está invertido ou não corresponde à periodicidade da série. Revise as datas e a série selecionadas.',
  ],
  'problem.billing.milestoneCurrencyMismatch': [
    'Un hito usa una moneda distinta de la serie de facturación. Pide a Finanzas que revise el hito y la configuración de la serie.',
    'Um marco usa uma moeda diferente da série de faturamento. Peça à equipe financeira para revisar o marco e a configuração da série.',
  ],
  'problem.billing.sourceAlreadyReserved': [
    'Una fuente seleccionada ya está reservada para otra factura. Revisa la factura actual y la asignación de fuentes.',
    'Uma fonte selecionada já está reservada para outra fatura. Revise a fatura atual e a alocação das fontes.',
  ],
  'problem.billing.clientRateChanged': [
    'La tarifa del cliente cambió mientras se preparaba esta factura. Pide a Finanzas que revise la tarifa actual antes de crear otro borrador.',
    'A tarifa do cliente mudou durante a preparação desta fatura. Peça à equipe financeira para revisar a tarifa atual antes de criar outro rascunho.',
  ],
  'problem.billing.issueEvidenceIncomplete': [
    'Los justificantes de origen de la factura están incompletos o ya no coinciden con su versión guardada. Revisa la factura antes de emitirla.',
    'As evidências de origem da fatura estão incompletas ou não correspondem mais à versão salva. Revise a fatura antes de emiti-la.',
  ],
  'problem.billing.recalculationNotApplied': [
    'El recálculo no pudo conservar todas las fuentes aprobadas. La aprobación anterior sigue vigente; revísala antes de intentarlo de nuevo.',
    'O recálculo não conseguiu preservar todas as fontes aprovadas. A aprovação anterior permanece válida; revise-a antes de tentar novamente.',
  ],
  'problem.billing.packRevisionStale': [
    'El paquete contable ya no refleja las fuentes actuales ni una revisión canónica válida. Crea y revisa una revisión actual antes de finalizar.',
    'O pacote contábil não reflete mais as fontes atuais nem uma revisão canônica válida. Crie e revise uma revisão atual antes de finalizar.',
  ],
  'problem.billing.packReconciliationBlocked': [
    'El paquete contable no cuadra. Revisa sus comprobaciones y registros de origen antes de finalizar.',
    'O pacote contábil não concilia. Revise as verificações e os registros de origem antes de finalizar.',
  ],
  'problem.billing.packArtifactsPending': [
    'Los archivos del paquete contable siguen en cola o procesándose. Comprueba el estado del paquete antes de finalizar o volver a intentarlo.',
    'Os arquivos do pacote contábil ainda estão na fila ou em processamento. Verifique o status do pacote antes de finalizar ou tentar novamente.',
  ],
  'problem.billing.packExportsRequired': [
    'Las exportaciones necesarias del paquete contable no están listas: {formats}. Revisa cada archivo antes de finalizar.',
    'As exportações obrigatórias do pacote contábil não estão prontas: {formats}. Revise cada arquivo antes de finalizar.',
  ],
  'problem.billing.packNotReviewable': [
    'Este paquete contable ya no se puede revisar en su estado actual. Comprueba su estado antes de solicitar otra finalización.',
    'Este pacote contábil não está mais em um estado que permita revisão. Verifique seu estado atual antes de solicitar outra finalização.',
  ],
  'problem.billing.paymentAmountInvalid': [
    'El importe debe ser positivo y no puede superar el saldo disponible de la factura o el pago. Revisa el libro de pagos e introduce un importe permitido.',
    'O valor deve ser positivo e não pode superar o saldo disponível da fatura ou do pagamento. Revise o livro de pagamentos e informe um valor permitido.',
  ],
  'problem.billing.paymentExceedsBalance': [
    'Este pago supera el saldo disponible actual de la factura. Revisa el libro de pagos actualizado e introduce un importe dentro de ese saldo.',
    'Este pagamento supera o saldo atualmente disponível da fatura. Revise o registro de pagamentos atualizado e informe um valor dentro desse saldo.',
  ],
  'problem.billing.paymentPositiveRequired': [
    'Introduce un importe de pago mayor que cero antes de registrarlo.',
    'Informe um valor de pagamento maior que zero antes de registrá-lo.',
  ],
  'problem.billing.reversalPositiveRequired': [
    'Introduce un importe de reversión mayor que cero antes de registrarla.',
    'Informe um valor de estorno maior que zero antes de registrá-lo.',
  ],
  'problem.billing.reversalExceedsRemaining': [
    'Esta reversión supera el importe que aún se puede revertir de este pago. Revisa su historial actualizado e introduce un importe dentro del saldo restante.',
    'Este estorno supera o valor que ainda pode ser estornado deste pagamento. Revise o histórico atualizado e informe um valor dentro do saldo restante.',
  ],
  'problem.billing.reversalRemainingLabel': [
    'Importe disponible para revertir',
    'Valor disponível para estornar',
  ],
  'problem.billing.reversalNoRemaining': [
    'No queda importe de este pago para revertir. Revisa el libro de pagos actualizado antes de crear otra reversión.',
    'Não resta valor deste pagamento para estornar. Revise o registro de pagamentos atualizado antes de criar outro estorno.',
  ],
  'problem.billing.paymentReferenceInvalid': [
    'La referencia del pago no puede superar los 200 caracteres.',
    'A referência do pagamento não pode ter mais de 200 caracteres.',
  ],
  'problem.billing.paymentDateInvalid': [
    'La fecha del pago debe estar entre la emisión de la factura y hoy. Una reversión no puede ser anterior al pago.',
    'A data do pagamento deve estar entre a emissão da fatura e hoje. Um estorno não pode ser anterior ao pagamento.',
  ],
  'problem.billing.paymentProvenanceBlocked': [
    'A la factura o al pago le faltan justificantes financieros obligatorios. Pide a Finanzas que revise el historial antes de registrar otra operación.',
    'Faltam evidências financeiras obrigatórias da fatura ou do pagamento. Peça à equipe financeira para revisar o histórico antes de outro lançamento.',
  ],
  'problem.billing.paymentInvoiceUnavailable': [
    'El pago requiere una factura emitida en la misma moneda, o un pago activo para revertir. Revisa el estado actual del libro de pagos.',
    'O pagamento exige uma fatura emitida na mesma moeda ou um pagamento ativo para estornar. Revise o estado atual do livro de pagamentos.',
  ],
  'problem.billing.paymentRequestInvalid': [
    'A esta solicitud de pago le falta una clave de solicitud válida o el motivo de reversión. Revisa el registro antes de enviarla de nuevo.',
    'Esta solicitação de pagamento não tem uma chave de solicitação válida ou um motivo de estorno. Revise o registro antes de enviar novamente.',
  ],
  'problem.billing.emailRecipientInvalid': [
    'Introduce un correo válido del destinatario de la factura antes de solicitar el envío.',
    'Informe um e-mail válido do destinatário da fatura antes de solicitar o envio.',
  ],
  'problem.billing.emailConfirmationRequired': [
    'Confirma el destinatario antes de solicitar el envío de la factura por correo.',
    'Confirme o destinatário antes de solicitar o envio da fatura por e-mail.',
  ],
  'problem.billing.emailPdfUnavailable': [
    'El PDF de la factura emitida no está listo, supera el límite de tamaño del correo o no pasó la verificación de integridad. Revisa el estado del archivo antes de solicitar el envío.',
    'O PDF da fatura emitida não está pronto, excede o limite de tamanho do e-mail ou falhou na verificação de integridade. Revise o status do arquivo antes de solicitar o envio.',
  ],
  'problem.billing.deleteReasonInvalid': [
    'El motivo es opcional. Puedes usar hasta 2000 caracteres.',
    'O motivo é opcional. Use até 2000 caracteres.',
  ],
  'problem.billing.deleteInvoiceIssued': [
    'Esta factura tiene historial de emisión o bloqueo y no se puede descartar. Revísala y usa un proceso autorizado de anulación o ajuste cuando corresponda.',
    'Esta fatura tem histórico de emissão ou bloqueio e não pode ser descartada. Revise-a e use um processo autorizado de anulação ou ajuste quando permitido.',
  ],
  'problem.billing.deleteVersionedPdf': [
    'Esta factura tiene un PDF versionado que debe conservarse. Revisa la factura y crea un reemplazo autorizado si necesita corrección.',
    'Esta fatura tem um PDF versionado que deve ser preservado. Revise a fatura e crie uma substituição autorizada se precisar de correção.',
  ],
  'problem.billing.deleteFinancialActivity': [
    'Esta factura tiene ajustes o pagos, por lo que no se puede descartar. Revisa su libro y usa un proceso de corrección autorizado.',
    'Esta fatura tem ajustes ou pagamentos, por isso não pode ser descartada. Revise o razão e use um processo de correção autorizado.',
  ],
  'problem.billing.deleteSourcesFinalized': [
    'Los registros de origen de la factura están finalizados y no pueden liberarse eliminándola. Revisa su estado actual y usa un proceso de corrección autorizado.',
    'Os registros de origem da fatura estão finalizados e não podem ser liberados por exclusão. Revise o status atual e use um processo de correção autorizado.',
  ],
  'problem.billing.deletePeriodShared': [
    'Otra factura comparte este período de facturación; eliminar esta podría liberar reservas de origen compartidas. Revisa ambas facturas antes de corregirlas.',
    'Outra fatura compartilha este período de faturamento; excluir esta pode liberar reservas de origem compartilhadas. Revise ambas as faturas antes de corrigir.',
  ],
  'problem.billing.deleteRecordChanged': [
    'Esta factura cambió mientras la revisabas. Vuelve a cargarla y revisa su versión actual antes de decidir si descartarla.',
    'Esta fatura mudou enquanto você a revisava. Recarregue e revise a versão atual antes de decidir se deve descartá-la.',
  ],
  'problem.billing.deleteSourceLinesReserved': [
    'Este borrador todavía reserva líneas de origen y no se puede eliminar. Revisa la factura y sustitúyela mediante el proceso de corrección permitido.',
    'Este rascunho ainda reserva linhas de origem e não pode ser excluído. Revise a fatura e substitua-a pelo fluxo de correção permitido.',
  ],
  'problem.billing.emailPdfNotReady': [
    'El envío por correo requiere una factura emitida con un PDF listo. Revisa el estado de la factura y del PDF antes de volver a intentarlo.',
    'O envio por e-mail exige uma fatura emitida com PDF pronto. Revise o status da fatura e do PDF antes de tentar novamente.',
  ],
  'problem.billing.emailPdfTooLarge': [
    'El PDF de la factura supera el límite de 20 MB para correo. Pide a Finanzas otro método de entrega permitido sin alterar la factura emitida.',
    'O PDF da fatura excede o limite de 20 MB para e-mail. Peça à equipe de Finanças outro método de entrega permitido sem alterar a fatura emitida.',
  ],
  'problem.billing.emailPdfIntegrityFailed': [
    'El PDF de la factura no superó la verificación de integridad. No lo envíes; pide a Finanzas que revise el archivo y sus opciones de recuperación.',
    'O PDF da fatura falhou na verificação de integridade. Não o envie; peça à equipe de Finanças que revise o arquivo e as opções de recuperação.',
  ],
  'problem.billing.emailDeliveryUncertain': [
    'Ya hay una solicitud de entrega incierta para esta factura, destinatario y PDF. Comprueba su estado en el servidor de correo antes de elegir otro método de entrega; enviar este formulario de nuevo no creará otro correo.',
    'Já existe uma solicitação de entrega incerta para esta fatura, destinatário e PDF. Verifique o status no servidor de e-mail antes de escolher outro método de entrega; enviar este formulário novamente não criará outro e-mail.',
  ],
  'problem.client.adminRequired': [
    'No puedes cambiar los clientes con este acceso. Consulta a un propietario o administrador de finanzas.',
    'Você não pode alterar clientes com este acesso. Contate um proprietário ou administrador financeiro.',
  ],
  'problem.project.adminRequired': [
    'No puedes cambiar la configuración del proyecto con este acceso. Consulta a un propietario o administrador de finanzas.',
    'Você não pode alterar as configurações do projeto com este acesso. Contate um proprietário ou administrador financeiro.',
  ],
  'problem.assignment.adminRequired': [
    'No puedes cambiar esta asignación con tu acceso actual. Consulta al responsable del proyecto.',
    'Você não pode alterar esta atribuição com seu acesso atual. Contate o responsável pelo projeto.',
  ],
  'problem.assignment.managerScopeEnded': [
    'Tu asignación al proyecto ya no está vigente. Consulta al responsable del proyecto antes de hacer cambios.',
    'Sua atribuição ao projeto não está mais vigente. Contate o responsável pelo projeto antes de fazer alterações.',
  ],
  'problem.project.scheduleAdminRequired': [
    'No puedes cambiar el calendario de este proyecto con tu acceso actual. Consulta al responsable del proyecto.',
    'Você não pode alterar o cronograma deste projeto com seu acesso atual. Contate o responsável pelo projeto.',
  ],
  'problem.client.billingAddressRequired': [
    'Introduce una dirección de facturación antes de guardar el cliente.',
    'Informe um endereço de cobrança antes de salvar o cliente.',
  ],
  'problem.client.billingEmailInvalid': [
    'Introduce un correo de facturación válido o un nombre de contacto de facturación.',
    'Informe um e-mail de cobrança válido ou um nome de contato de cobrança.',
  ],
  'problem.client.billingIdentityRequired': [
    'Introduce un correo o un nombre de contacto de facturación antes de guardar el cliente.',
    'Informe um e-mail ou um nome de contato de cobrança antes de salvar o cliente.',
  ],
  'problem.client.billingContactNameTooLong': [
    'Reduce el nombre del contacto de facturación a 160 caracteres o menos.',
    'Reduza o nome do contato de cobrança para 160 caracteres ou menos.',
  ],
  'problem.client.poReferenceTooLong': [
    'Reduce la referencia o pedido de compra a 200 caracteres o menos.',
    'Reduza a referência ou pedido de compra para 200 caracteres ou menos.',
  ],
  'problem.client.notesTooLong': [
    'Reduce las notas del cliente a 5000 caracteres o menos.',
    'Reduza as observações do cliente para 5.000 caracteres ou menos.',
  ],
  'problem.client.paymentTermsInvalid': [
    'Introduce el plazo de pago como un número entero de 0 a 365 días.',
    'Informe o prazo de pagamento como um número inteiro de 0 a 365 dias.',
  ],
  'problem.client.unavailable': [
    'Este cliente ya no está disponible. Revisa la lista de clientes antes de continuar.',
    'Este cliente não está mais disponível. Revise a lista de clientes antes de continuar.',
  ],
  'problem.client.contactUnavailable': [
    'Este contacto ya no está disponible. Revisa los contactos del cliente antes de continuar.',
    'Este contato não está mais disponível. Revise os contatos do cliente antes de continuar.',
  ],
  'problem.client.contactStale': [
    'Este contacto cambió antes de eliminarlo. Revisa el contacto actual antes de intentarlo de nuevo.',
    'Este contato mudou antes da exclusão. Revise o contato atual antes de tentar novamente.',
  ],
  'problem.project.unavailable': [
    'Este proyecto ya no está disponible. Revisa la lista de proyectos antes de continuar.',
    'Este projeto não está mais disponível. Revise a lista de projetos antes de continuar.',
  ],
  'problem.project.expectedHoursInvalid': [
    'Introduce las horas de trabajo previstas entre 0 y 24 para cada día.',
    'Informe as horas de trabalho previstas entre 0 e 24 para cada dia.',
  ],
  'problem.project.clientDailyMinimumInvalid': [
    'Introduce un mínimo diario de facturación al cliente entre 0 y 24 horas; esto no cambia el pago al trabajador.',
    'Informe um mínimo diário de cobrança ao cliente entre 0 e 24 horas; isso não altera o pagamento ao trabalhador.',
  ],
  'problem.project.dateRangeInvalid': [
    'La fecha de fin prevista debe ser igual o posterior al inicio del proyecto. Revisa las fechas.',
    'A data de término planejada deve ser igual ou posterior ao início do projeto. Revise as datas.',
  ],
  'problem.project.budgetNegative': [
    'Los presupuestos del proyecto no pueden ser negativos. Revisa los importes.',
    'Os orçamentos do projeto não podem ser negativos. Revise os valores.',
  ],
  'problem.project.laborBudgetInvalid': [
    'Introduce horas presupuestadas de mano de obra no negativas.',
    'Informe horas orçadas de mão de obra não negativas.',
  ],
  'problem.project.costCenterFormat': [
    'Termina el código de centro de coste con dígitos para poder crear un número de proyecto.',
    'Termine o código do centro de custo com dígitos para que um número de projeto possa ser criado.',
  ],
  'problem.project.costCenterDuplicate': [
    'Este cliente ya tiene un proyecto con ese código de centro de coste. Elige otro código.',
    'Este cliente já tem um projeto com esse código de centro de custo. Escolha outro código.',
  ],
  'problem.project.numberLockedByInvoice': [
    'Una factura ya usa este número de proyecto. Conserva el código de centro de coste actual y revisa el proyecto.',
    'Uma fatura já usa este número de projeto. Mantenha o código atual do centro de custo e revise o projeto.',
  ],
  'problem.project.commercialModelInvalid': [
    'Elige un modelo comercial admitido para este proyecto.',
    'Escolha um modelo comercial aceito para este projeto.',
  ],
  'problem.milestone.amountInvalid': [
    'Introduce un importe de hito superior a cero.',
    'Informe um valor de marco maior que zero.',
  ],
  'problem.project.scheduleBlockedStatus': [
    'Solo se permiten calendarios en proyectos activos, planificados o pausados. Revisa el estado del proyecto.',
    'Cronogramas só são permitidos em projetos ativos, planejados ou pausados. Revise o status do projeto.',
  ],
  'problem.project.scheduleMinutesInvalid': [
    'Introduce las horas programadas de cada día entre 0 y 24.',
    'Informe as horas programadas de cada dia entre 0 e 24.',
  ],
  'problem.assignment.unavailable': [
    'Esta asignación ya no está disponible. Revisa las asignaciones actuales del proyecto.',
    'Esta atribuição não está mais disponível. Revise as atribuições atuais do projeto.',
  ],
  'problem.assignment.startDateInvalid': [
    'Introduce una fecha de inicio válida para la asignación con formato AAAA-MM-DD.',
    'Informe uma data de início válida para a atribuição no formato AAAA-MM-DD.',
  ],
  'problem.assignment.endDateInvalid': [
    'Introduce una fecha de fin válida para la asignación con formato AAAA-MM-DD.',
    'Informe uma data de fim válida para a atribuição no formato AAAA-MM-DD.',
  ],
  'problem.assignment.dateRangeInvalid': [
    'La fecha de fin de la asignación debe ser igual o posterior a la de inicio. Revisa las fechas.',
    'A data de término da atribuição deve ser igual ou posterior à data de início. Revise as datas.',
  ],
  'problem.assignment.removalFutureDate': [
    'La eliminación inmediata no puede usar una fecha de fin futura. Elige hoy o una fecha anterior.',
    'A remoção imediata não pode usar uma data de término futura. Escolha hoje ou uma data anterior.',
  ],
  'problem.assignment.plannedMinutesInvalid': [
    'Introduce horas planificadas no negativas.',
    'Informe horas planejadas não negativas.',
  ],
  'problem.assignment.versionRequired': [
    'Esta asignación necesita una versión actual. Revísala antes de guardar.',
    'Esta atribuição precisa de uma versão atual. Revise-a antes de salvar.',
  ],
  'problem.project.initialWorkerLimit': [
    'Selecciona como máximo 100 trabajadores al crear el proyecto.',
    'Selecione no máximo 100 trabalhadores ao criar o projeto.',
  ],
  'problem.project.managerHistoryConflict': [
    'El historial de asignación del responsable del proyecto requiere revisión antes de guardar este cambio. Consulta a un propietario.',
    'O histórico de atribuição do responsável pelo projeto precisa de revisão antes de salvar esta alteração. Contate um proprietário.',
  ],
  'problem.project.managerAssignmentStale': [
    'La asignación del responsable del proyecto cambió mientras editabas. Revisa el proyecto actual antes de guardar de nuevo.',
    'A atribuição do responsável pelo projeto mudou enquanto você editava. Revise o projeto atual antes de salvar novamente.',
  ],
  'problem.project.numberFieldInvalid': [
    'Introduce un número entero o importe válido en el campo del proyecto señalado.',
    'Informe um número inteiro ou valor válido no campo destacado do projeto.',
  ],
  'problem.project.hoursFieldInvalid': [
    'Introduce entre 0 y 24 horas en el campo del proyecto señalado.',
    'Informe entre 0 e 24 horas no campo destacado do projeto.',
  ],
  'Contact the project owner': [
    'Consulta al responsable del proyecto',
    'Contate o responsável pelo projeto',
  ],
  'Previously selected project': [
    'Proyecto seleccionado anteriormente',
    'Projeto selecionado anteriormente',
  ],
  'Previously selected worker': [
    'Trabajador seleccionado anteriormente',
    'Trabalhador selecionado anteriormente',
  ],
  'Review availability dates': [
    'Revisar fechas de disponibilidad',
    'Revisar datas de disponibilidade',
  ],
  'Review available projects': ['Revisar proyectos disponibles', 'Revisar projetos disponíveis'],
  'Review available workers': [
    'Revisar trabajadores disponibles',
    'Revisar trabalhadores disponíveis',
  ],
  'Review current expertise': ['Revisar especialidades actuales', 'Revisar especialidades atuais'],
  'Review current planning': ['Revisar planificación actual', 'Revisar planejamento atual'],
  'Review expertise fields': ['Revisar campos de especialidad', 'Revisar campos de especialidade'],
  'Review project status': ['Revisar estado del proyecto', 'Revisar estado do projeto'],
  'Review the planning fields': [
    'Revisar campos de planificación',
    'Revisar campos de planejamento',
  ],
  'Review updated availability': [
    'Revisar disponibilidad actualizada',
    'Revisar disponibilidade atualizada',
  ],
  'Review worker assignments': [
    'Revisar asignaciones de trabajadores',
    'Revisar atribuições dos trabalhadores',
  ],
  'Review your expertise': ['Revisar tus especialidades', 'Revisar suas especialidades'],
  'Unavailable for planning': [
    'No disponible para planificación',
    'Indisponível para planejamento',
  ],
  'Unavailable for these dates': [
    'No disponible para estas fechas',
    'Indisponível para estas datas',
  ],
  'Your signed PDF is ready. Review the signer details and complete sign-off without uploading it again.':
    [
      'El PDF firmado está listo. Revisa los datos de la persona firmante y completa la conformidad sin volver a subirlo.',
      'O PDF assinado está pronto. Revise os dados do signatário e conclua a aprovação sem enviá-lo novamente.',
    ],
  'Your signed PDF is ready. Review the attachment reason and complete sign-off without uploading it again.':
    [
      'El PDF firmado está listo. Revisa el motivo del archivo y completa la conformidad sin volver a subirlo.',
      'O PDF assinado está pronto. Revise o motivo do anexo e conclua a aprovação sem enviá-lo novamente.',
    ],
  'Complete sign-off with saved PDF': [
    'Completar conformidad con el PDF guardado',
    'Concluir aprovação com o PDF salvo',
  ],
  'Attach saved signed-copy evidence': [
    'Adjuntar copia firmada guardada',
    'Anexar cópia assinada salva',
  ],
  'Signature date must be a real date not in the future': [
    'La fecha de firma debe ser una fecha real y no futura.',
    'A data da assinatura deve ser uma data válida e não futura.',
  ],
  'Please select a complete PDF file up to 20 MB.': [
    'Selecciona un archivo PDF completo de hasta 20 MB.',
    'Selecione um arquivo PDF completo de até 20 MB.',
  ],
  'Select a complete PDF file.': [
    'Selecciona un archivo PDF completo.',
    'Selecione um arquivo PDF completo.',
  ],
  'Only worker-paid expenses can reimburse a worker': [
    'Solo se puede reembolsar a un trabajador por gastos que haya pagado.',
    'Só é possível reembolsar um trabalhador por despesas que ele pagou.',
  ],
  'Client-paid expenses require client-direct recovery': [
    'Los gastos pagados por el cliente requieren recuperación directa del cliente.',
    'Despesas pagas pelo cliente exigem recuperação direta do cliente.',
  ],
  'A positive markup percentage is required': [
    'Introduce un porcentaje de recargo superior a cero.',
    'Informe uma porcentagem de acréscimo maior que zero.',
  ],
  'Markup is only available with markup recovery': [
    'El recargo solo está disponible con recuperación mediante recargo.',
    'O acréscimo só está disponível com recuperação por acréscimo.',
  ],
  'Choose a labor cadence anchor date': [
    'Elige una fecha de referencia para la periodicidad de mano de obra.',
    'Escolha uma data de referência para a periodicidade da mão de obra.',
  ],
  'Choose an expense cadence anchor date': [
    'Elige una fecha de referencia para la periodicidad de gastos.',
    'Escolha uma data de referência para a periodicidade das despesas.',
  ],
  'Use at least two characters for the template name': [
    'Usa al menos dos caracteres para el nombre de la plantilla.',
    'Use pelo menos dois caracteres para o nome do modelo.',
  ],
  'Invalid date': ['Fecha no válida.', 'Data inválida.'],
  'problem.remedy.reviewAvailability': [
    'Revisar disponibilidad actualizada',
    'Revisar disponibilidade atualizada',
  ],
  'problem.remedy.reviewAvailabilityDates': [
    'Revisar fechas de disponibilidad',
    'Revisar datas de disponibilidade',
  ],
  'Review updated expense': ['Revisar gasto actualizado', 'Revisar despesa atualizada'],
  'Review updated report': ['Revisar informe actualizado', 'Revisar relatório atualizado'],
  'Review updated time entry': [
    'Revisar registro de horas actualizado',
    'Revisar registro de horas atualizado',
  ],
  'Previously selected project is no longer available': [
    'El proyecto seleccionado anteriormente ya no está disponible',
    'O projeto selecionado anteriormente não está mais disponível',
  ],
  'Review report corrections': [
    'Revisar correcciones del informe',
    'Revisar correções do relatório',
  ],
  'Contact Finance for an audited adjustment.': [
    'Consulta a Finanzas para un ajuste auditado.',
    'Contate a equipe de Finanças para um ajuste auditado.',
  ],
  'Review time entries': ['Revisar registros de horas', 'Revisar registros de horas'],
  'Review updated week': ['Revisar semana actualizada', 'Revisar semana atualizada'],
  'Review worker assignment': [
    'Revisar asignación del trabajador',
    'Revisar atribuição do trabalhador',
  ],
  'Current status': ['Estado actual', 'Situação atual'],
  'problem.notification.invalidLink': [
    'El enlace de esta notificación no es válido. Ábrela desde la bandeja de actividad.',
    'O link desta notificação é inválido. Abra-a pela caixa de atividades.',
  ],
  'problem.notification.invalidForm': [
    'No se pudo leer el formulario de la notificación. Ábrela desde la bandeja de actividad e inténtalo de nuevo.',
    'Não foi possível ler o formulário da notificação. Abra-a pela caixa de atividades e tente novamente.',
  ],
  'problem.approval.formUnreadable': [
    'No se pudo leer el formulario de revisión. Abre la cola de aprobaciones e inténtalo de nuevo.',
    'Não foi possível ler o formulário de revisão. Abra a fila de aprovações e tente novamente.',
  ],
  'problem.notification.unavailable': [
    'Esta notificación ya no está disponible. Vuelve a la bandeja de actividad.',
    'Esta notificação não está mais disponível. Volte à caixa de atividades.',
  ],
  'problem.auth.signInRateLimited': [
    'Demasiados intentos de inicio de sesión. Espera {retryAfterSeconds} segundos antes de volver a intentarlo.',
    'Muitas tentativas de acesso. Aguarde {retryAfterSeconds} segundos antes de tentar novamente.',
  ],
  'problem.auth.requestRateLimited': [
    'Demasiadas solicitudes de autenticación. Espera {retryAfterSeconds} segundos antes de volver a intentarlo.',
    'Muitas solicitações de autenticação. Aguarde {retryAfterSeconds} segundos antes de tentar novamente.',
  ],
  'problem.help.manualSignInRequired': [
    'Tu sesión terminó. Inicia sesión de nuevo para descargar esta guía.',
    'Sua sessão terminou. Entre novamente para baixar este guia.',
  ],
  'problem.help.manualUnavailable': [
    'Esta guía no está disponible para tu cuenta. Vuelve a la biblioteca de ayuda o consulta a un administrador sobre tu acceso.',
    'Este guia não está disponível para sua conta. Volte à biblioteca de ajuda ou consulte um administrador sobre seu acesso.',
  ],
  'problem.help.manualLanguageUnsupported': [
    'Este idioma no está disponible para esta guía. Vuelve a la biblioteca de ayuda y elige un idioma disponible.',
    'Este idioma não está disponível para este guia. Volte à biblioteca de ajuda e escolha um idioma disponível.',
  ],
  'problem.help.manualDownloadUnavailable': [
    'No se pudo preparar esta guía. No se cambió nada; vuelve a intentar la descarga.',
    'Não foi possível preparar este guia. Nada foi alterado; tente baixar novamente.',
  ],
  'problem.closeout.financeRoleRequired': [
    'Se requiere un rol activo de Finanzas o Propietario para gestionar el cierre del proyecto.',
    'É necessária uma função ativa de Finanças ou Proprietário para gerenciar o encerramento do projeto.',
  ],
  'problem.closeout.sessionExpired': [
    'Tu sesión terminó antes de guardar este cambio de cierre. Inicia sesión de nuevo y revisa el cierre actual.',
    'Sua sessão terminou antes de salvar esta alteração do encerramento. Entre novamente e revise o encerramento atual.',
  ],
  'problem.closeout.accountInactive': [
    'Tu cuenta ya no está activa. Contacta con un propietario para revisar el acceso antes de cambiar el cierre.',
    'Sua conta não está mais ativa. Entre em contato com um proprietário para revisar o acesso antes de alterar o encerramento.',
  ],
  'problem.closeout.ownerRoleRequired': [
    'Solo un Propietario activo puede reabrir un proyecto cerrado.',
    'Somente um Proprietário ativo pode reabrir um projeto encerrado.',
  ],
  'problem.closeout.projectNotFound': [
    'Este proyecto ya no está disponible. Revisa la lista de proyectos.',
    'Este projeto não está mais disponível. Revise a lista de projetos.',
  ],
  'problem.closeout.revisionNotFound': [
    'Esta revisión de cierre ya no está disponible. Revisa el cierre actual.',
    'Esta revisão de encerramento não está mais disponível. Revise o encerramento atual.',
  ],
  'problem.closeout.reopenReasonRequired': [
    'El motivo es opcional. Puedes usar hasta 2000 caracteres.',
    'O motivo é opcional. Use até 2000 caracteres.',
  ],
  'problem.closeout.documentSelectionInvalid': [
    'Los documentos seleccionados para el cliente contienen duplicados o superan el número permitido. Revisa la selección.',
    'Os documentos selecionados para o cliente contêm duplicatas ou excedem a quantidade permitida. Revise a seleção.',
  ],
  'problem.closeout.documentUnavailable': [
    'Un documento seleccionado no está disponible o no está autorizado para el cierre del cliente. Revisa la selección.',
    'Um documento selecionado está indisponível ou não está autorizado para o encerramento do cliente. Revise a seleção.',
  ],
  'problem.closeout.packageTooLarge': [
    'El paquete de cierre supera el límite de tamaño. Elige menos documentos o documentos más pequeños.',
    'O pacote de encerramento excede o limite de tamanho. Escolha menos documentos ou documentos menores.',
  ],
  'problem.closeout.clientSnapshotFinancialReview': [
    'La copia para el cliente puede incluir información financiera. Revisa los registros de origen antes de publicarla.',
    'A versão para o cliente pode conter informações financeiras. Revise os registros de origem antes da publicação.',
  ],
  'problem.closeout.clientConfirmationStale': [
    'La copia para el cliente cambió desde la confirmación. Revisa la versión actual y confírmala de nuevo.',
    'A versão para o cliente mudou desde a confirmação. Revise a versão atual e confirme-a novamente.',
  ],
  'problem.closeout.confirmationCheckRequired': [
    'Confirma que revisaste la copia exacta para el cliente antes de continuar.',
    'Confirme que você revisou a versão exata para o cliente antes de continuar.',
  ],
  'problem.closeout.reasonRetained': ['Motivo introducido', 'Motivo informado'],
  'problem.closeout.selectionRetained': [
    'Documentos que seleccionaste',
    'Documentos que você selecionou',
  ],
  'problem.closeout.documentNoLongerAvailable': [
    'Documento que ya no está disponible',
    'Documento que não está mais disponível',
  ],
  'problem.closeout.previousConfirmation': [
    'Marcaste la confirmación para la copia anterior. Revisa la copia actual y vuelve a marcar la casilla.',
    'Você marcou a confirmação para a versão anterior. Revise a versão atual e marque a caixa novamente.',
  ],
  'problem.closeout.confirmationRequired': [
    'Confirma la copia exacta y actual para el cliente antes de finalizar el cierre.',
    'Confirme a versão exata e atual para o cliente antes de finalizar o encerramento.',
  ],
  'problem.closeout.draftAlreadyActive': [
    'Ya hay un borrador de cierre activo. Revísalo antes de continuar.',
    'Já existe um rascunho de encerramento ativo. Revise-o antes de continuar.',
  ],
  'problem.closeout.activeDraftRequired': [
    'Este borrador de cierre ya no está activo. Revisa el cierre actual.',
    'Este rascunho de encerramento não está mais ativo. Revise o encerramento atual.',
  ],
  'problem.closeout.draftChanged': [
    'El cierre cambió mientras este formulario estaba abierto. Revisa el borrador actualizado antes de continuar.',
    'O encerramento mudou enquanto este formulário estava aberto. Revise o rascunho atualizado antes de continuar.',
  ],
  'problem.closeout.reopenUnavailable': [
    'Esta revisión no se puede reabrir porque no es la última revisión final de un proyecto cerrado o ya fue reabierta. Revisa el cierre actual.',
    'Esta revisão não pode ser reaberta porque não é a última revisão final de um projeto encerrado ou já foi reaberta. Revise o encerramento atual.',
  ],
  'problem.closeout.sourceChanged': [
    'Los registros de origen del cierre cambiaron. Revísalos y prepara un nuevo borrador.',
    'Os registros de origem do encerramento mudaram. Revise-os e prepare um novo rascunho.',
  ],
  'problem.closeout.sourceInvalid': [
    'Un registro de origen requerido o una conformidad del cliente aceptada no es válido o está desactualizado. Revisa los registros de origen.',
    'Um registro de origem obrigatório ou uma conformidade do cliente aceita é inválida ou está desatualizada. Revise os registros de origem.',
  ],
  'problem.closeout.documentIntegrityFailed': [
    'Un documento de origen seleccionado no superó la comprobación de almacenamiento o integridad. Revisa los documentos y contacta con un propietario.',
    'Um documento de origem selecionado falhou na verificação de armazenamento ou integridade. Revise os documentos e contate um proprietário.',
  ],
  'problem.closeout.artifactWriteIncomplete': [
    'No se terminó de guardar el archivo de cierre. Comprueba la revisión actual antes de intentarlo de nuevo.',
    'O arquivo de encerramento não terminou de ser gravado. Confira a revisão atual antes de tentar novamente.',
  ],
  'problem.remedy.reviewCloseout': ['Revisar el cierre actual', 'Revisar o encerramento atual'],
  'problem.remedy.reviewCloseoutDocuments': [
    'Revisar los documentos del cierre',
    'Revisar os documentos do encerramento',
  ],
  'problem.remedy.reviewProjects': ['Revisar proyectos', 'Revisar projetos'],
  'problem.finance.policyDuplicateStart': [
    'Ya existe una política de gastos de esta persona que comienza en esta fecha. Revísala antes de añadir otra.',
    'Já existe uma política de despesas desta pessoa com início nesta data. Revise-a antes de adicionar outra.',
  ],
  'problem.finance.policyPeriodOverlap': [
    'Este período de política se solapa con una política existente para la misma persona, pagador y categoría. Revisa los períodos actuales.',
    'Este período da política se sobrepõe a uma política existente para a mesma pessoa, pagador e categoria. Revise os períodos atuais.',
  ],
  'problem.finance.policyEndBeforeStart': [
    'La fecha de fin de la política debe ser igual o posterior a la de inicio.',
    'A data de término da política deve ser igual ou posterior à data de início.',
  ],
  'problem.finance.legacyLegalEntityUnavailable': [
    'La entidad jurídica seleccionada ya no está disponible. Revisa la autoridad emisora actual antes de crear una revisión.',
    'A entidade jurídica selecionada já não está disponível. Revise a autoridade emissora atual antes de criar uma revisão.',
  ],
  'problem.finance.legalEntityBaseCurrencyMismatch': [
    'La moneda de la revisión debe coincidir con la de la entidad jurídica seleccionada. Revisa esa entidad antes de elegir una moneda.',
    'A moeda da revisão deve corresponder à da entidade jurídica selecionada. Revise essa entidade antes de escolher uma moeda.',
  ],
  'problem.finance.legalEntityRevisionDateBeforeTail': [
    'La nueva revisión de la entidad jurídica debe comenzar después del inicio de la revisión actual y fuera de cualquier fecha de fin registrada. Revisa las fechas actuales antes de guardar.',
    'A nova revisão da entidade jurídica deve começar após o início da revisão atual e fora de qualquer data de término registrada. Revise as datas atuais antes de guardar.',
  ],
  'problem.finance.projectIssuerRevisionScopeMismatch': [
    'La revisión de la entidad jurídica emisora seleccionada está fuera de este espacio de trabajo. Elige una revisión disponible para este proyecto.',
    'A revisão da entidade jurídica emissora selecionada está fora deste espaço de trabalho. Escolha uma revisão disponível para este projeto.',
  ],
  'problem.finance.projectIssuerRevisionUnavailable': [
    'La revisión de la entidad jurídica emisora seleccionada ya no está disponible. Revisa las revisiones actuales antes de asignar la autoridad del proyecto.',
    'A revisão da entidade jurídica emissora selecionada já não está disponível. Revise as revisões atuais antes de atribuir a autoridade do projeto.',
  ],
  'problem.finance.projectIssuerStartsBeforeRevision': [
    'La autoridad emisora del proyecto no puede comenzar antes de que entre en vigor la revisión de la entidad jurídica seleccionada. Elige una fecha de inicio posterior.',
    'A autoridade emissora do projeto não pode começar antes da entrada em vigor da revisão da entidade jurídica selecionada. Escolha uma data de início posterior.',
  ],
  'problem.finance.projectIssuerEndsOutsideRevision': [
    'La autoridad emisora del proyecto debe terminar dentro del período de la revisión de la entidad jurídica seleccionada. Introduce una fecha de fin no posterior al fin de la revisión.',
    'A autoridade emissora do projeto deve terminar dentro do período da revisão da entidade jurídica selecionada. Informe uma data de término não posterior ao fim da revisão.',
  ],
  'problem.finance.ruleReferenceUnavailable': [
    'La regla de finanzas seleccionada ya no está disponible. Revisa las reglas actuales antes de cambiarla.',
    'A regra de finanças selecionada já não está disponível. Revise as regras atuais antes de a alterar.',
  ],
  'problem.finance.assignmentCommercialLockedByTime': [
    'Ya se han registrado horas para esta persona en esta asignación. Cambiar sus opciones comerciales podría modificar cómo se paga, factura o contabiliza el coste del trabajo anterior. Configura reglas con fecha de vigencia para el pago al trabajador, la facturación al cliente o el coste interno del trabajo futuro.',
    'Já foram registradas horas para esta pessoa nesta atribuição. Alterar as opções comerciais pode mudar a forma como o trabalho anterior é pago, faturado ou contabilizado como custo. Configure regras com data de vigência para o pagamento ao trabalhador, a faturação ao cliente ou o custo interno do trabalho futuro.',
  ],
  'problem.finance.assignmentCommercialRecordedTime': [
    'Ya hay horas registradas; las opciones comerciales de la asignación están bloqueadas.',
    'Já existem horas registradas; as opções comerciais da atribuição estão bloqueadas.',
  ],
  'problem.finance.assignmentCommercialRuleUnavailable': [
    'Una de las reglas comerciales seleccionadas ya no cubre todo el período y ámbito de esta asignación. Revisa las reglas de facturación al cliente, pago al trabajador y coste interno, y elige una regla disponible.',
    'Uma das regras comerciais selecionadas já não cobre todo o período e escopo desta atribuição. Revise as regras de cobrança ao cliente, pagamento ao trabalhador e custo interno e escolha uma regra disponível.',
  ],
  'problem.finance.assignmentCommercialVersionChanged': [
    'Las opciones comerciales de esta persona cambiaron mientras el formulario estaba abierto. Tus cambios no se guardaron. Revisa las opciones guardadas actualmente antes de decidir si quieres enviar las tuyas.',
    'As opções comerciais desta pessoa mudaram enquanto o formulário estava aberto. As suas alterações não foram guardadas. Revise as opções atualmente guardadas antes de decidir se pretende enviar as suas.',
  ],
  'problem.finance.assignmentCommercialCurrentChoices': [
    'Opciones comerciales guardadas actualmente',
    'Opções comerciais atualmente guardadas',
  ],
  'problem.finance.assignmentCommercialYourChoices': [
    'Opciones que intentaste guardar',
    'Opções que tentou guardar',
  ],
  'problem.finance.assignmentCommercialChoiceChanged': [
    'Difiere de la opción que enviaste',
    'É diferente da opção que enviou',
  ],
  'problem.finance.assignmentCommercialChoiceSame': [
    'Coincide con la opción que enviaste',
    'Corresponde à opção que enviou',
  ],
  'problem.finance.assignmentCommercialReviewStatus': [
    'Las opciones comerciales guardadas actualmente para esta persona pueden diferir de las que enviaste.',
    'As opções comerciais atualmente guardadas para esta pessoa podem ser diferentes das que enviou.',
  ],
  'problem.finance.assignmentCommercialMissingAtDate': [
    'Esta asignación no aparece para la fecha de trabajo seleccionada. Revisa sus fechas actuales en el equipo del proyecto y elige una fecha dentro de la asignación para ver sus opciones comerciales.',
    'Esta atribuição não aparece para a data de trabalho selecionada. Revise as datas atuais na equipe do projeto e escolha uma data dentro da atribuição para ver as suas opções comerciais.',
  ],
  'problem.remedy.reviewAssignmentDates': [
    'Revisar fechas de la asignación',
    'Rever datas da atribuição',
  ],
  'problem.finance.expensePlanningRecordUnavailable': [
    'Este gasto ya no está disponible. No se guardó ninguna fecha de planificación. Revisa la lista actual de gastos de Finanzas y elige un gasto disponible.',
    'Esta despesa já não está disponível. Nenhuma data de planejamento foi guardada. Revise a lista atual de despesas de Finanças e escolha uma despesa disponível.',
  ],
  'problem.finance.expensePlanningAttemptedDates': [
    'Fechas que introdujiste',
    'Datas que introduziu',
  ],
  'problem.remedy.reviewFinanceExpenses': ['Revisar gastos actuales', 'Rever despesas atuais'],
  'problem.finance.assignmentCommercialUnavailableOption': [
    'La regla seleccionada anteriormente ya no está disponible',
    'A regra selecionada anteriormente já não está disponível',
  ],
  'problem.finance.ruleSuccessorScopeChanged': [
    'Una regla sustituta debe conservar el mismo trabajador y ámbito de proyecto. Revisa la regla actual y crea otra para un ámbito diferente.',
    'Uma regra substituta deve manter o mesmo trabalhador e âmbito de projeto. Revise a regra atual e crie outra para um âmbito diferente.',
  ],
  'problem.finance.ruleSuccessorDateInvalid': [
    'La sustitución debe comenzar después del inicio de la regla actual. Revisa su fecha de vigencia y elige una posterior.',
    'A substituição deve começar após o início da regra atual. Revise a data de vigência e escolha uma posterior.',
  ],
  'problem.finance.ruleClosedForSuccessorDate': [
    'La regla actual ya terminó antes de la fecha propuesta para la sustitución. Revisa su período de vigencia antes de crear otra regla.',
    'A regra atual já terminou antes da data proposta para a substituição. Revise o período de vigência antes de criar outra regra.',
  ],
  'problem.finance.ruleChangedWhileSuperseding': [
    'Esta regla de finanzas cambió mientras el formulario estaba abierto. Revisa sus condiciones actuales antes de guardar una sustitución.',
    'Esta regra de finanças mudou enquanto o formulário estava aberto. Revise as condições atuais antes de guardar uma substituição.',
  ],
  'problem.finance.ruleAlreadyInactive': [
    'Esta regla de finanzas ya está desactivada. Revisa las reglas actuales antes de realizar otra acción.',
    'Esta regra de finanças já está desativada. Revise as regras atuais antes de tomar outra medida.',
  ],
  'problem.finance.ruleDeactivationBeforeStart': [
    'Esta regla comienza después de hoy y no puede desactivarse con una fecha de fin anterior. Revisa primero su período de vigencia.',
    'Esta regra começa depois de hoje e não pode ser desativada com uma data de término anterior. Revise primeiro o período de vigência.',
  ],
  'problem.remedy.reviewInternalCostRules': [
    'Revisar las reglas de costes internos',
    'Rever as regras de custos internos',
  ],
  'problem.finance.legalEntityUnavailableOption': [
    'La entidad jurídica elegida ya no está disponible',
    'A entidade jurídica escolhida já não está disponível',
  ],
  'problem.finance.revisionUnavailableOption': [
    'La revisión elegida ya no está disponible',
    'A revisão escolhida já não está disponível',
  ],
  'problem.finance.ruleWorkerUnavailable': [
    'El trabajador o responsable de proyecto seleccionado ya no está activo. Revisa a la persona antes de crear esta regla.',
    'O trabalhador ou gestor de projeto selecionado já não está ativo. Revise a pessoa antes de criar esta regra.',
  ],
  'problem.finance.ruleAssignmentUnavailable': [
    'Este trabajador no tiene una asignación activa al proyecto seleccionado que cubra todo el período de la regla. Revisa las fechas con el propietario del proyecto.',
    'Este trabalhador não tem uma atribuição ativa ao projeto selecionado que cubra todo o período da regra. Revise as datas com o responsável pelo projeto.',
  ],
  'problem.finance.compensationRuleCurrencyMismatch': [
    'La moneda de la remuneración del trabajador debe coincidir con la del proyecto seleccionado. Revisa la moneda del proyecto antes de elegir la moneda de esta regla.',
    'A moeda da remuneração do trabalhador deve corresponder à do projeto selecionado. Revise a moeda do projeto antes de escolher a moeda desta regra.',
  ],
  'problem.finance.internalCostRuleCurrencyMismatch': [
    'La moneda del coste interno debe coincidir con la del proyecto seleccionado. Revisa la moneda del proyecto antes de elegir la moneda de esta regla.',
    'A moeda do custo interno deve corresponder à do projeto selecionado. Revise a moeda do projeto antes de escolher a moeda desta regra.',
  ],
  'problem.finance.clientLaborRateCurrencyMismatch': [
    'La moneda de la tarifa laboral del cliente debe coincidir con la del proyecto seleccionado. Revisa la moneda del proyecto antes de elegir la moneda de esta tarifa.',
    'A moeda da taxa de mão de obra do cliente deve corresponder à do projeto selecionado. Revise a moeda do projeto antes de escolher a moeda desta taxa.',
  ],
  'problem.finance.commercialPolicyDateBeforeTail': [
    'La nueva política comercial debe comenzar después de la fecha de inicio de la política actual. Revisa esa fecha y elige otra posterior.',
    'A nova política comercial deve começar após a data de início da política atual. Revise essa data e escolha uma posterior.',
  ],
  'problem.finance.commercialPolicyChanged': [
    'La política comercial del proyecto cambió mientras este formulario estaba abierto. Revisa las fechas actuales antes de guardar una nueva versión.',
    'A política comercial do projeto mudou enquanto este formulário estava aberto. Revise as datas atuais antes de guardar uma nova versão.',
  ],
  'problem.finance.settlementTimeCorrectionOpen': [
    'Hay una corrección de tiempo pendiente en este período. Revisa el tiempo corregido antes de liquidar la remuneración del trabajador.',
    'Há uma correção de tempo em aberto neste período. Revise o tempo corrigido antes de liquidar a remuneração do trabalhador.',
  ],
  'problem.finance.accountInactive': [
    'Tu cuenta ya no está activa. Pide a un administrador de Finanzas o a un propietario que revise el acceso.',
    'Sua conta não está mais ativa. Peça a um administrador de Finanças ou a um proprietário que revise o acesso.',
  ],
  'problem.finance.settlementPlanningRecordUnavailable': [
    'Esta liquidación de remuneración del trabajador ya no está disponible. Revisa las liquidaciones actuales antes de cambiar la fecha prevista de pago.',
    'Esta liquidação da remuneração do trabalhador não está mais disponível. Revise as liquidações atuais antes de alterar a data prevista de pagamento.',
  ],
  'problem.finance.settlementPlanningChanged': [
    'Esta liquidación cambió mientras se guardaba la fecha prevista de pago. Revisa la liquidación actual antes de volver a intentarlo.',
    'Esta liquidação mudou enquanto a data prevista de pagamento era salva. Revise a liquidação atual antes de tentar novamente.',
  ],
  'problem.finance.settlementReviewBeforeRetry': [
    'Revisa la fecha guardada y la que intentaste guardar antes de elegir una nueva. Este formulario no puede volver a enviarse hasta que revises la liquidación actual.',
    'Revise a data salva e a que você tentou salvar antes de escolher uma nova. Este formulário não pode ser enviado novamente até você revisar a liquidação atual.',
  ],
  'problem.finance.settlementCurrentExpectedDate': [
    'Fecha prevista de pago guardada actualmente',
    'Data prevista de pagamento salva atualmente',
  ],
  'problem.finance.settlementAttemptedExpectedDate': [
    'Fecha que intentaste guardar; no se guardó',
    'Data que você tentou salvar; não foi salva',
  ],
  'problem.finance.noExpectedDate': ['Sin fecha prevista', 'Sem data prevista'],
  'problem.finance.settlementPeriodOrderInvalid': [
    'La fecha de fin del período de liquidación debe ser igual o posterior a la de inicio. Revisa ambas fechas antes de liquidar.',
    'A data final do período de liquidação deve ser igual ou posterior à inicial. Revise ambas as datas antes de liquidar.',
  ],
  'problem.finance.settlementWorkerUnavailable': [
    'El trabajador o responsable de proyecto seleccionado ya no está activo. Pide al propietario del proyecto que revise a esa persona antes de liquidar.',
    'O trabalhador ou gerente de projeto selecionado não está mais ativo. Peça ao proprietário do projeto que revise essa pessoa antes de liquidar.',
  ],
  'problem.finance.settlementAssignmentUnavailable': [
    'El trabajador no tiene una asignación activa para este proyecto y período de liquidación. Pide al propietario del proyecto que revise las fechas de la asignación.',
    'O trabalhador não tem uma atribuição ativa para este projeto e período de liquidação. Peça ao proprietário do projeto que revise as datas da atribuição.',
  ],
  'problem.finance.settlementAssignmentTermsBlocked': [
    'La asignación del proyecto tiene condiciones comerciales en conflicto. Pide al propietario del proyecto que revise las asignaciones activas antes de liquidar.',
    'A atribuição do projeto tem condições comerciais conflitantes. Peça ao proprietário do projeto que revise as atribuições ativas antes de liquidar.',
  ],
  'problem.finance.settlementCompensationTermsBlocked': [
    'La configuración de remuneración del trabajador es ambigua o no está disponible para el tiempo aprobado. Revisa las reglas vigentes y las referencias de asignación antes de liquidar.',
    'A configuração de remuneração do trabalhador é ambígua ou indisponível para o tempo aprovado. Revise as regras vigentes e as referências de atribuição antes de liquidar.',
  ],
  'problem.finance.settlementClientTermsBlocked': [
    'La configuración de tarifas laborales del cliente es ambigua o no está disponible para el tiempo aprobado. Revisa las tarifas vigentes y las referencias de asignación antes de liquidar.',
    'A configuração de taxas de mão de obra do cliente é ambígua ou indisponível para o tempo aprovado. Revise as taxas vigentes e as referências de atribuição antes de liquidar.',
  ],
  'problem.finance.settlementCompensationRuleMissing': [
    'El tiempo aprobado de este período no tiene una regla de remuneración vigente. Configura la regla de pago del trabajador antes de liquidar.',
    'O tempo aprovado neste período não tem uma regra de remuneração vigente. Configure a regra de pagamento do trabalhador antes da liquidação.',
  ],
  'problem.finance.settlementPayCurrencyMismatch': [
    'Una regla de pago está en {currency}, pero la moneda de pago de esta persona en el proyecto es {payCurrency}. Una liquidación es una sola moneda: añade una regla de pago en {payCurrency} (Equipo › persona › Pago del trabajador) o vuelve a poner la moneda de pago en {currency} y liquida de nuevo.',
    'Uma regra de pagamento está em {currency}, mas a moeda de pagamento desta pessoa no projeto é {payCurrency}. Uma liquidação é uma só moeda: adicione uma regra de pagamento em {payCurrency} (Equipe › pessoa › Pagamento do trabalhador) ou volte a moeda de pagamento para {currency} e liquide novamente.',
  ],
  'problem.finance.settlementExtrasCurrencyMismatch': [
    'Los extras del trabajador están guardados en {currency}, pero la moneda de pago de esta persona en el proyecto es {payCurrency}. Abre Equipo › persona › Extras, introduce los importes del trabajador en {payCurrency}, guarda y liquida de nuevo.',
    'Os extras do trabalhador estão salvos em {currency}, mas a moeda de pagamento desta pessoa no projeto é {payCurrency}. Abra Equipe › pessoa › Extras, informe os valores do trabalhador em {payCurrency}, salve e liquide novamente.',
  ],
  'problem.finance.ruleCurrencyMustBePayCurrency': [
    'Esta persona cobra en {payCurrency} en este proyecto. Introduce la regla de pago y el coste interno en {payCurrency}; las tarifas del cliente siguen en la moneda del proyecto.',
    'Esta pessoa recebe em {payCurrency} neste projeto. Informe a regra de pagamento e o custo interno em {payCurrency}; as tarifas do cliente continuam na moeda do projeto.',
  ],
  'problem.finance.settlementCompensationCurrencyMismatch': [
    'Una regla de remuneración del trabajador tiene una moneda distinta a la del proyecto. Revisa la regla de pago vigente antes de liquidar.',
    'Uma regra de remuneração do trabalhador tem moeda diferente da do projeto. Revise a regra de pagamento vigente antes da liquidação.',
  ],
  'problem.finance.settlementClientRateMissing': [
    'La remuneración porcentual del trabajador necesita una tarifa laboral vigente del cliente para el tiempo facturable aprobado. Revisa las tarifas del cliente antes de liquidar el pago del trabajador.',
    'A remuneração percentual do trabalhador precisa de uma taxa de mão de obra vigente do cliente para o tempo faturável aprovado. Revise as taxas do cliente antes de liquidar o pagamento do trabalhador.',
  ],
  'problem.finance.settlementNoApprovedTime': [
    'No hay tiempo aprobado para este trabajador, proyecto y período. Revisa las aprobaciones de tiempo y las fechas elegidas antes de liquidar.',
    'Não há tempo aprovado para este trabalhador, projeto e período. Revise as aprovações de tempo e as datas escolhidas antes da liquidação.',
  ],
  'problem.finance.settlementFinalTruthChanged': [
    'Esta liquidación de remuneración del trabajador ya se cerró con importes o condiciones diferentes. Revisa la liquidación registrada antes de corregirla.',
    'Esta liquidação da remuneração do trabalhador já foi finalizada com valores ou condições diferentes. Revise a liquidação registrada antes de corrigi-la.',
  ],
  'problem.finance.paymentSettlementUnavailable': [
    'Esta liquidación de remuneración del trabajador ya no está disponible. Revisa las liquidaciones actuales antes de registrar un pago.',
    'Esta liquidação da remuneração do trabalhador já não está disponível. Revise as liquidações atuais antes de registrar um pagamento.',
  ],
  'problem.finance.paymentPersonPayeeMismatch': [
    'La persona beneficiaria debe ser el trabajador indicado en esta liquidación. Revisa la liquidación y elige a ese trabajador.',
    'A pessoa beneficiária deve ser o trabalhador indicado nesta liquidação. Revise a liquidação e escolha esse trabalhador.',
  ],
  'problem.finance.paymentSupplierPayeeMismatch': [
    'El proveedor beneficiario no está vinculado al trabajador de esta liquidación. Revisa al trabajador y elige un proveedor vinculado.',
    'O fornecedor beneficiário não está associado ao trabalhador desta liquidação. Revise o trabalhador e escolha um fornecedor associado.',
  ],
  'problem.remedy.reviewProjectCommercialPolicy': [
    'Revisar la política comercial actual',
    'Rever a política comercial atual',
  ],
  'problem.remedy.reviewCompensationRules': [
    'Revisar las reglas de remuneración del trabajador',
    'Rever as regras de remuneração do trabalhador',
  ],
  'problem.remedy.reviewClientLaborRates': [
    'Revisar las tarifas laborales del cliente',
    'Rever as taxas de mão de obra do cliente',
  ],
  'problem.remedy.reviewApprovedTime': ['Revisar el tiempo aprobado', 'Rever o tempo aprovado'],
  'problem.finance.policyAssignmentUnavailable': [
    'El trabajador seleccionado no tiene una asignación válida para este proyecto. Revise las asignaciones actuales antes de guardar la política.',
    'O trabalhador selecionado não tem uma atribuição válida para este projeto. Revise as atribuições atuais antes de salvar a política.',
  ],
  'problem.finance.policyOutsideAssignment': [
    'Las fechas propuestas de la política quedan fuera de la asignación actual del trabajador. Compárelas con las fechas de inicio y fin de la asignación; después ajuste la política o revise la asignación.',
    'As datas propostas da política estão fora da atribuição atual do trabalhador. Compare-as com as datas de início e término da atribuição; depois ajuste a política ou revise a atribuição.',
  ],
  'problem.finance.policyEndRequired': [
    'La asignación del trabajador tiene fecha de fin. Introduzca una fecha de fin de la política que no supere ese límite ni preceda a su fecha de inicio.',
    'A atribuição do trabalhador tem data de término. Informe uma data de término da política que não ultrapasse esse limite nem anteceda a data de início.',
  ],
  'problem.finance.policyCurrentAssignment': [
    'Asignación de {workerName}: {status}. Inicio: {startsOn}. Fin: {endsOn}.',
    'Atribuição de {workerName}: {status}. Início: {startsOn}. Fim: {endsOn}.',
  ],
  'problem.finance.policySelectionUnavailable': [
    'No hay una asignación actual válida para {workerName} en este proyecto. Revise las asignaciones o elija otro trabajador antes de guardar la política.',
    'Não há uma atribuição atual válida para {workerName} neste projeto. Revise as atribuições ou escolha outro trabalhador antes de salvar a política.',
  ],
  'problem.warning.financePolicyAssignmentWindow': [
    'Fechas de la asignación de {workerName}: {startsOn} — {endsOn}. Ajuste las fechas de la política a esta asignación antes de guardar.',
    'Datas da atribuição de {workerName}: {startsOn} — {endsOn}. Ajuste as datas da política a esta atribuição antes de salvar.',
  ],
  'problem.finance.policyMarkupMismatch': [
    'Un recargo requiere una tarifa positiva; los demás tratamientos del cliente no pueden incluir recargo.',
    'Um acréscimo exige uma tarifa positiva; os outros tratamentos do cliente não podem incluir acréscimo.',
  ],
  'problem.finance.reimbursementAmountInvalid': [
    'El importe del reembolso debe ser positivo y no puede superar el reembolso aprobado al trabajador.',
    'O valor do reembolso deve ser positivo e não pode exceder o reembolso aprovado ao trabalhador.',
  ],
  'problem.finance.partialReimbursementUnsupported': [
    'Registra el importe completo del reembolso aprobado al trabajador; aquí no se admite un reembolso parcial.',
    'Registre o valor integral do reembolso aprovado ao trabalhador; reembolso parcial não é permitido aqui.',
  ],
  'problem.finance.paymentExceedsBalance': [
    'El pago supera el saldo restante de la remuneración del trabajador. Revisa la liquidación antes de registrarlo.',
    'O pagamento excede o saldo restante da remuneração do trabalhador. Revise a liquidação antes de registrá-lo.',
  ],
  'problem.finance.paymentCurrencyMismatch': [
    'La moneda del pago debe coincidir con la de la liquidación de remuneración del trabajador.',
    'A moeda do pagamento deve corresponder à moeda da liquidação da remuneração do trabalhador.',
  ],
  'problem.remedy.reviewAssignmentPolicy': [
    'Revisar la política de la asignación',
    'Revisar a política da atribuição',
  ],
  'Review current crew delegations': [
    'Revisar las delegaciones actuales del equipo',
    'Revisar as delegações atuais da equipe',
  ],
  'Review current crew entries': [
    'Revisar los registros actuales del equipo',
    'Revisar os registros atuais da equipe',
  ],
  'Review current receipts and allocations': [
    'Revisar los recibos y repartos actuales',
    'Revisar os recibos e distribuições atuais',
  ],
  'Review saved receipt allocation': [
    'Revisar el reparto guardado del recibo',
    'Revisar a distribuição salva do recibo',
  ],
  'This receipt has already been allocated. Your attempted split is shown below for comparison.': [
    'Este recibo ya se ha repartido. El reparto que intentaste se muestra abajo para compararlo.',
    'Este recibo já foi distribuído. A distribuição que você tentou aparece abaixo para comparação.',
  ],
  'Your attempted split': ['El reparto que intentaste', 'A distribuição que você tentou'],
  'Current saved split': ['Reparto guardado actualmente', 'Distribuição salva atual'],
  'Time row no longer available': [
    'El registro de horas ya no está disponible',
    'O registro de horas já não está disponível',
  ],
  'Selected receipt is no longer available': [
    'El recibo seleccionado ya no está disponible',
    'O recibo selecionado já não está disponível',
  ],
  'The selected receipt is unavailable. Review current receipts before trying again.': [
    'El recibo seleccionado no está disponible. Revisa los recibos actuales antes de intentarlo de nuevo.',
    'O recibo selecionado não está disponível. Revise os recibos atuais antes de tentar novamente.',
  ],
  'We could not confirm whether the allocation saved. Review saved allocations before retrying.': [
    'No pudimos confirmar si se guardó el reparto. Revisa los repartos guardados antes de volver a intentarlo.',
    'Não foi possível confirmar se a distribuição foi salva. Revise as distribuições salvas antes de tentar novamente.',
  ],
  'Review updated crew time': [
    'Revisar las horas del equipo actualizadas',
    'Revisar as horas da equipe atualizadas',
  ],
  'problem.crew.accountInactive': [
    'Tu cuenta ya no está activa para esta acción. Consulta al propietario del proyecto.',
    'Sua conta não está mais ativa para esta ação. Contate o proprietário do projeto.',
  ],
  'problem.crew.assignmentRequired': [
    'Ambos trabajadores necesitan asignaciones activas al proyecto en la fecha de inicio de la delegación. Consulta al propietario del proyecto para revisar las asignaciones.',
    'Os dois trabalhadores precisam de atribuições ativas ao projeto na data de início da delegação. Contate o proprietário do projeto para revisar as atribuições.',
  ],
  'problem.crew.batchRequestInvalid': [
    'Actualiza este formulario antes de guardar las horas del equipo. Puedes copiar las horas introducidas al nuevo formulario.',
    'Atualize este formulário antes de salvar as horas da equipe. Você pode copiar as horas informadas para o novo formulário.',
  ],
  'problem.crew.batchRequestRequired': [
    'Falta la referencia de solicitud del lote del equipo o no es válida. Revisa las horas guardadas y luego inicia un lote nuevo.',
    'A referência da solicitação do lote da equipe está ausente ou é inválida. Revise as horas salvas e depois inicie um novo lote.',
  ],
  'problem.crew.batchRetryChanged': [
    'Este identificador de solicitud ya se usó con otras horas. Revisa las horas del equipo guardadas antes de enviarlas de nuevo.',
    'Este identificador de solicitação já foi usado com outras horas. Revise as horas da equipe salvas antes de enviar novamente.',
  ],
  'problem.crew.batchWorkerBlocked': [
    'No se guardaron horas del equipo porque un trabajador seleccionado tiene un conflicto de fecha, asignación u horas existentes. Revisa ese trabajador y los registros actuales.',
    'Nenhuma hora da equipe foi salva porque um trabalhador selecionado tem conflito de data, atribuição ou horas existentes. Revise esse trabalhador e os registros atuais.',
  ],
  'problem.crew.categoryInvalid': [
    'Elige una categoría operativa de horas válida.',
    'Escolha uma categoria operacional de horas válida.',
  ],
  'problem.crew.chiefRoleRequired': [
    'Registrar horas del equipo requiere un rol activo de jefe de equipo. Consulta al propietario del proyecto para revisar el acceso.',
    'Registrar horas da equipe exige uma função ativa de chefe de equipe. Contate o proprietário do projeto para revisar o acesso.',
  ],
  'problem.crew.correctionStale': [
    'Estas horas del equipo cambiaron antes de la corrección. Revisa el registro actual antes de crear un nuevo borrador.',
    'Estas horas da equipe mudaram antes da correção. Revise o registro atual antes de criar um novo rascunho.',
  ],
  'problem.crew.correctionStateBlocked': [
    'Aquí solo se puede crear un borrador corregido después de que un revisor devuelva estas horas del equipo para cambios.',
    'Aqui só é possível criar um rascunho corrigido depois que um revisor devolver estas horas da equipe para alterações.',
  ],
  'problem.crew.correctionReasonRequired': [
    'Explica la corrección en 2.000 caracteres o menos antes de crear el borrador.',
    'Explique a correção em até 2.000 caracteres antes de criar o rascunho.',
  ],
  'problem.crew.dateOrderInvalid': [
    'La fecha de fin debe ser posterior a la de inicio.',
    'A data de término deve ser posterior à data de início.',
  ],
  'problem.crew.delegationChanged': [
    'Esta delegación ya se cambió o revocó. Revisa las delegaciones actuales.',
    'Esta delegação já foi alterada ou revogada. Revise as delegações atuais.',
  ],
  'problem.crew.delegationExists': [
    'Estos trabajadores ya tienen una delegación activa del equipo. Revísala antes de añadir otra.',
    'Estes trabalhadores já têm uma delegação ativa da equipe. Revise-a antes de adicionar outra.',
  ],
  'problem.crew.delegationNotActive': [
    'Esta delegación del equipo o una asignación al proyecto ya no está activa para la fecha seleccionada. Consulta al propietario del proyecto.',
    'Esta delegação da equipe ou uma atribuição ao projeto não está mais ativa para a data selecionada. Contate o proprietário do projeto.',
  ],
  'problem.crew.draftChanged': [
    'Este borrador de horas del equipo cambió mientras lo editabas. Revisa la versión actual antes de guardar.',
    'Este rascunho de horas da equipe mudou durante a edição. Revise a versão atual antes de salvar.',
  ],
  'problem.crew.draftLinkedEvidence': [
    'Este borrador del equipo está vinculado a otro registro y no se puede cambiar aquí. Revisa el registro vinculado y solicita una corrección documentada.',
    'Este rascunho da equipe está vinculado a outro registro e não pode ser alterado aqui. Revise o registro vinculado e solicite uma correção documentada.',
  ],
  'problem.crew.draftNotEditable': [
    'Solo se puede editar o descartar un borrador del equipo que nunca se haya enviado. Revisa el registro.',
    'Só é possível editar ou descartar um rascunho da equipe que nunca foi enviado. Revise o registro.',
  ],
  'problem.crew.draftVersionInvalid': [
    'Este formulario no tiene una versión de borrador válida. Revisa el registro actual antes de guardar.',
    'Este formulário não tem uma versão de rascunho válida. Revise o registro atual antes de salvar.',
  ],
  'problem.crew.durationInvalid': [
    'Introduce más de cero y no más de 24 horas.',
    'Informe mais de zero e no máximo 24 horas.',
  ],
  'problem.crew.hourModeRequired': [
    'Elige horas compartidas o individuales para este registro del equipo.',
    'Escolha horas compartilhadas ou individuais para este registro da equipe.',
  ],
  'problem.crew.grantStartDateInvalid': [
    'Introduce una fecha de inicio válida para la delegación del equipo en formato AAAA-MM-DD.',
    'Informe uma data de início válida para a delegação da equipe no formato AAAA-MM-DD.',
  ],
  'problem.crew.grantEndDateInvalid': [
    'Introduce una fecha de fin válida para la delegación del equipo en formato AAAA-MM-DD.',
    'Informe uma data de término válida para a delegação da equipe no formato AAAA-MM-DD.',
  ],
  'problem.crew.individualHoursInvalid': [
    'Introduce horas válidas para cada trabajador seleccionado.',
    'Informe horas válidas para cada trabalhador selecionado.',
  ],
  'problem.crew.intervalNotAllowed': [
    'El lote de horas del equipo no puede incluir una hora de inicio o fin deducida de la duración. Introduce las horas reales de cada trabajador.',
    'O lote de horas da equipe não pode incluir horário de início ou fim inferido da duração. Informe as horas reais de cada trabalhador.',
  ],
  'problem.crew.membersRequired': [
    'Selecciona entre uno y 100 miembros asignados al equipo.',
    'Selecione de um a 100 integrantes atribuídos à equipe.',
  ],
  'problem.crew.ownerRoleRequired': [
    'Solo el propietario del proyecto puede cambiar las delegaciones del equipo. Consulta al propietario para obtener ayuda.',
    'Só o proprietário do projeto pode alterar as delegações da equipe. Contate o proprietário para obter ajuda.',
  ],
  'problem.crew.projectTimezoneRequired': [
    'El proyecto necesita una zona horaria válida para comprobar el acceso del equipo. Consulta al propietario del proyecto.',
    'O projeto precisa de um fuso horário válido para verificar o acesso da equipe. Contate o proprietário do projeto.',
  ],
  'problem.crew.receiptAccessRequired': [
    'Este recibo no está disponible con tu acceso actual al equipo. Revisa los recibos actuales.',
    'Este recibo não está disponível com seu acesso atual à equipe. Revise os recibos atuais.',
  ],
  'problem.crew.receiptAmountFormatInvalid': [
    'Introduce un importe positivo en la moneda del recibo para cada reparto. Usa números enteros si la moneda no admite decimales.',
    'Informe um valor positivo na moeda do recibo para cada divisão. Use valores inteiros se a moeda não aceitar casas decimais.',
  ],
  'problem.crew.receiptAmountInvalid': [
    'El importe del recibo no es válido para repartirlo. Revisa el recibo guardado.',
    'O valor do recibo não é válido para distribuição. Revise o recibo salvo.',
  ],
  'problem.crew.receiptAmountsInvalid': [
    'Introduce un importe positivo para cada registro distinto de horas del equipo.',
    'Informe um valor positivo para cada registro distinto de horas da equipe.',
  ],
  'problem.crew.receiptAlreadyAllocated': [
    'Este recibo ya está repartido. Revisa el reparto guardado antes de hacer otro cambio.',
    'Este recibo já está distribuído. Revise a distribuição salva antes de fazer outra alteração.',
  ],
  'problem.crew.receiptLinkedTimeRequired': [
    'Incluye el registro de horas ya vinculado a este recibo.',
    'Inclua o registro de horas já vinculado a este recibo.',
  ],
  'problem.crew.receiptPayerInvalid': [
    'Un recibo compartido debe tener como pagador a un trabajador o a la empresa. Revisa el recibo antes de repartirlo.',
    'Um recibo compartilhado deve ter como pagador um trabalhador ou a empresa. Revise o recibo antes de distribuir.',
  ],
  'problem.crew.receiptPayerRequired': [
    'Incluye en el reparto al pagador del recibo o al trabajador al que se atribuye.',
    'Inclua na distribuição o pagador do recibo ou o trabalhador ao qual ele é atribuído.',
  ],
  'problem.crew.receiptRequestInvalid': [
    'Actualiza este formulario antes de repartir el recibo. Revisa los repartos existentes antes de intentarlo de nuevo.',
    'Atualize este formulário antes de distribuir o recibo. Revise as distribuições existentes antes de tentar novamente.',
  ],
  'problem.crew.receiptRetryChanged': [
    'Esta solicitud de reparto del recibo ya se usó con otros importes. Revisa los repartos existentes.',
    'Esta solicitação de distribuição do recibo já foi usada com outros valores. Revise as distribuições existentes.',
  ],
  'problem.crew.receiptRowsRequired': [
    'Selecciona entre dos y 100 registros de horas del equipo para este recibo compartido.',
    'Selecione de dois a 100 registros de horas da equipe para este recibo compartilhado.',
  ],
  'problem.crew.receiptScopeMismatch': [
    'Los registros de horas seleccionados y el recibo deben pertenecer al mismo proyecto y fecha. Revisa ambos registros.',
    'Os registros de horas selecionados e o recibo devem pertencer ao mesmo projeto e data. Revise os dois registros.',
  ],
  'problem.crew.receiptTotalMismatch': [
    'Los importes repartidos deben sumar exactamente el importe del recibo.',
    'Os valores distribuídos devem somar exatamente o valor do recibo.',
  ],
  'problem.crew.receiptUnavailable': [
    'El recibo seleccionado cambió o ya no está disponible con tu acceso actual. Revisa los recibos actuales antes de intentarlo de nuevo.',
    'O recibo selecionado mudou ou já não está disponível com seu acesso atual. Revise os recibos atuais antes de tentar novamente.',
  ],
  'problem.crew.receiptWorkersRequired': [
    'Reparte el recibo compartido entre al menos dos trabajadores distintos.',
    'Distribua o recibo compartilhado entre pelo menos dois trabalhadores diferentes.',
  ],
  'problem.crew.samePerson': [
    'Elige personas distintas para el jefe y el miembro del equipo.',
    'Escolha pessoas diferentes para o chefe e o integrante da equipe.',
  ],
  'problem.crew.sharedHoursInvalid': [
    'Introduce horas compartidas mayores que cero y no superiores a 24 por cada trabajador seleccionado.',
    'Informe horas compartilhadas maiores que zero e não superiores a 24 para cada trabalhador selecionado.',
  ],
  'problem.crew.sessionExpired': [
    'Tu sesión del equipo terminó. Inicia sesión de nuevo y revisa las horas guardadas antes de reintentar.',
    'Sua sessão da equipe terminou. Entre novamente e revise as horas salvas antes de tentar de novo.',
  ],
  'problem.crew.summaryRequired': [
    'Introduce un resumen del trabajo de 5.000 caracteres o menos antes de guardar.',
    'Informe um resumo do trabalho de até 5.000 caracteres antes de salvar.',
  ],
  'problem.crew.timeAccessRequired': [
    'Este registro de horas del equipo no está disponible con tu delegación actual. Revisa tus registros del equipo o consulta al propietario del proyecto.',
    'Este registro de horas da equipe não está disponível com sua delegação atual. Revise seus registros da equipe ou contate o proprietário do projeto.',
  ],
  'problem.crew.timeDailyLimit': [
    'Este trabajador ya tiene horas en el día seleccionado. El total no puede superar las 24 horas.',
    'Este trabalhador já tem horas no dia selecionado. O total não pode ultrapassar 24 horas.',
  ],
  'problem.crew.timeDelegationChanged': [
    'La delegación del equipo cambió después de abrir este formulario. Consulta al propietario del proyecto para revisar el acceso.',
    'A delegação da equipe mudou depois que este formulário foi aberto. Contate o proprietário do projeto para revisar o acesso.',
  ],
  'problem.crew.timeIntervalOverlap': [
    'Este trabajador ya tiene horas registradas en el intervalo seleccionado. Ajusta la hora o la fecha.',
    'Este trabalhador já tem horas registradas no intervalo selecionado. Ajuste o horário ou a data.',
  ],
  'problem.crew.timeSubmissionChanged': [
    'Estas horas del equipo cambiaron o ya no son un borrador. Revisa el registro actual antes de enviarlas.',
    'Estas horas da equipe mudaram ou não são mais um rascunho. Revise o registro atual antes de enviar.',
  ],
  'problem.crew.workDateInvalid': [
    'Introduce una fecha de trabajo válida en formato AAAA-MM-DD.',
    'Informe uma data de trabalho válida no formato AAAA-MM-DD.',
  ],
  'problem.crew.workerInactive': [
    'Ambos trabajadores seleccionados necesitan cuentas activas. Consulta al propietario del proyecto para revisar el acceso.',
    'Os dois trabalhadores selecionados precisam de contas ativas. Contate o proprietário do projeto para revisar o acesso.',
  ],
  'problem.remedy.reviewDelegations': [
    'Revisar las delegaciones actuales del equipo',
    'Revisar as delegações atuais da equipe',
  ],
  'problem.remedy.reviewCrewDay': [
    'Revisar los registros actuales del equipo',
    'Revisar os registros atuais da equipe',
  ],
  'problem.remedy.reviewReceipts': [
    'Revisar los recibos y repartos actuales',
    'Revisar os recibos e distribuições atuais',
  ],
  'problem.remedy.reviewCrewTime': [
    'Revisar las horas del equipo actualizadas',
    'Revisar as horas da equipe atualizadas',
  ],
  'problem.remedy.contactProjectOwner': [
    'Consultar al propietario del proyecto para revisar el acceso',
    'Contatar o proprietário do projeto para revisar o acesso',
  ],
  'problem.remedy.reviewReport': [
    'Revisar el informe actualizado',
    'Revisar o relatório atualizado',
  ],
  'problem.remedy.reviewReports': ['Revisar la lista de informes', 'Revisar a lista de relatórios'],
  'problem.remedy.reviewReportFields': [
    'Revisar los campos del informe',
    'Revisar os campos do relatório',
  ],
  'problem.remedy.requestReportCorrection': [
    'Revisar la corrección del informe',
    'Revisar a correção do relatório',
  ],
  'problem.remedy.reviewSupplierDirectory': [
    'Revisar el directorio de proveedores',
    'Revisar o diretório de fornecedores',
  ],
  'problem.remedy.reviewSupplierGrants': [
    'Revisar las autorizaciones del proveedor',
    'Revisar as autorizações do fornecedor',
  ],
  'problem.remedy.reviewSupplierAssignments': [
    'Revisar las asignaciones de técnicos',
    'Revisar as atribuições dos técnicos',
  ],
  'problem.remedy.chooseOperationalProject': [
    'Elegir un proyecto operativo',
    'Escolher um projeto operacional',
  ],
  'problem.remedy.reviewSavedDrafts': [
    'Revisar los borradores guardados antes de reintentar',
    'Revisar os rascunhos salvos antes de tentar novamente',
  ],
  'problem.remedy.reviewTimeDrafts': [
    'Revisar los borradores de horas',
    'Revisar os rascunhos de horas',
  ],
  'problem.remedy.correctField': ['Corregir el campo señalado', 'Corrigir o campo destacado'],
  'problem.remedy.correctFields': ['Corrige los campos señalados', 'Corrija os campos destacados'],
  'problem.remedy.reviewDocuments': ['Revisar documentos', 'Revisar documentos'],
  'problem.remedy.reviewReportPeriod': [
    'Revisar el período del informe',
    'Revisar o período do relatório',
  ],
  'problem.remedy.reviewWorkerSkills': [
    'Revisar las competencias del trabajador',
    'Revisar as competências do trabalhador',
  ],
  'problem.remedy.contactDocumentOwner': [
    'Contactar al propietario del documento o a un administrador autorizado',
    'Contatar o proprietário do documento ou um administrador autorizado',
  ],
  'problem.remedy.confirmStatusChange': [
    'Confirmar el cambio de estado',
    'Confirmar a mudança de estado',
  ],
  'problem.remedy.signInAgain': ['Volver a iniciar sesión', 'Entrar novamente'],
  'problem.supplier.nameRequired': [
    'Indica el nombre del proveedor con un máximo de 200 caracteres.',
    'Informe o nome do fornecedor com no máximo 200 caracteres.',
  ],
  'problem.supplier.technicianNameRequired': [
    'Indica el nombre del técnico con un máximo de 160 caracteres.',
    'Informe o nome do técnico com no máximo 160 caracteres.',
  ],
  'problem.supplier.activitySummaryRequired': [
    'Indica un resumen de la actividad con un máximo de 5.000 caracteres.',
    'Informe um resumo da atividade com no máximo 5.000 caracteres.',
  ],
  'problem.supplier.categoryRequired': [
    'Indica una categoría de horas con un máximo de 100 caracteres.',
    'Informe uma categoria de horas com no máximo 100 caracteres.',
  ],
  'problem.supplier.supplierSelectionRequired': [
    'Selecciona un proveedor activo.',
    'Selecione um fornecedor ativo.',
  ],
  'problem.supplier.batchRequestRequired': [
    'Actualiza este formulario para iniciar una nueva solicitud por lote.',
    'Atualize este formulário para iniciar uma nova solicitação em lote.',
  ],
  'problem.supplier.batchScopeChanged': [
    'Los técnicos seleccionados no comparten un mismo ámbito de proveedor para este proyecto y fecha. Revisa los permisos del proveedor antes de crear el lote.',
    'Os técnicos selecionados não compartilham o mesmo âmbito de fornecedor para este projeto e data. Revise as permissões do fornecedor antes de criar o lote.',
  ],
  'problem.supplier.correctionRequestRequired': [
    'Actualiza este formulario para iniciar una nueva solicitud de corrección.',
    'Atualize este formulário para iniciar uma nova solicitação de correção.',
  ],
  'problem.supplier.correctionReasonRequired': [
    'Indica un motivo de corrección con un máximo de 2.000 caracteres.',
    'Informe um motivo de correção com no máximo 2.000 caracteres.',
  ],
  'problem.supplier.batchTechnicianDailyLimit': [
    'No se guardó ningún registro de horas. {technicianName} superaría las 24 horas en esta fecha. Revisa sus horas antes de intentarlo de nuevo.',
    'Nenhum registro de horas foi salvo. {technicianName} ultrapassaria 24 horas nesta data. Revise as horas desse técnico antes de tentar novamente.',
  ],
  'problem.supplier.batchTechnicianIntervalOverlap': [
    'No se guardó ningún registro de horas. {technicianName} ya tiene un intervalo que coincide con estas horas. Revisa sus horas antes de intentarlo de nuevo.',
    'Nenhum registro de horas foi salvo. {technicianName} já tem um intervalo que se sobrepõe a este horário. Revise as horas desse técnico antes de tentar novamente.',
  ],
  'problem.supplier.batchTechnicianExistingInterval': [
    'No se guardó ningún registro de horas. Hay un intervalo existente de {technicianName} que debe corregirse. Revisa sus horas antes de intentarlo de nuevo.',
    'Nenhum registro de horas foi salvo. Um intervalo existente de {technicianName} precisa de correção. Revise as horas desse técnico antes de tentar novamente.',
  ],
  'problem.supplier.nameExists': [
    'Ya existe un proveedor con este nombre.',
    'Já existe um fornecedor com este nome.',
  ],
  'problem.supplier.emailInvalid': [
    'El correo del proveedor no es válido.',
    'O e-mail do fornecedor não é válido.',
  ],
  'problem.supplier.technicianEmailInvalid': [
    'El correo del técnico no es válido.',
    'O e-mail do técnico não é válido.',
  ],
  'problem.supplier.technicianEmailUsed': [
    'El correo del técnico ya pertenece a una cuenta.',
    'O e-mail do técnico já pertence a uma conta.',
  ],
  'problem.supplier.loginEmailManaged': [
    'Gestiona el correo de acceso desde el perfil de la cuenta.',
    'Gerencie o e-mail de login no perfil da conta.',
  ],
  'problem.supplier.activeRequired': [
    'Se requiere un proveedor activo.',
    'É necessário um fornecedor ativo.',
  ],
  'problem.supplier.notFound': ['No se encontró el proveedor.', 'Fornecedor não encontrado.'],
  'problem.supplier.technicianUnavailable': [
    'Selecciona un técnico del proveedor.',
    'Selecione um técnico do fornecedor.',
  ],
  'problem.supplier.technicianStatusBlocked': [
    'Se requiere un técnico del proveedor activo o suspendido.',
    'É necessário um técnico do fornecedor ativo ou suspenso.',
  ],
  'problem.supplier.operationalProjectRequired': [
    'Selecciona un proyecto operativo.',
    'Selecione um projeto operacional.',
  ],
  'problem.supplier.reportProjectNotInAccess': [
    'Este proyecto no está disponible con tu acceso. Elige uno de tus proyectos o pregunta a J&A si deberías tener acceso.',
    'Este projeto não está disponível com o seu acesso. Escolha um dos seus projetos ou pergunte à J&A se deveria ter acesso.',
  ],
  'problem.supplier.coordinatorOtherSupplier': [
    'Este coordinador pertenece a otro proveedor. Elige un coordinador del proveedor seleccionado.',
    'Este coordenador pertence a outro fornecedor. Escolha um coordenador do fornecedor selecionado.',
  ],
  'problem.supplier.revokeReasonRequired': [
    'Indica el motivo para retirar el acceso.',
    'Informe o motivo para revogar o acesso.',
  ],
  'problem.supplier.confirmProfileChange': [
    'Confirma el cambio de perfil de acceso antes de guardar.',
    'Confirme a mudança de perfil de acesso antes de salvar.',
  ],
  'problem.supplier.coordinatorUnavailable': [
    'Se requiere un coordinador activo del proveedor.',
    'É necessário um coordenador ativo do fornecedor.',
  ],
  'problem.supplier.coordinatorLoginRequired': [
    'Los coordinadores del proveedor necesitan una cuenta de acceso utilizable.',
    'Coordenadores do fornecedor precisam de uma conta de login utilizável.',
  ],
  'problem.supplier.profileWorkerRequired': [
    'Solo las cuentas de trabajador existentes pueden recibir un perfil de proveedor.',
    'Só contas de trabalhador existentes podem receber um perfil de fornecedor.',
  ],
  'problem.supplier.profileHistoryLocked': [
    'Un perfil de proveedor con historial de horas confirmado no se puede reasignar.',
    'Um perfil de fornecedor com histórico de horas confirmado não pode ser reatribuído.',
  ],
  'problem.supplier.grantOverlap': [
    'La autorización del proveedor para el proyecto se solapa con otra autorización activa.',
    'A autorização do fornecedor para o projeto se sobrepõe a outra autorização ativa.',
  ],
  'problem.supplier.grantChanged': [
    'Se requiere una autorización activa del proveedor para el proyecto.',
    'É necessária uma autorização ativa do fornecedor para o projeto.',
  ],
  'problem.supplier.assignmentExists': [
    'La asignación del técnico ya existe.',
    'A atribuição do técnico já existe.',
  ],
  'problem.supplier.dateOrderInvalid': [
    'La fecha de fin debe ser posterior a la de inicio.',
    'A data de término deve ser posterior à data de início.',
  ],
  'problem.supplier.reportPeriodDateInvalid': [
    'Introduce fechas de inicio y fin reales para ver el informe operativo. Usa el formato AAAA-MM-DD.',
    'Informe datas de início e fim válidas para ver o relatório operacional. Use o formato AAAA-MM-DD.',
  ],
  'problem.supplier.reportPeriodOrderInvalid': [
    'La fecha de fin del informe es anterior a la de inicio. Elige una fecha de fin igual o posterior a la de inicio.',
    'A data de fim do relatório é anterior à de início. Escolha uma data de fim igual ou posterior à de início.',
  ],
  'problem.supplier.reportProjectRequired': [
    'Elige un proyecto operativo antes de descargar este informe.',
    'Escolha um projeto operacional antes de baixar este relatório.',
  ],
  'problem.supplier.reportProjectUnavailable': [
    '{projectName} está {status} y no está disponible para informes operativos. Elige un proyecto disponible o revisa su estado.',
    '{projectName} está {status} e não está disponível para relatórios operacionais. Escolha um projeto disponível ou revise o seu status.',
  ],
  'problem.supplier.reportProjectScopeChanged': [
    'Este proyecto no está en tu informe. Elige un proyecto al que tengas acceso o pide al propietario que revise tu acceso.',
    'Este projeto não está no seu relatório. Escolha um projeto a que tenha acesso ou peça ao proprietário para revisar o seu acesso.',
  ],
  'problem.supplier.reportSupplierUnavailable': [
    'El proveedor seleccionado ya no está disponible para este informe. Elige otro proveedor.',
    'O fornecedor selecionado já não está disponível para este relatório. Escolha outro fornecedor.',
  ],
  'problem.supplier.reportNoProjects': [
    'No hay proyectos operativos disponibles con tu acceso actual. Revisa el acceso a proyectos o consulta a un propietario.',
    'Não há projetos operacionais disponíveis com o seu acesso atual. Revise o acesso aos projetos ou entre em contato com um proprietário.',
  ],
  'problem.supplier.reportSignInRequired': [
    'Tu sesión terminó. Inicia sesión de nuevo y vuelve a este informe operativo.',
    'Sua sessão terminou. Entre novamente e volte a este relatório operacional.',
  ],
  'problem.supplier.reportRoleRequired': [
    'Tu función actual no permite descargar informes operativos de proveedores. Vuelve a tu área de trabajo o consulta a un propietario.',
    'A sua função atual não permite baixar relatórios operacionais de fornecedores. Volte ao seu espaço de trabalho ou entre em contato com um proprietário.',
  ],
  'problem.supplier.reportServiceUnavailable': [
    'No se pudo preparar el informe operativo. No se modificó ningún dato. Vuelve a intentarlo más tarde. Referencia: {correlationId}.',
    'Não foi possível preparar o relatório operacional. Nenhum dado foi alterado. Tente novamente mais tarde. Referência: {correlationId}.',
  ],
  'problem.supplier.reportCsvNetworkUnavailable': [
    'No se pudo acceder al CSV del informe. No se modificó ningún dato. Comprueba la conexión y vuelve a descargarlo.',
    'Não foi possível aceder ao CSV do relatório. Nenhum dado foi alterado. Verifique a ligação e tente baixar novamente.',
  ],
  'problem.supplier.reportCsvInvalidResponse': [
    'No se pudo verificar el CSV del informe. No se modificó ningún dato. Revisa los filtros del informe antes de volver a descargarlo.',
    'Não foi possível verificar o CSV do relatório. Nenhum dado foi alterado. Revise os filtros do relatório antes de baixar novamente.',
  ],
  'problem.supplier.reportUnavailableProjectOption': [
    'Proyecto seleccionado anteriormente (no disponible)',
    'Projeto selecionado anteriormente (indisponível)',
  ],
  'problem.supplier.batchTechnicianRequired': [
    'Selecciona al menos un técnico.',
    'Selecione pelo menos um técnico.',
  ],
  'problem.supplier.batchLimit': [
    'Un lote de horas admite como máximo 100 técnicos.',
    'Um lote de horas permite no máximo 100 técnicos.',
  ],
  'problem.supplier.batchReplayChanged': [
    'Esta solicitud de lote ya se utilizó con otros valores.',
    'Esta solicitação de lote já foi usada com outros valores.',
  ],
  'problem.supplier.draftRequired': [
    'Selecciona al menos un borrador.',
    'Selecione pelo menos um rascunho.',
  ],
  'problem.supplier.draftBatchLimit': [
    'Un lote de envío admite como máximo 100 borradores.',
    'Um lote de envio permite no máximo 100 rascunhos.',
  ],
  'problem.supplier.draftSelectionInvalid': [
    'Los borradores seleccionados no son válidos.',
    'Os rascunhos selecionados não são válidos.',
  ],
  'problem.supplier.statusInvalid': [
    'El estado del proveedor no es válido.',
    'O estado do fornecedor não é válido.',
  ],
  'problem.supplier.technicianStatusInvalid': [
    'El estado del técnico no es válido.',
    'O estado do técnico não é válido.',
  ],
  'problem.supplier.phoneTooLong': [
    'El teléfono es demasiado largo.',
    'O telefone é longo demais.',
  ],
  'problem.supplier.addressTooLong': [
    'La dirección es demasiado larga.',
    'O endereço é longo demais.',
  ],
  'problem.supplier.notesTooLong': [
    'Las notas son demasiado largas.',
    'As observações são longas demais.',
  ],
  'problem.supplier.companyTooLong': [
    'El nombre de la empresa es demasiado largo.',
    'O nome da empresa é longo demais.',
  ],
  'problem.supplier.contactNameTooLong': [
    'El nombre del contacto es demasiado largo.',
    'O nome do contato é longo demais.',
  ],
  'problem.supplier.profileWorkerUnavailable': [
    'No se encontró el trabajador.',
    'Trabalhador não encontrado.',
  ],
  'problem.supplier.grantRequired': [
    'Se requiere una autorización vigente del proveedor para el proyecto.',
    'É necessária uma autorização vigente do fornecedor para o projeto.',
  ],
  'problem.supplier.technicianScopeRequired': [
    'El técnico debe estar autorizado para este proyecto.',
    'O técnico deve estar autorizado para este projeto.',
  ],
  'problem.supplier.scopeRequired': [
    'Se requiere acceso al proveedor.',
    'É necessário acesso ao fornecedor.',
  ],
  'problem.supplier.coordinatorAccessChanged': [
    'Se requiere acceso de coordinador activo del proveedor.',
    'É necessário acesso de coordenador ativo do fornecedor.',
  ],
  'problem.supplier.ownerRequired': [
    'Se requiere administración del Propietario.',
    'É necessária administração do Proprietário.',
  ],
  'problem.supplier.accountRoleChanged': [
    'El rol de la cuenta cambió.',
    'A função da conta mudou.',
  ],
  'problem.supplier.timeSubmitStale': [
    'El registro de horas cambió o ya no se puede enviar.',
    'O registro de horas mudou ou não pode mais ser enviado.',
  ],
  'problem.supplier.timeSubmissionChanged': [
    'Este borrador de horas cambió antes de enviarse. Revise su versión actual antes de intentarlo de nuevo.',
    'Este rascunho de horas mudou antes do envio. Revise a versão atual antes de tentar novamente.',
  ],
  'problem.supplier.timeSubmissionStateBlocked': [
    'Este registro de horas ya no es un borrador, así que esta solicitud no lo envió. Revise su estado actual y las opciones de corrección.',
    'Este registro de horas já não é um rascunho, portanto esta solicitação não o enviou. Revise o estado atual e as opções de correção.',
  ],
  'problem.supplier.timeSubmissionLocked': [
    'Este registro de horas tiene un bloqueo financiero y no se puede enviar aquí. Consulte a un Propietario sobre el ajuste permitido.',
    'Este registro de horas tem um bloqueio financeiro e não pode ser enviado aqui. Contate um Proprietário sobre o ajuste permitido.',
  ],
  'problem.supplier.timeSubmissionNoneSubmitted': [
    'Esta solicitud no envió ningún borrador de horas.',
    'Esta solicitação não enviou nenhum rascunho de horas.',
  ],
  'problem.supplier.timeSubmissionAttempted': [
    'Registros de horas incluidos en este intento de envío: {count}',
    'Registros de horas incluídos nesta tentativa de envio: {count}',
  ],
  'problem.supplier.timeSubmissionCurrentState': [
    'Estado actual: {status}',
    'Estado atual: {status}',
  ],
  'problem.supplier.timeSubmissionUnavailable': [
    'Este registro de horas seleccionado ya no está disponible en la lista actual.',
    'Este registro de horas selecionado já não está disponível na lista atual.',
  ],
  'problem.supplier.timeSubmissionReviewRequired': [
    'Revise los borradores actuales antes de decidir si desea volver a enviarlos.',
    'Revise os rascunhos atuais antes de decidir se deseja enviá-los novamente.',
  ],
  'problem.supplier.timeEditStale': [
    'El registro de horas cambió o ya no se puede editar.',
    'O registro de horas mudou ou não pode mais ser editado.',
  ],
  'problem.supplier.timeDiscardStale': [
    'Este borrador cambió o ya no se puede descartar. Revisa su estado actual antes de intentarlo de nuevo.',
    'Este rascunho mudou ou não pode mais ser descartado. Revise o estado atual antes de tentar novamente.',
  ],
  'problem.supplier.timeDraftLocked': [
    'Solo se puede cambiar un borrador de horas desbloqueado que nunca se haya enviado.',
    'Só é possível alterar um rascunho de horas desbloqueado que nunca foi enviado.',
  ],
  'problem.supplier.timeCorrectionLocked': [
    'Este borrador de corrección no se puede editar ni eliminar aquí. Revisa su registro de corrección.',
    'Este rascunho de correção não pode ser editado nem excluído aqui. Revise o registro de correção.',
  ],
  'problem.supplier.timeCorrectionRequired': [
    'Las horas devueltas, enviadas o aprobadas requieren la vía de corrección revisada.',
    'Horas devolvidas, enviadas ou aprovadas exigem o procedimento de correção revisado.',
  ],
  'problem.supplier.timeCorrectionExists': [
    'Ya existe un borrador de corrección para este registro de horas.',
    'Já existe um rascunho de correção para este registro de horas.',
  ],
  'problem.supplier.timeCorrectionState': [
    'Solo las horas aprobadas o devueltas por un revisor pueden generar un borrador de corrección.',
    'Só horas aprovadas ou devolvidas por um revisor podem gerar um rascunho de correção.',
  ],
  'problem.supplier.timeFinanceLocked': [
    'Estas horas tienen historial financiero y no se pueden cambiar aquí. Consulta a un Propietario sobre un ajuste explícito.',
    'Estas horas têm histórico financeiro e não podem ser alteradas aqui. Contate um Proprietário sobre um ajuste explícito.',
  ],
  'problem.supplier.timeCorrectionReplay': [
    'La solicitud de corrección entra en conflicto con un intento anterior.',
    'A solicitação de correção entra em conflito com uma tentativa anterior.',
  ],
  'problem.supplier.timeCorrectionReason': [
    'El motivo es opcional. Puedes usar hasta 2000 caracteres.',
    'O motivo é opcional. Use até 2000 caracteres.',
  ],
  'problem.supplier.timeCorrectionEmpty': [
    'Cambia al menos un campo operativo antes de crear una corrección.',
    'Altere pelo menos um campo operacional antes de criar uma correção.',
  ],
  'problem.supplier.draftRecorderRequired': [
    'Solo el coordinador que registró este borrador puede descartarlo.',
    'Só o coordenador que registrou este rascunho pode descartá-lo.',
  ],
  'problem.supplier.minutesInvalid': [
    'Introduce las horas reales entre 0 y 24.',
    'Informe as horas reais entre 0 e 24.',
  ],
  'problem.supplier.breakInvalid': [
    'Introduce una pausa válida en horas decimales dentro del turno.',
    'Informe um intervalo válido em horas decimais dentro do turno.',
  ],
  'problem.supplier.timeNotFound': [
    'Este registro de horas ya no está disponible. Revisa los borradores actuales.',
    'Este registro de horas não está mais disponível. Revise os rascunhos atuais.',
  ],
  'problem.supplier.timeCorrectionStale': [
    'La corrección devuelta cambió antes de repetir la solicitud.',
    'A correção devolvida mudou antes da nova tentativa.',
  ],
  'problem.supplier.timeAssignmentDate': [
    'La asignación del trabajador no cubre la fecha de trabajo corregida.',
    'A atribuição do trabalhador não cobre a data de trabalho corrigida.',
  ],
  'problem.supplier.timeAssignmentRequired': [
    'El técnico ya no tiene una asignación activa para este proyecto y fecha. Consulta a un Propietario.',
    'O técnico não tem mais uma atribuição ativa para este projeto e data. Contate um Proprietário.',
  ],
  'problem.supplier.timeOwnershipRequired': [
    'Se requiere ser propietario de este registro de horas.',
    'É necessário ser proprietário deste registro de horas.',
  ],
  'problem.supplier.batchRequestInvalid': [
    'La solicitud de lote no es válida.',
    'A solicitação de lote não é válida.',
  ],
  'problem.supplier.timeWeekUnchanged': [
    'La semana de origen y la de destino deben ser distintas.',
    'A semana de origem e a de destino devem ser diferentes.',
  ],
  'problem.supplier.existingIntervalInvalid': [
    'Es necesario revisar un intervalo de horas existente antes de guardar nuevas horas.',
    'É necessário revisar um intervalo de horas existente antes de salvar novas horas.',
  ],
  'problem.supplier.sessionExpired': [
    'Se requiere una sesión autenticada vigente.',
    'É necessária uma sessão autenticada válida.',
  ],
  'problem.supplier.correctionConfigurationMissing': [
    'La identidad del despliegue no está configurada.',
    'A identidade da implantação não está configurada.',
  ],
  'problem.supplier.batchModeInvalid': [
    'Elige horas compartidas o individuales.',
    'Escolha horas compartilhadas ou individuais.',
  ],
  'problem.supplier.batchHoursRequired': [
    'Introduce las horas de cada técnico seleccionado.',
    'Informe as horas de cada técnico selecionado.',
  ],
  'problem.supplier.batchHoursInvalid': [
    'Introduce horas válidas para cada técnico seleccionado.',
    'Informe horas válidas para cada técnico selecionado.',
  ],
  'problem.supplier.batchHoursRange': [
    'Las horas individuales deben ser mayores que cero y no superar 24.',
    'As horas individuais devem ser maiores que zero e não ultrapassar 24.',
  ],
  'problem.supplier.batchModeConflict': [
    'Las horas individuales no pueden incluir un intervalo de tiempo compartido.',
    'Horas individuais não podem incluir um intervalo de tempo compartilhado.',
  ],
  'problem.supplier.intervalRequired': [
    'Se requieren las horas de inicio y fin.',
    'São necessários os horários de início e fim.',
  ],
  'problem.supplier.intervalInvalid': [
    'El intervalo de tiempo o el descanso no es válido.',
    'O intervalo de tempo ou a pausa não é válida.',
  ],
  'problem.supplier.durationRequired': [
    'Introduce las horas o una hora de inicio y fin.',
    'Informe as horas ou os horários de início e fim.',
  ],
  'problem.supplier.durationRange': [
    'La duración debe ser mayor que cero y no superar 24 horas.',
    'A duração deve ser maior que zero e não ultrapassar 24 horas.',
  ],
  'problem.supplier.durationModeInvalid': [
    'Elige una duración o un intervalo de tiempo.',
    'Escolha uma duração ou um intervalo de tempo.',
  ],
  'problem.supplier.confirmStatusChange': [
    'Confirma este cambio de estado antes de guardar.',
    'Confirme esta mudança de estado antes de salvar.',
  ],
  'problem.supplier.profileInvalid': [
    'Elige un perfil de proveedor válido.',
    'Escolha um perfil de fornecedor válido.',
  ],
  'problem.supplier.dateInvalid': [
    'Introduce una fecha real en formato AAAA-MM-DD.',
    'Informe uma data real no formato AAAA-MM-DD.',
  ],
  'problem.supplier.requiredField': [
    'Completa este campo obligatorio.',
    'Preencha este campo obrigatório.',
  ],
  'problem.supplier.assignmentGrantEnd': [
    'Esta asignación se extendería más allá del fin de la autorización del coordinador, {grantEnd}. Pide a un Propietario que revise la autorización o acorta la asignación.',
    'Esta atribuição ultrapassaria o fim da autorização do coordenador, {grantEnd}. Peça a um Proprietário que revise a autorização ou encurte a atribuição.',
  ],
  'problem.supplier.clockFormatInvalid': [
    'Introduce una hora válida en formato HH:mm.',
    'Informe um horário válido no formato HH:mm.',
  ],
  'problem.supplier.batchNoneSaved': [
    'No se guardó ningún registro de horas.',
    'Nenhum registro de horas foi salvo.',
  ],
  'Review linked invoice': ['Revisar la factura vinculada', 'Revisar a fatura vinculada'],
  'Review linked expense': ['Revisar el gasto vinculado', 'Revisar a despesa vinculada'],
  'Review linked report': ['Revisar el informe vinculado', 'Revisar o relatório vinculado'],
  'Withdrawal reason you entered': [
    'Motivo de retirada que introdujiste',
    'Motivo da retirada que você informou',
  ],
  'Review financial history': ['Revisar el historial financiero', 'Revisar o histórico financeiro'],
  'Review correction path': ['Revisar la vía de corrección', 'Revisar o procedimento de correção'],
  'Sign in again': ['Volver a iniciar sesión', 'Entrar novamente'],
  'problem.management.ownerRequired': [
    'Se requiere acceso de Propietario para este cambio. Consulta a un Propietario.',
    'É necessário acesso de Proprietário para esta alteração. Contate um Proprietário.',
  ],
  'problem.management.confirmOperation': [
    'Confirma la operación antes de guardar.',
    'Confirme a operação antes de salvar.',
  ],
  'problem.management.kindInvalid': [
    'Elige un área de administración disponible antes de guardar.',
    'Escolha uma área de gerenciamento disponível antes de salvar.',
  ],
  'problem.management.recordTypeInvalid': [
    'Elige un tipo de registro disponible antes de guardar.',
    'Escolha um tipo de registro disponível antes de salvar.',
  ],
  'problem.management.operationInvalid': [
    'Esta operación no está disponible para el registro seleccionado. Revisa las acciones disponibles antes de intentarlo de nuevo.',
    'Esta operação não está disponível para o registro selecionado. Revise as ações disponíveis antes de tentar novamente.',
  ],
  'problem.management.versionInvalid': [
    'Falta la versión de este registro o no es válida. Revisa el registro actualizado antes de intentarlo de nuevo.',
    'A versão deste registro está ausente ou é inválida. Revise o registro atualizado antes de tentar novamente.',
  ],
  'problem.finance.previewInvalidFields': [
    'Revisa los campos del ejemplo señalados y vuelve a calcular.',
    'Revise os campos do exemplo destacados e calcule novamente.',
  ],
  'problem.finance.previewPayerConflict': [
    'Un gasto pagado directamente por el cliente no puede haber sido adelantado también por el trabajador. Cambia el tratamiento del gasto o el pagador.',
    'Uma despesa paga diretamente pelo cliente não pode também ter sido adiantada pelo trabalhador. Altere o tratamento da despesa ou o pagador.',
  ],
  'problem.finance.previewPeriodInvalid': [
    'Introduce fechas válidas para el ejemplo y el ancla antes de calcular los períodos de facturación.',
    'Informe datas válidas para o exemplo e a âncora antes de calcular os períodos de faturamento.',
  ],
  'problem.finance.previewCalculationInvalid': [
    'El ejemplo no se puede calcular con estos valores. Revisa las tarifas, horas y multiplicadores.',
    'O exemplo não pode ser calculado com estes valores. Revise as tarifas, horas e multiplicadores.',
  ],
  'problem.finance.previewRoleRequired': [
    'Se requiere acceso a Finanzas para calcular este ejemplo. Consulta a Finanzas o a un propietario.',
    'É necessário acesso a Finanças para calcular este exemplo. Contate Finanças ou um proprietário.',
  ],
  'problem.finance.previewSessionRequired': [
    'Vuelve a iniciar sesión antes de calcular este ejemplo financiero.',
    'Entre novamente antes de calcular este exemplo financeiro.',
  ],
  'problem.remedy.reviewOwnerAccess': [
    'Revisar el acceso de propietarios',
    'Revisar o acesso de proprietários',
  ],
  'problem.remedy.reviewUserStatus': [
    'Revisar el estado del usuario',
    'Revisar o estado do usuário',
  ],
  'problem.remedy.reviewExistingPerson': [
    'Revisar la persona existente',
    'Revisar a pessoa existente',
  ],
  'problem.remedy.reviewSupplierProfile': [
    'Revisar el perfil de proveedor',
    'Revisar o perfil de fornecedor',
  ],
  'problem.remedy.reviewUserAccess': [
    'Revisar el acceso del usuario',
    'Revisar o acesso do usuário',
  ],
  'problem.remedy.reviewMailboxIdentity': [
    'Revisar la identidad del buzón',
    'Revisar a identidade da caixa de correio',
  ],
  'problem.remedy.reviewUpdatedRecord': [
    'Revisar el registro actualizado',
    'Revisar o registro atualizado',
  ],
  'problem.remedy.correctEmail': ['Corregir el correo', 'Corrigir o e-mail'],
  'problem.remedy.enterReason': ['Introducir un motivo', 'Informar um motivo'],
  'Linked hours unavailable': ['Horas vinculadas no disponibles', 'Horas vinculadas indisponíveis'],
  'The selected logged hours are no longer available. Review the link before saving.': [
    'Las horas registradas seleccionadas ya no están disponibles. Revisa el vínculo antes de guardar.',
    'As horas registradas selecionadas não estão mais disponíveis. Revise o vínculo antes de salvar.',
  ],
  'problem.access.lastOwnerRequired': [
    'El último propietario activo debe conservar el acceso de propietario. Añade otro propietario antes de cambiar este rol.',
    'O último proprietário ativo deve manter o acesso de proprietário. Adicione outro proprietário antes de alterar esta função.',
  ],
  'problem.access.selfStatusBlocked': [
    'Un propietario no puede cambiar aquí el estado de su propia cuenta. Pide a otro propietario autorizado que revise la cuenta.',
    'Um proprietário não pode alterar aqui o estado da própria conta. Peça a outro proprietário autorizado que revise a conta.',
  ],
  'problem.access.canonicalOwnerProtected': [
    'La cuenta del propietario designado no se puede cambiar mediante esta acción de buzón.',
    'A conta do proprietário designado não pode ser alterada por esta ação de caixa de correio.',
  ],
  'problem.access.userInactive': [
    'El acceso al portal de esta persona fue retirado. Usa “Reactivar en el portal” en el mismo panel del buzón para darle acceso de nuevo y elegir el rol.',
    'O acesso ao portal desta pessoa foi removido. Use “Reativar no portal” no mesmo painel da caixa de correio para dar acesso de novo e escolher a função.',
  ],
  'problem.access.mailIdentityStale': [
    'Este vínculo de buzón cambió o se eliminó. Revisa la cuenta actualizada antes de intentarlo de nuevo.',
    'Este vínculo de caixa de correio mudou ou foi removido. Revise a conta atualizada antes de tentar novamente.',
  ],
  'problem.access.reasonRequired': [
    'Introduce un motivo para este cambio de acceso a la cuenta.',
    'Informe um motivo para esta alteração de acesso à conta.',
  ],
  'problem.access.emailAlreadyUsed': [
    'Una cuenta del portal ya utiliza este correo. Elige la persona existente u otro correo.',
    'Uma conta do portal já usa este e-mail. Escolha a pessoa existente ou outro e-mail.',
  ],
  'problem.access.personAlreadyHasLogin': [
    'Esta persona ya tiene acceso al portal. Revisa su cuenta existente en lugar de crear otro inicio de sesión.',
    'Esta pessoa já tem acesso ao portal. Revise a conta existente em vez de criar outro login.',
  ],
  'problem.access.personInactive': [
    'La persona seleccionada ya no está activa. Revisa su estado o elige una persona activa.',
    'A pessoa selecionada não está mais ativa. Revise o estado ou escolha uma pessoa ativa.',
  ],
  'problem.access.personRoleMismatch': [
    'La persona seleccionada tiene otro rol. Revisa su rol antes de conceder este acceso.',
    'A pessoa selecionada tem outra função. Revise a função antes de conceder este acesso.',
  ],
  'problem.access.personSupplierMismatch': [
    'La persona seleccionada pertenece a otro perfil de proveedor. Revisa ese perfil antes de conceder acceso.',
    'A pessoa selecionada pertence a outro perfil de fornecedor. Revise esse perfil antes de conceder acesso.',
  ],
  'problem.access.supplierHistoryLocked': [
    'Esta persona tiene historial de horas como proveedor. Revisa el perfil de proveedor existente antes de cambiarlo.',
    'Esta pessoa tem histórico de horas como fornecedor. Revise o perfil de fornecedor existente antes de alterá-lo.',
  ],
  'problem.access.supplierLoginRequired': [
    'Un coordinador de proveedor necesita acceso funcional al portal. Crea o restaura primero su inicio de sesión.',
    'Um coordenador de fornecedor precisa de acesso funcional ao portal. Crie ou restaure o login primeiro.',
  ],
  'problem.access.supplierWorkerRequired': [
    'Solo las cuentas de trabajador pueden recibir un perfil de proveedor. Elige un trabajador o revisa el rol de esta persona.',
    'Só contas de trabalhador podem receber um perfil de fornecedor. Escolha um trabalhador ou revise a função desta pessoa.',
  ],
  'problem.access.emailInvalid': [
    'Introduce una dirección de correo válida para esta cuenta del portal.',
    'Informe um endereço de e-mail válido para esta conta do portal.',
  ],
  'problem.access.workforceProfileInvalid': [
    'Elige una persona y un perfil laboral válido.',
    'Escolha uma pessoa e um perfil de trabalho válido.',
  ],
  'problem.access.workforceSupplierRequired': [
    'Elige un proveedor antes de asignar el perfil de Coordinador de proveedor o Técnico externo.',
    'Escolha um fornecedor antes de atribuir o perfil de Coordenador de fornecedor ou Técnico externo.',
  ],
  'problem.access.workforceSupplierInactive': [
    'El proveedor seleccionado ya no está activo. No se guardó este perfil laboral. Revisa el estado del proveedor o elige uno activo.',
    'O fornecedor selecionado já não está ativo. Este perfil de trabalho não foi guardado. Revise o estado do fornecedor ou escolha um fornecedor ativo.',
  ],
  'problem.access.workforceSupplierUnavailableOption': [
    'El proveedor seleccionado anteriormente está inactivo o no disponible',
    'O fornecedor anteriormente selecionado está inativo ou indisponível',
  ],
  'problem.remedy.reviewSupplierStatus': [
    'Revisar estado del proveedor',
    'Rever estado do fornecedor',
  ],
  'problem.access.accountInactive': [
    'Tu cuenta del portal ya no está activa. Contacta a un propietario para revisar el acceso antes de cambiar el equipo.',
    'A sua conta do portal já não está ativa. Entre em contato com um proprietário para rever o acesso antes de alterar a equipe.',
  ],
  'problem.access.teamSessionExpired': [
    'Tu sesión caducó antes de este cambio del equipo. Vuelve a iniciar sesión y revisa el directorio actual antes de intentarlo de nuevo.',
    'A sua sessão expirou antes desta alteração da equipe. Inicie sessão novamente e revise o diretório atual antes de tentar novamente.',
  ],
  'problem.access.workforceSupplierCue': [
    'Se requiere un proveedor para los perfiles de Coordinador de proveedor y Técnico externo.',
    'É necessário um fornecedor para os perfis de Coordenador de fornecedor e Técnico externo.',
  ],
  'problem.access.localCredentialsInvalid': [
    'Se requiere un nombre y una contraseña de 12 a 128 caracteres.',
    'É necessário um nome e uma senha de 12 a 128 caracteres.',
  ],
  'problem.access.passwordInvalid': [
    'Usa una contraseña de 12 a 128 caracteres.',
    'Use uma senha de 12 a 128 caracteres.',
  ],
  'problem.access.passwordUnchanged': [
    'Elige una contraseña distinta de la actual.',
    'Escolha uma senha diferente da atual.',
  ],
  'problem.access.passwordCurrentInvalid': [
    'La contraseña actual no es correcta.',
    'A senha atual não está correta.',
  ],
  'problem.access.passwordUserInactive': [
    'Restaura el acceso de esta persona antes de ponerle una contraseña nueva.',
    'Restaure o acesso desta pessoa antes de definir uma nova senha.',
  ],
  'problem.access.passwordTargetNotAllowed': [
    'La contraseña de esta cuenta solo se puede cambiar desde su propio perfil.',
    'A senha desta conta só pode ser alterada no próprio perfil.',
  ],
  'problem.access.passwordMailUnavailable': [
    'El servidor de correo no confirmó el cambio, así que no se cambió nada y la contraseña anterior sigue funcionando. Inténtalo de nuevo en unos minutos.',
    'O servidor de e-mail não confirmou a alteração, então nada foi alterado e a senha anterior continua funcionando. Tente novamente em alguns minutos.',
  ],
  'problem.access.passwordMailUnavailableFirst': [
    'El servidor de correo no confirmó la primera contraseña, así que no se guardó nada y esta persona todavía no puede iniciar sesión. Inténtalo de nuevo en unos minutos.',
    'O servidor de e-mail não confirmou a primeira senha, então nada foi salvo e esta pessoa ainda não consegue entrar. Tente novamente em alguns minutos.',
  ],
  'problem.access.passwordMailboxMismatch': [
    'El buzón de esta persona ya no coincide con su cuenta del portal. Revisa la pestaña Buzones antes de restablecer la contraseña.',
    'A caixa de correio desta pessoa não corresponde mais à conta do portal. Revise a aba Caixas de correio antes de redefinir a senha.',
  ],
  'problem.access.passwordLocalSaveFailed': [
    'El portal no pudo guardar la contraseña nueva. No se cambió nada. Inténtalo de nuevo.',
    'O portal não conseguiu salvar a nova senha. Nada foi alterado. Tente novamente.',
  ],
  'problem.access.passwordLocalPending': [
    'La contraseña del Webmail cambió, pero el portal aún no pudo guardarla. Envía otra vez la misma contraseña nueva.',
    'A senha do Webmail foi alterada, mas o portal ainda não conseguiu salvá-la. Envie a mesma nova senha novamente.',
  ],
  'problem.access.localRoleInvalid': [
    'Elige un rol de acceso válido.',
    'Escolha uma função de acesso válida.',
  ],
  'problem.access.supplierRequired': [
    'Selecciona un proveedor para este rol de acceso.',
    'Selecione um fornecedor para esta função de acesso.',
  ],
  'problem.access.statusInvalid': [
    'Elige una persona y un estado de cuenta válido.',
    'Escolha uma pessoa e um estado de conta válido.',
  ],
  'problem.access.statusPersonUnavailable': [
    'Esta persona ya no está en el directorio del equipo. Revisa el directorio actual antes de cambiar el acceso a la cuenta.',
    'Esta pessoa já não está no diretório da equipe. Revise o diretório atual antes de alterar o acesso à conta.',
  ],
  'problem.access.workerProfileInvalid': [
    'Completa el nombre, correo y rol de la persona antes de guardar.',
    'Preencha o nome, e-mail e função da pessoa antes de salvar.',
  ],
  'problem.access.linkedMailboxEmail': [
    'Esta persona tiene una dirección de buzón vinculada. Cambia la identidad del buzón mediante el procedimiento autorizado de cuentas de correo.',
    'Esta pessoa tem um endereço de caixa de correio vinculado. Altere a identidade da caixa de correio pelo procedimento autorizado de contas de e-mail.',
  ],
  'Project no longer available': ['Proyecto ya no disponible', 'Projeto não está mais disponível'],
  'This project is no longer available for this expense. Review the project selection before saving.':
    [
      'Este proyecto ya no está disponible para este gasto. Revisa la selección del proyecto antes de guardar.',
      'Este projeto não está mais disponível para esta despesa. Revise a seleção do projeto antes de salvar.',
    ],
  'problem.remedy.reviewAssignments': ['Revisar asignaciones', 'Revisar atribuições'],
  'problem.remedy.chooseAvailableWorker': [
    'Elegir un trabajador disponible',
    'Escolher um trabalhador disponível',
  ],
  'problem.project.clientCurrencyMismatch': [
    'La moneda del proyecto debe coincidir con la del cliente seleccionado.',
    'A moeda do projeto deve corresponder à moeda do cliente selecionado.',
  ],
  'problem.project.initialWorkerDuplicate': [
    'Se seleccionó un trabajador más de una vez. Deja una sola entrada por trabajador.',
    'Um trabalhador foi selecionado mais de uma vez. Mantenha apenas uma entrada por trabalhador.',
  ],
  'problem.project.initialWorkerUnavailable': [
    'Un trabajador seleccionado ya no está activo. Elige un trabajador disponible.',
    'Um trabalhador selecionado não está mais ativo. Escolha um trabalhador disponível.',
  ],
  'problem.project.initialWorkerDateOutsideProject': [
    'La asignación del trabajador debe comenzar dentro de las fechas del proyecto. Revisa la fecha de inicio.',
    'A atribuição do trabalhador deve começar dentro das datas do projeto. Revise a data de início.',
  ],
  'Review client currency': ['Revisar la moneda del cliente', 'Revisar a moeda do cliente'],
  'Review selected workers': [
    'Revisar los trabajadores seleccionados',
    'Revisar os trabalhadores selecionados',
  ],
  'Review project dates': ['Revisar las fechas del proyecto', 'Revisar as datas do projeto'],
  'problem.project.assignmentOverlap': [
    'Este trabajador ya tiene una asignación que se solapa en este proyecto. Revisa las fechas de la asignación existente.',
    'Este trabalhador já tem uma atribuição sobreposta neste projeto. Revise as datas da atribuição existente.',
  ],
  'problem.project.assignmentOverlapDates': [
    'Esta persona ya está en este proyecto del {starts} al {ends}. Elige una fecha de inicio posterior al {ends}.',
    'Esta pessoa já está neste projeto de {starts} a {ends}. Escolha uma data de início depois de {ends}.',
  ],
  'problem.project.assignmentWorkerUnavailable': [
    'Este trabajador ya no está activo. Elige un trabajador disponible antes de asignarlo.',
    'Este trabalhador não está mais ativo. Escolha um trabalhador disponível antes de atribuí-lo.',
  ],
  'problem.client.stale': [
    'Este cliente cambió mientras lo editabas. Revisa el cliente actualizado antes de guardar de nuevo.',
    'Este cliente mudou durante a edição. Revise o cliente atualizado antes de salvar novamente.',
  ],
  'problem.project.stale': [
    'Este proyecto cambió mientras lo editabas. Revisa su estado actual antes de guardar de nuevo.',
    'Este projeto mudou durante a edição. Revise o estado atual antes de salvar novamente.',
  ],
  'problem.assignment.stale': [
    'Esta asignación cambió mientras la editabas. Revisa las fechas actuales antes de guardar de nuevo.',
    'Esta atribuição mudou durante a edição. Revise as datas atuais antes de salvar novamente.',
  ],
  'problem.client.closeOpenProjects': [
    'Cierra o archiva los proyectos abiertos del cliente antes de cerrar el cliente.',
    'Feche ou arquive os projetos abertos do cliente antes de fechar o cliente.',
  ],
  'problem.project.clientArchived': [
    'El cliente está archivado. Revisa el estado del cliente antes de activar este proyecto.',
    'O cliente está arquivado. Revise o estado do cliente antes de ativar este projeto.',
  ],
  'problem.client.transitionNotAllowed': [
    'El cambio de estado solicitado para el cliente no está permitido desde su estado actual.',
    'A mudança de estado solicitada para o cliente não é permitida a partir do estado atual.',
  ],
  'problem.project.transitionNotAllowed': [
    'El cambio de estado solicitado para el proyecto no está permitido desde su estado actual.',
    'A mudança de estado solicitada para o projeto não é permitida a partir do estado atual.',
  ],
  'problem.record.notArchived': [
    'Solo se puede restaurar un registro archivado. Revisa su estado actual.',
    'Só é possível restaurar um registro arquivado. Revise o estado atual.',
  ],
  'problem.record.restoreTargetMissing': [
    'Este registro archivado no tiene un estado anterior seguro al que restaurarlo. Consulta al propietario para su revisión.',
    'Este registro arquivado não tem um estado anterior seguro para restauração. Contate o proprietário para revisão.',
  ],
  'problem.client.deleteHasProjects': [
    'Este cliente aún tiene proyectos. Revísalos y archiva el cliente si se debe conservar el historial.',
    'Este cliente ainda tem projetos. Revise-os e arquive o cliente se o histórico precisar ser preservado.',
  ],
  'problem.client.deleteHasInvoices': [
    'Este cliente aparece en el historial de facturas. Archívalo en lugar de eliminarlo.',
    'Este cliente aparece no histórico de faturas. Arquive-o em vez de excluí-lo.',
  ],
  'problem.client.contactBillingHistory': [
    'Este contacto se usa en el historial de facturación y no se puede eliminar. Actualiza el contacto de facturación activo.',
    'Este contato é usado no histórico de faturamento e não pode ser excluído. Atualize o contato de faturamento ativo.',
  ],
  'problem.client.billingContactRequired': [
    'Mantén un correo de facturación u otro contacto de facturación antes de eliminar este contacto.',
    'Mantenha um e-mail de faturamento ou outro contato de faturamento antes de remover este contato.',
  ],
  'problem.assignment.inactive': [
    'Esta asignación ya no está activa. Revisa la asignación actual antes de hacer cambios.',
    'Esta atribuição não está mais ativa. Revise a atribuição atual antes de fazer alterações.',
  ],
  'problem.project.activeClientRequired': [
    'El cliente seleccionado ya no está activo. Elige un cliente activo o revisa su estado.',
    'O cliente selecionado não está mais ativo. Escolha um cliente ativo ou revise o estado dele.',
  ],
  'problem.project.managerUnavailable': [
    'El responsable de proyecto seleccionado ya no está activo. Elige un responsable disponible.',
    'O gerente de projeto selecionado não está mais ativo. Escolha um gerente disponível.',
  ],
  'problem.project.deleteHasTime': [
    'Este proyecto tiene registros de horas y no se puede eliminar. Archiva el proyecto.',
    'Este projeto tem registros de horas e não pode ser excluído. Arquive o projeto.',
  ],
  'problem.project.deleteHasExpenses': [
    'Este proyecto tiene gastos y no se puede eliminar. Archiva el proyecto.',
    'Este projeto tem despesas e não pode ser excluído. Arquive o projeto.',
  ],
  'problem.project.deleteHasInvoices': [
    'Este proyecto tiene facturas y no se puede eliminar. Archiva el proyecto.',
    'Este projeto tem faturas e não pode ser excluído. Arquive o projeto.',
  ],
  'problem.project.deleteHasDailyReports': [
    'Este proyecto tiene partes diarios de campo y no se puede eliminar. Archiva el proyecto.',
    'Este projeto tem relatórios diários de campo e não pode ser excluído. Arquive o projeto.',
  ],
  'problem.project.deleteHasTechnicalReports': [
    'Este proyecto tiene informes técnicos y no se puede eliminar. Archiva el proyecto.',
    'Este projeto tem relatórios técnicos e não pode ser excluído. Arquive o projeto.',
  ],
  'Choose an active worker.': ['Elige un trabajador activo.', 'Escolha um trabalhador ativo.'],
  'Review assignments': ['Revisar asignaciones', 'Revisar atribuições'],
  'Choose an available worker': [
    'Elegir un trabajador disponible',
    'Escolher um trabalhador disponível',
  ],
  'Review client projects': ['Revisar los proyectos del cliente', 'Revisar os projetos do cliente'],
  'Review client status': ['Revisar el estado del cliente', 'Revisar o estado do cliente'],
  'Archive client': ['Archivar cliente', 'Arquivar cliente'],
  'Close client': ['Cerrar cliente', 'Fechar cliente'],
  'Reopen client': ['Reabrir cliente', 'Reabrir cliente'],
  'Review billing contact': [
    'Revisar el contacto de facturación',
    'Revisar o contato de faturamento',
  ],
  'Add billing contact': ['Añadir contacto de facturación', 'Adicionar contato de faturamento'],
  'Archive project': ['Archivar proyecto', 'Arquivar projeto'],
  'Choose an available manager': [
    'Elegir un responsable disponible',
    'Escolher um gerente disponível',
  ],
  'This crew member is no longer available for this project and date. Review the selection before saving.':
    [
      'Este miembro del equipo ya no está disponible para este proyecto y fecha. Revisa la selección antes de guardar.',
      'Este integrante da equipe não está mais disponível para este projeto e data. Revise a seleção antes de salvar.',
    ],
  'Crew member unavailable': [
    'Miembro del equipo no disponible',
    'Integrante da equipe indisponível',
  ],
  'problem.billing.ownerRequired': [
    'Un propietario debe realizar esta acción de facturación. Consulta a un propietario para revisar el registro.',
    'Um proprietário deve realizar esta ação de faturamento. Contate um proprietário para revisar o registro.',
  ],
  'problem.billing.sessionExpired': [
    'Tu sesión terminó antes de guardar este cambio de facturación. Inicia sesión de nuevo y revisa el registro antes de reintentarlo.',
    'Sua sessão terminou antes de salvar esta alteração de faturamento. Entre novamente e revise o registro antes de tentar de novo.',
  ],
  'problem.billing.planningInvoiceLocked': [
    'Esta factura se emitió mientras la editabas. No se pueden cambiar las fechas de planificación de una factura emitida. Revisa la factura actual.',
    'Esta fatura foi emitida enquanto você a editava. As datas de planejamento de uma fatura emitida não podem ser alteradas. Revise a fatura atual.',
  ],
  'problem.billing.planningAttemptNotSaved': [
    'Las fechas que intentaste guardar siguen visibles abajo, pero no se guardaron.',
    'As datas que você tentou salvar continuam visíveis abaixo, mas não foram salvas.',
  ],
  'problem.billing.semiMonthlyRuleInvalid': [
    'La facturación quincenal actualmente cubre los días 1–15 y del 16 al fin de mes. Elige la división de mes completo disponible.',
    'A faturação quinzenal abrange atualmente os dias 1–15 e do dia 16 até ao fim do mês. Escolha a divisão de mês completo disponível.',
  ],
  'problem.billing.savedSemiMonthlyRuleNotApplied': [
    'La división guardada de este flujo no se aplica. La facturación quincenal actualmente cubre las dos mitades de cada mes. Revisa el flujo y el período de la factura antes de crear un borrador.',
    'A divisão guardada deste fluxo não é aplicada. A faturação quinzenal abrange atualmente as duas metades de cada mês. Revise o fluxo e o período da fatura antes de criar um rascunho.',
  ],
  'problem.billing.savedSemiMonthlyRuleContactFinance': [
    'La división guardada de este flujo no se aplica. La facturación quincenal actualmente cubre las dos mitades de cada mes. Pide a Finanzas que revise el flujo y el período de la factura antes de crear un borrador.',
    'A divisão guardada deste fluxo não é aplicada. A faturação quinzenal abrange atualmente as duas metades de cada mês. Peça à equipe financeira que revise o fluxo e o período da fatura antes da criação de um rascunho.',
  ],
  'problem.billing.taxProfileUnavailable': [
    'Este perfil fiscal ya no está activo. Revisa la configuración de facturación actual antes de volver a intentarlo.',
    'Este perfil tributário não está mais ativo. Revise a configuração de faturamento atual antes de tentar novamente.',
  ],
  'problem.billing.taxProfileApprovedInvoiceBlocksArchive': [
    'Este perfil fiscal se usa en una factura aprobada. Emite o recalcula la factura afectada antes de archivar el perfil.',
    'Este perfil tributário é usado por uma fatura aprovada. Emita ou recalcule a fatura afetada antes de arquivar o perfil.',
  ],
  'problem.billing.selectedIssuerUnavailable': [
    'La entidad emisora seleccionada está archivada o ya no está disponible. Revisa las entidades emisoras actuales y elige una activa.',
    'A entidade emissora selecionada está arquivada ou não está mais disponível. Revise as entidades emissoras atuais e escolha uma ativa.',
  ],
  'problem.billing.streamTaxProfileUnavailable': [
    'El perfil fiscal seleccionado está archivado o ya no está disponible. Revisa la configuración de facturación y elige un perfil activo.',
    'O perfil tributário selecionado está arquivado ou não está mais disponível. Revise a configuração de faturamento e escolha um perfil ativo.',
  ],
  'problem.billing.streamTaxProfileIssuerMismatch': [
    'El perfil fiscal seleccionado pertenece a otra entidad emisora. Elige un perfil fiscal para la entidad seleccionada.',
    'O perfil tributário selecionado pertence a outra entidade emissora. Escolha um perfil tributário para a entidade selecionada.',
  ],
  'problem.billing.streamTaxProfileCurrencyMismatch': [
    'El perfil fiscal seleccionado usa una moneda distinta de la línea de facturación. Elige un perfil con la moneda de la línea.',
    'O perfil tributário selecionado usa uma moeda diferente da linha de faturamento. Escolha um perfil com a moeda da linha.',
  ],
  'problem.billing.streamTaxProfileChanged': [
    'El perfil fiscal seleccionado cambió mientras editabas y ya no coincide con la entidad emisora, la moneda o el estado activo de la línea. Revisa la configuración antes de volver a intentarlo.',
    'O perfil tributário selecionado mudou enquanto você editava e não corresponde mais à entidade emissora, à moeda ou ao estado ativo da linha. Revise a configuração antes de tentar novamente.',
  ],
  'problem.billing.adjustmentOriginalUnavailable': [
    'La factura original ya no está emitida o disponible para este ajuste. Revisa su estado actual antes de crear otro ajuste.',
    'A fatura original não está mais emitida ou disponível para este ajuste. Revise o estado atual antes de criar outro ajuste.',
  ],
  'problem.billing.creditRestoreStateBlocked': [
    'Este abono ya no se puede restaurar porque no es un abono emitido y pendiente de pago sin historial de pagos o reversiones. Revisa su estado actual.',
    'Esta nota de crédito não pode mais ser restaurada porque não é uma nota emitida e não paga, sem histórico de pagamentos ou estornos. Revise seu estado atual.',
  ],
  'problem.billing.creditRestoreChanged': [
    'Este abono cambió mientras se aplicaba la reparación. Revisa su estado actual antes de volver a intentarlo.',
    'Esta nota de crédito mudou enquanto a correção era aplicada. Revise seu estado atual antes de tentar novamente.',
  ],
  'problem.billing.financeRequired': [
    'Se requiere acceso a Finanzas para esta acción de facturación. Consulta a un administrador de Finanzas.',
    'É necessário acesso a Finanças para esta ação de faturamento. Contate um administrador de Finanças.',
  ],
  'problem.billing.idempotencyReused': [
    'Esta clave de solicitud ya se usó con otros datos. Revisa el registro existente antes de enviar una nueva solicitud.',
    'Esta chave de solicitação já foi usada com outros dados. Revise o registro existente antes de enviar uma nova solicitação.',
  ],
  'problem.billing.recordChanged': [
    'Este registro de facturación o sus orígenes cambiaron mientras lo revisabas. Revisa el registro actual antes de decidir qué hacer.',
    'Este registro de faturamento ou suas origens mudaram durante a revisão. Revise o registro atual antes de decidir o que fazer.',
  ],
  'problem.billing.approvedInvoiceRequired': [
    'Esta factura ya no es un borrador aprobado sin emitir. Revisa su estado actual antes de recalcularla o emitirla.',
    'Esta fatura não é mais um rascunho aprovado e não emitido. Revise o estado atual antes de recalcular ou emitir.',
  ],
  'problem.billing.draftStateRequired': [
    'La factura ya pasó del estado de borrador editable. Revísala antes de hacer otro cambio.',
    'A fatura já passou do estado de rascunho editável. Revise-a antes de fazer outra alteração.',
  ],
  'problem.billing.pdfNotReady': [
    'El PDF de la factura sigue pendiente o falló. Comprueba el estado del archivo antes de enviarlo o descargarlo.',
    'O PDF da fatura ainda está pendente ou falhou. Confira o estado do arquivo antes de enviar ou baixar.',
  ],
  'problem.billing.exportFailed': [
    'Esta exportación falló. Revisa el estado del paquete y solicita un nuevo intento autorizado para este archivo.',
    'Esta exportação falhou. Revise o estado do pacote e solicite uma nova tentativa autorizada para este arquivo.',
  ],
  'problem.billing.exportPending': [
    'Esta exportación sigue en cola o en proceso. Comprueba el estado del paquete antes de descargarla.',
    'Esta exportação ainda está na fila ou em processamento. Confira o estado do pacote antes de baixar.',
  ],
  'problem.billing.packFinal': [
    'Este paquete contable es definitivo y no se puede cambiar. Revisa los archivos existentes o crea una nueva revisión.',
    'Este pacote contábil é final e não pode ser alterado. Revise os arquivos existentes ou crie uma nova revisão.',
  ],
  'problem.billing.voidCollectionsPresent': [
    'Esta factura tiene cobros. Revisa y revierte los pagos correspondientes antes de que un propietario pueda anularla.',
    'Esta fatura tem recebimentos. Revise e estorne os pagamentos aplicáveis antes que um proprietário possa anulá-la.',
  ],
  'problem.billing.paymentBlocked': [
    'El pago no se puede registrar en el estado actual de la factura o con este importe o fecha. Revisa el libro de la factura y los datos del pago.',
    'O pagamento não pode ser registrado no estado atual da fatura ou com este valor ou data. Revise o livro da fatura e os dados do pagamento.',
  ],
  'problem.billing.invoiceStateBlocked': [
    'La factura no está en un estado que permita esta acción. Revisa su estado actual y su historial.',
    'A fatura não está em um estado que permita esta ação. Revise o estado atual e o histórico.',
  ],
  'problem.billing.issueConfigurationBlocked': [
    'La entidad emisora, el perfil fiscal o la moneda de la factura ya no están listos para emitirla. Pide a Finanzas que revise la configuración.',
    'A entidade emissora, o perfil fiscal ou a moeda da fatura não estão mais prontos para emissão. Peça à equipe de Finanças que revise a configuração.',
  ],
  'problem.billing.recalculationDetailsRequired': [
    'Introduce un motivo y usa la versión actual de la factura antes de recalcularla.',
    'Informe um motivo e use a versão atual da fatura antes de recalcular.',
  ],
  'problem.billing.adjustmentAmountBlocked': [
    'El importe del ajuste no es válido o supera el importe restante de la factura original. Revisa sus abonos y el importe.',
    'O valor do ajuste é inválido ou excede o valor restante da fatura original. Revise os créditos e o valor.',
  ],
  'action.billing.invoiceAlreadyIssued': [
    'La factura {invoiceNumber} ya se emitió.',
    'A fatura {invoiceNumber} já foi emitida.',
  ],
  'action.billing.paymentAlreadyRecorded': [
    'Este pago ya está registrado.',
    'Este pagamento já foi registrado.',
  ],
  'problem.document.notFound': [
    'Este documento ya no está disponible. Actualiza la lista de documentos antes de continuar.',
    'Este documento não está mais disponível. Atualize a lista de documentos antes de continuar.',
  ],
  'problem.expenseReceipt.downloadSignInRequired': [
    'Tu sesión terminó. Inicia sesión de nuevo y vuelve a este gasto para abrir su recibo.',
    'Sua sessão terminou. Entre novamente e volte a esta despesa para abrir o recibo.',
  ],
  'problem.expenseReceipt.downloadUnavailable': [
    'Este recibo no está disponible para este gasto o tu acceso actual. Revisa el gasto y consulta a un propietario si aún lo necesitas.',
    'Este recibo não está disponível para esta despesa ou para seu acesso atual. Revise a despesa e consulte um proprietário se ainda precisar dele.',
  ],
  'problem.expenseReceipt.downloadFileMissing': [
    'Falta el archivo del recibo. Pide a un propietario que revise el registro del gasto antes de volver a intentarlo.',
    'O arquivo do recibo está ausente. Peça a um proprietário que revise o registro da despesa antes de tentar novamente.',
  ],
  'problem.expenseReceipt.downloadIntegrityBlocked': [
    'No se pudo verificar el recibo, por lo que se bloqueó su vista previa. Pide a un propietario que revise el archivo.',
    'Não foi possível verificar o recibo; por isso, a pré-visualização foi bloqueada. Peça a um proprietário que revise o arquivo.',
  ],
  'problem.expenseReceipt.downloadServiceUnavailable': [
    'No pudimos preparar la vista previa del recibo. El gasto no cambió; inténtalo más tarde. Referencia: {correlationId}.',
    'Não foi possível preparar a pré-visualização do recibo. A despesa não foi alterada; tente mais tarde. Referência: {correlationId}.',
  ],
  'problem.expenseReceipt.downloadNetworkUnavailable': [
    'No se pudo acceder al recibo. El gasto no cambió. Comprueba la conexión y vuelve a intentar Ver.',
    'Não foi possível acessar o recibo. A despesa não foi alterada. Verifique a conexão e tente Ver novamente.',
  ],
  'problem.expenseReceipt.downloadInvalidResponse': [
    'No se pudo verificar la respuesta del recibo. El gasto no cambió. Revisa este gasto y vuelve a intentarlo.',
    'Não foi possível verificar a resposta do recibo. A despesa não foi alterada. Revise esta despesa e tente novamente.',
  ],
  'problem.expenseReceipt.previewBlocked': [
    'Tu navegador bloqueó la vista previa del recibo. Permite las ventanas emergentes de este sitio y vuelve a elegir Ver.',
    'Seu navegador bloqueou a pré-visualização do recibo. Permita janelas pop-up para este site e escolha Ver novamente.',
  ],
  'problem.expenseReceipt.tryViewAgain': ['Volver a intentar Ver', 'Tentar Ver novamente'],
  'problem.document.downloadSignInRequired': [
    'Tu sesión terminó. Inicia sesión de nuevo y vuelve a Documentos para descargar el archivo.',
    'Sua sessão terminou. Entre novamente e volte a Documentos para baixar o arquivo.',
  ],
  'problem.document.downloadUnavailable': [
    'Este documento no está disponible. Actualiza Documentos y elige un archivo al que tengas acceso.',
    'Este documento não está disponível. Atualize Documentos e escolha um arquivo ao qual você tenha acesso.',
  ],
  'problem.document.downloadFileMissing': [
    'Falta el archivo de este documento. Pide al propietario que revise el registro del documento antes de volver a intentarlo.',
    'O arquivo deste documento está ausente. Peça ao proprietário que revise o registro do documento antes de tentar novamente.',
  ],
  'problem.document.downloadIntegrityBlocked': [
    'No se pudo verificar este documento, por lo que se bloqueó la descarga. Pide al propietario que lo revise antes de volver a intentarlo.',
    'Não foi possível verificar este documento; por isso, o download foi bloqueado. Peça ao proprietário que o revise antes de tentar novamente.',
  ],
  'problem.document.downloadServiceUnavailable': [
    'No pudimos preparar esta descarga. El documento no cambió; inténtalo de nuevo más tarde. Referencia: {correlationId}.',
    'Não foi possível preparar este download. O documento não foi alterado; tente novamente mais tarde. Referência: {correlationId}.',
  ],
  'problem.document.downloadNetworkUnavailable': [
    'No se pudo acceder al archivo. Tu documento no cambió. Comprueba la conexión y vuelve a intentar Ver o Descargar.',
    'Não foi possível acessar o arquivo. Seu documento não foi alterado. Verifique a conexão e tente Ver ou Baixar novamente.',
  ],
  'problem.document.downloadInvalidResponse': [
    'No se pudo verificar la respuesta de la descarga. Tu documento no cambió. Vuelve a Documentos e inténtalo de nuevo.',
    'Não foi possível verificar a resposta do download. Seu documento não foi alterado. Volte a Documentos e tente novamente.',
  ],
  'problem.document.previewBlocked': [
    'Tu navegador bloqueó la vista previa del documento. Permite las ventanas emergentes de este sitio o usa Descargar.',
    'Seu navegador bloqueou a pré-visualização do documento. Permita janelas pop-up para este site ou use Baixar.',
  ],
  'problem.document.accessRequired': [
    'No tienes permiso para cambiar este documento. Consulta a su propietario o a un administrador autorizado.',
    'Você não tem permissão para alterar este documento. Contate o proprietário ou um administrador autorizado.',
  ],
  'problem.document.traceableImmutable': [
    'Este documento forma parte del historial trazable. Archívalo o sustitúyelo mediante el procedimiento permitido.',
    'Este documento faz parte do histórico rastreável. Arquive-o ou substitua-o pelo procedimento permitido.',
  ],
  'problem.document.changed': [
    'El documento cambió mientras este formulario estaba abierto. Revisa su estado actual antes de intentar otra acción.',
    'O documento mudou enquanto este formulário estava aberto. Revise o estado atual antes de tentar outra ação.',
  ],
  'problem.document.archiveReasonRequired': [
    'El motivo es opcional. Puedes usar hasta 500 caracteres.',
    'O motivo é opcional. Use até 500 caracteres.',
  ],
  'problem.document.archiveRequiresCurrentCommitted': [
    'Este documento ya no es un documento vigente y confirmado. Revisa su estado actual antes de archivarlo.',
    'Este documento não é mais um documento atual e confirmado. Revise o estado atual antes de arquivá-lo.',
  ],
  'problem.document.sessionExpired': [
    'Tu sesión terminó. Inicia sesión de nuevo, comprueba la lista de documentos y vuelve a adjuntar cualquier archivo antes de reintentar.',
    'Sua sessão terminou. Entre novamente, confira a lista de documentos e anexe qualquer arquivo novamente antes de tentar de novo.',
  ],
  'problem.document.classificationInvalid': [
    'Elige una clasificación válida de acceso al documento.',
    'Escolha uma classificação válida de acesso ao documento.',
  ],
  'problem.document.fileRequired': [
    'Elige un documento privado para cargar.',
    'Escolha um documento privado para enviar.',
  ],
  'problem.document.metadataRequired': [
    'Elige un proyecto, un tipo de documento y una descripción antes de cargarlo.',
    'Escolha um projeto, um tipo de documento e uma descrição antes de enviar.',
  ],
  'problem.document.sensitivityInvalid': [
    'Elige un nivel de sensibilidad válido para este documento.',
    'Escolha um nível de sensibilidade válido para este documento.',
  ],
  'problem.document.fileTypeOrSizeInvalid': [
    'Elige un archivo PDF, ZIP, imagen o texto compatible de 50 MB como máximo.',
    'Escolha um arquivo PDF, ZIP, imagem ou texto compatível de até 50 MB.',
  ],
  'problem.document.fileContentInvalid': [
    'El nombre o el contenido del documento no coincide con el tipo de archivo. Elige un archivo válido y adjúntalo de nuevo.',
    'O nome ou o conteúdo do documento não corresponde ao tipo de arquivo. Escolha um arquivo válido e anexe-o novamente.',
  ],
  'problem.document.financeRoleRequired': [
    'Solo un propietario o administrador de Finanzas puede registrar un documento financiero. Contacta con un administrador autorizado.',
    'Somente um proprietário ou administrador de Finanças pode registrar um documento financeiro. Contate um administrador autorizado.',
  ],
  'problem.document.storageUnavailable': [
    'No se pudo guardar el documento de forma segura. Consulta la lista de documentos antes de intentarlo de nuevo.',
    'Não foi possível armazenar o documento com segurança. Verifique a lista de documentos antes de tentar novamente.',
  ],
  'problem.document.typeInvalid': [
    'Elige qué es este documento, por ejemplo Informe de servicio.',
    'Escolha o que é este documento, por exemplo Relatório de serviço.',
  ],
  'problem.document.workDateInvalid': [
    'Indica el día de trabajo, o una fecha Desde y Hasta con Hasta igual o posterior a Desde (92 días como máximo).',
    'Informe o dia de trabalho, ou uma data De e Até com Até igual ou posterior a De (no máximo 92 dias).',
  ],
  'problem.document.reclassifyConfirmExpense': [
    'Este archivo es el recibo de un gasto. Marca la confirmación para cambiar su tipo; el gasto conserva el archivo.',
    'Este arquivo é o recibo de uma despesa. Marque a confirmação para mudar o tipo; a despesa mantém o arquivo.',
  ],
  'problem.document.idRequired': [
    'Selecciona un documento antes de continuar.',
    'Selecione um documento antes de continuar.',
  ],
  'Review invoice': ['Revisar factura', 'Revisar fatura'],
  'Review invoice ledger': ['Revisar el libro de la factura', 'Revisar o livro da fatura'],
  'Review billing setup': [
    'Revisar la configuración de facturación',
    'Revisar a configuração de faturamento',
  ],
  'Days 1–15 and 16–month end': [
    'Días 1–15 y del 16 al fin de mes',
    'Dias 1–15 e do dia 16 até ao fim do mês',
  ],
  'Semi-monthly billing currently covers both halves of each month.': [
    'La facturación quincenal actualmente cubre las dos mitades de cada mes.',
    'A faturação quinzenal abrange atualmente as duas metades de cada mês.',
  ],
  'Previously entered unsupported rule': [
    'Regla anterior no admitida',
    'Regra anterior não suportada',
  ],
  'Choose the full-month split': [
    'Elige la división de mes completo',
    'Escolha a divisão de mês completo',
  ],
  'Review accounting pack': ['Revisar el paquete contable', 'Revisar o pacote contábil'],
  'Contact a finance administrator': [
    'Consultar a un administrador de Finanzas',
    'Contatar um administrador de Finanças',
  ],
  'Contact an owner': ['Consultar a un propietario', 'Contatar um proprietário'],
  'Contact the project owner to review access.': [
    'Consulta al propietario del proyecto para revisar el acceso.',
    'Contate o proprietário do projeto para revisar o acesso.',
  ],
  'Review logged hours': ['Revisar las horas registradas', 'Revisar as horas registradas'],
  'problem.time.weekChanged': [
    'La semana cambió desde que la abriste. Revisa los borradores actuales antes de enviarla.',
    'A semana mudou depois que você a abriu. Revise os rascunhos atuais antes de enviar.',
  ],
  'problem.time.linkedMealChanged': [
    'Una comida vinculada ya no coincide con su registro de horas. Revisa ambos borradores antes de enviar la semana.',
    'Uma refeição vinculada não corresponde mais ao registro de horas. Revise os dois rascunhos antes de enviar a semana.',
  ],
  'problem.time.submissionChanged': [
    'Este borrador cambió desde que lo abriste. Revisa el registro de horas actualizado antes de enviarlo.',
    'Este rascunho mudou desde que você o abriu. Revise o registro de horas atualizado antes de enviá-lo.',
  ],
  'problem.time.submissionNotDraft': [
    'Este registro de horas ahora está {status}; solo se pueden enviar borradores. Revisa el registro actualizado.',
    'Este registro de horas agora está {status}; somente rascunhos podem ser enviados. Revise o registro atualizado.',
  ],
  'problem.time.submissionLocked': [
    'Este registro está bloqueado. Revisa su estado y contacta con el administrador designado antes de cambiarlo.',
    'Este registro está bloqueado. Confira o status e entre em contato com o administrador designado antes de alterá-lo.',
  ],
  'problem.time.draftChanged': [
    'Este registro de horas cambió mientras lo editabas. Revisa el borrador actual antes de guardar.',
    'Este registro de horas mudou durante a edição. Revise o rascunho atual antes de salvar.',
  ],
  'problem.time.notEditableDraft': [
    'Solo se puede editar un borrador de horas desbloqueado que nunca se haya enviado. Revisa el registro o solicita una corrección.',
    'Só é possível editar um rascunho de horas desbloqueado que nunca foi enviado. Revise o registro ou solicite uma correção.',
  ],
  'problem.time.assignmentRequired': [
    'Tu acceso actual al proyecto y tu asignación para esta fecha de trabajo deben permitir este registro. Consulta al propietario del proyecto para revisar el acceso.',
    'Seu acesso atual ao projeto e sua atribuição para esta data de trabalho devem permitir este registro. Contate o proprietário do projeto para revisar o acesso.',
  ],
  'problem.time.otherWorkerOwnerRequired': [
    'Aquí solo un propietario puede registrar horas para otro trabajador. Consulta al propietario del proyecto para revisar el acceso.',
    'Aqui só um proprietário pode registrar horas para outro trabalhador. Contate o proprietário do projeto para revisar o acesso.',
  ],
  'problem.time.projectNotOperational': [
    'Este proyecto ya no permite nuevos registros de horas. Consulta al propietario del proyecto para revisar su estado.',
    'Este projeto não permite mais novos registros de horas. Contate o proprietário do projeto para revisar seu status.',
  ],
  'problem.time.otherWorkerWeekOwnerRequired': [
    'Solo un propietario puede enviar la semana de otro trabajador. Consulta al propietario del proyecto para revisar el acceso.',
    'Só um proprietário pode enviar a semana de outro trabalhador. Contate o proprietário do projeto para revisar o acesso.',
  ],
  'problem.time.supplierGrantExpired': [
    'Tu acceso de proveedor a este proyecto cambió mientras el formulario estaba abierto. Consulta a un propietario para renovarlo antes de guardar horas.',
    'Seu acesso de fornecedor a este projeto mudou enquanto o formulário estava aberto. Contate um proprietário para renová-lo antes de salvar horas.',
  ],
  'problem.time.workerAssignmentRequired': [
    'El trabajador seleccionado no tiene una asignación activa que cubra esta fecha de trabajo. Revisa el trabajador y la fecha.',
    'O trabalhador selecionado não tem uma atribuição ativa que cubra esta data de trabalho. Revise o trabalhador e a data.',
  ],
  'problem.time.intervalOverlap': [
    'Este trabajador ya tiene horas registradas en el intervalo seleccionado. Ajusta la hora de inicio o fin.',
    'Este trabalhador já tem horas registradas no intervalo selecionado. Ajuste o horário de início ou fim.',
  ],
  'problem.time.duplicateEntry': [
    'Ya existe un registro de horas idéntico para este trabajador y fecha. Revisa las horas guardadas. Si es otro trabajo, confírmalo abajo y vuelve a guardar.',
    'Já existe um registro de horas idêntico para este trabalhador e data. Revise as horas salvas. Se for outro trabalho, confirme abaixo e salve novamente.',
  ],
  'problem.crew.duplicateTime': [
    'Un trabajador seleccionado ya tiene horas idénticas para esta fecha. Revisa el registro guardado. Si es otro trabajo, confírmalo abajo y vuelve a guardar.',
    'Um trabalhador selecionado já tem horas idênticas para esta data. Revise o registro salvo. Se for outro trabalho, confirme abaixo e salve novamente.',
  ],
  'problem.time.expenseRetryChanged': [
    'Esta solicitud de horas y comida ya se usó con otros datos. Revisa los borradores guardados antes de intentarlo de nuevo.',
    'Esta solicitação de horas e refeição já foi usada com outros dados. Revise os rascunhos salvos antes de tentar novamente.',
  ],
  'problem.time.expenseRetryWithdrawn': [
    'Este par de horas y comida se retiró. Inicia un registro nuevo si necesitas volver a registrar el trabajo.',
    'Este par de horas e refeição foi retirado. Inicie um novo registro se precisar registrar o trabalho novamente.',
  ],
  'problem.linkedDraft.deleteTogether': [
    'Esta comida pertenece a un par vinculado de borradores de horas y comida. Retira ambos borradores juntos.',
    'Esta refeição pertence a um par vinculado de rascunhos de horas e refeição. Retire os dois juntos.',
  ],
  'problem.linkedDraft.withdrawInvalid': [
    'Revisa la versión actual del borrador. El motivo es opcional. Puedes usar hasta 2000 caracteres.',
    'Confira a versão atual do rascunho. O motivo é opcional. Use até 2000 caracteres.',
  ],
  'problem.linkedDraft.withdrawAccessRequired': [
    'No puedes retirar este par vinculado con tu acceso actual.',
    'Você não pode retirar este par vinculado com seu acesso atual.',
  ],
  'problem.linkedDraft.pairUnavailable': [
    'Este par vinculado no está disponible. Revisa ambos registros.',
    'Este par vinculado não está disponível. Revise os dois registros.',
  ],
  'problem.linkedDraft.withdrawChanged': [
    'Este par vinculado cambió o ya no se puede retirar. Revisa ambos registros.',
    'Este par vinculado mudou ou não pode mais ser retirado. Revise os dois registros.',
  ],
  'problem.linkedDraft.editTogether': [
    'Retira ambos borradores vinculados y crea un nuevo registro de horas y comida con los datos correctos.',
    'Retire os dois rascunhos vinculados e crie um novo registro de horas e refeição com os dados corretos.',
  ],
  'problem.linkedDraft.submitTogether': [
    'Envía los borradores vinculados de horas y comida juntos desde la revisión semanal de horas.',
    'Envie os rascunhos vinculados de horas e refeição juntos na revisão semanal de horas.',
  ],
  'problem.linkedDraft.submitTimeFirst': [
    'Envía la semana de horas vinculada antes de enviar este gasto de comida.',
    'Envie a semana de horas vinculada antes de enviar esta despesa de refeição.',
  ],
  'problem.linkedDraft.timeUnavailable': [
    'Las horas vinculadas no permiten enviar este gasto de comida. Revisa ambos registros.',
    'As horas vinculadas não permitem enviar esta despesa de refeição. Revise ambos os registros.',
  ],
  'problem.expenseWeek.linkedTimeDraft': [
    'Un gasto de comida está vinculado a horas aún en borrador. Envía primero la semana de horas y luego esta semana de gastos. No se envió ningún gasto.',
    'Uma despesa de refeição está vinculada a horas ainda em rascunho. Envie primeiro a semana de horas e depois esta semana de despesas. Nenhuma despesa foi enviada.',
  ],
  'problem.expenseWeek.dateOutsideAssignment': [
    'El {spentOn} queda fuera de la asignación activa de esta persona al proyecto. Corrige la fecha o pide al propietario que amplíe la asignación. No se guardó ningún borrador.',
    'A data {spentOn} está fora da atribuição ativa desta pessoa ao projeto. Corrija a data ou peça ao proprietário para ampliar a atribuição. Nenhum rascunho foi salvo.',
  ],
  'problem.expenseWeek.linkedTimeUnavailable': [
    'Un gasto de comida está vinculado a horas que no se pueden enviar. Revisa las horas y la comida vinculadas antes de volver a intentarlo. No se envió ningún gasto.',
    'Uma despesa de refeição está vinculada a horas que não podem ser enviadas. Revise as horas e a refeição vinculadas antes de tentar novamente. Nenhuma despesa foi enviada.',
  ],
  'problem.time.correctionAlreadyExists': [
    'Ya existe un borrador de corrección activo para este registro de horas. Revisa el registro actualizado y abre la corrección existente si tienes acceso.',
    'Já existe um rascunho de correção ativo para este registro de horas. Revise o registro atualizado e abra a correção existente se tiver acesso.',
  ],
  'problem.time.correctionRetryChanged': [
    'Este identificador de solicitud de corrección ya se usó con otros datos. Revisa la corrección guardada antes de volver a intentarlo.',
    'Este identificador de pedido de correção já foi usado com dados diferentes. Revise a correção salva antes de tentar novamente.',
  ],
  'problem.time.correctionValuesRetained': [
    'Datos que introdujiste antes de que cambiara el registro',
    'Dados que você inseriu antes de o registro mudar',
  ],
  'problem.time.correctionStateBlocked': [
    'Solo se pueden corregir horas aprobadas o devueltas por un revisor. Revisa el estado actual del registro.',
    'Só é possível corrigir horas aprovadas ou devolvidas por um revisor. Revise o estado atual do registro.',
  ],
  'problem.time.correctionFinanciallyFinalized': [
    'Este registro de horas está bloqueado por la facturación u otro cierre financiero. Consulta a Finanzas para un ajuste auditado.',
    'Este registro de horas está bloqueado pelo faturamento ou outro fechamento financeiro. Entre em contato com o Financeiro para um ajuste auditado.',
  ],
  'problem.time.correctionSettledCompensation': [
    'Estas horas tienen una liquidación o un pago al trabajador. Consulta a Finanzas para un ajuste explícito antes de crear otra corrección.',
    'Estas horas têm uma liquidação ou um pagamento ao trabalhador. Entre em contato com o Financeiro para um ajuste explícito antes de criar outra correção.',
  ],
  'problem.time.correctionReturnedChanged': [
    'La corrección devuelta cambió antes de crear el nuevo borrador. Revisa la corrección actual antes de intentarlo de nuevo.',
    'A correção devolvida mudou antes da criação do novo rascunho. Revise a correção atual antes de tentar novamente.',
  ],
  'problem.time.correctionAccessRequired': [
    'Ya no puedes crear una corrección para este registro de horas con tu acceso actual. Consulta al responsable del proyecto para revisar el acceso.',
    'Você não pode mais criar uma correção para este registro de horas com seu acesso atual. Entre em contato com o responsável pelo projeto para revisar o acesso.',
  ],
  'problem.access.invitationNotOpen': [
    'Esta invitación ya se usó o se revocó. La lista se ha actualizado.',
    'Este convite já foi usado ou revogado. A lista foi atualizada.',
  ],
  'problem.time.correctionNoChanges': [
    'No ha cambiado nada: edita un campo (fecha, horas, categoría…) antes de guardar.',
    'Nada mudou: edite um campo (data, horas, categoria…) antes de salvar.',
  ],
  'problem.time.correctionReasonInvalid': [
    'El motivo es opcional. Puedes usar hasta 2000 caracteres.',
    'O motivo é opcional. Use até 2000 caracteres.',
  ],
  'problem.time.correctionRecordUnavailable': [
    'Este registro de horas ya no está disponible. Revisa el registro de horas actual antes de crear una corrección.',
    'Este registro de horas não está mais disponível. Revise os registros atuais antes de criar uma correção.',
  ],
  'problem.time.correctionDateAssignmentRequired': [
    'La asignación activa del trabajador no cubre la fecha de trabajo corregida. Revisa la fecha y pide al responsable del proyecto que revise la asignación antes de intentarlo de nuevo.',
    'A atribuição ativa do trabalhador não cobre a data de trabalho corrigida. Revise a data e peça ao responsável pelo projeto para revisar a atribuição antes de tentar novamente.',
  ],
  'problem.time.correctionAssignmentAccessChanged': [
    'Tu acceso al proyecto o a la fecha original de este registro de horas cambió. Pide al responsable del proyecto que revise tu asignación antes de crear una corrección.',
    'Seu acesso ao projeto ou à data original deste registro de horas mudou. Peça ao responsável pelo projeto para revisar sua atribuição antes de criar uma correção.',
  ],
  'problem.time.correctionCorrectedDateAccessRequired': [
    'Tu asignación de proyecto no cubre la fecha de trabajo corregida. Revisa la fecha o pide al responsable del proyecto que revise tu asignación.',
    'Sua atribuição ao projeto não cobre a data de trabalho corrigida. Revise a data ou peça ao responsável pelo projeto para revisar sua atribuição.',
  ],
  'problem.time.correctionDraftLocked': [
    'Este borrador de corrección vinculado no se puede editar aquí. Revisa su registro de corrección.',
    'Este rascunho de correção vinculado não pode ser editado aqui. Revise o registro de correção.',
  ],
  'problem.time.correctionWithdrawLinkedExpense': [
    'Este borrador de corrección está vinculado a un gasto guardado, por lo que no se puede retirar. Revisa ese gasto y solicita una corrección auditada si los registros deben cambiar.',
    'Este rascunho de correção está vinculado a uma despesa salva, por isso não pode ser retirado. Revise essa despesa e solicite uma correção auditada se os registros precisarem mudar.',
  ],
  'problem.time.correctionWithdrawLinkedReport': [
    'Este borrador de corrección está vinculado a un informe guardado, por lo que no se puede retirar. Revisa ese informe y solicita una corrección auditada si los registros deben cambiar.',
    'Este rascunho de correção está vinculado a um relatório salvo, por isso não pode ser retirado. Revise esse relatório e solicite uma correção auditada se os registros precisarem mudar.',
  ],
  'problem.time.correctionWithdrawHasDependencies': [
    'Este borrador de corrección está vinculado a otro registro guardado, por lo que no se puede retirar. Pide a un revisor autorizado que examine el vínculo y coordine una corrección auditada.',
    'Este rascunho de correção está vinculado a outro registro salvo, por isso não pode ser retirado. Peça a um revisor autorizado que examine o vínculo e coordene uma correção auditada.',
  ],
  'problem.time.correctionWithdrawChanged': [
    'Este borrador de corrección cambió o ya se retiró. Revisa el registro actual antes de intentarlo de nuevo.',
    'Este rascunho de correção mudou ou já foi retirado. Revise o registro atual antes de tentar novamente.',
  ],
  'problem.time.correctionWithdrawReviewed': [
    'Este registro está bloqueado. Revisa su estado y contacta con el administrador designado antes de cambiarlo.',
    'Este registro está bloqueado. Confira o status e entre em contato com o administrador designado antes de alterá-lo.',
  ],
  'problem.time.correctionWithdrawAccessRequired': [
    'Ya no puedes retirar este borrador de corrección con tu acceso actual. Contacta al propietario del proyecto para revisar el acceso.',
    'Você não pode mais retirar este rascunho de correção com seu acesso atual. Contate o proprietário do projeto para revisar o acesso.',
  ],
  'problem.time.correctionWithdrawCrewAccessRequired': [
    'Tu delegación del equipo ya no permite retirar este borrador de corrección. Contacta al propietario del proyecto para revisar el acceso.',
    'Sua delegação da equipe já não permite retirar este rascunho de correção. Contate o proprietário do projeto para revisar o acesso.',
  ],
  'problem.time.correctionWithdrawReasonInvalid': [
    'Explica por qué retiras este borrador con al menos tres caracteres.',
    'Explique por que está retirando este rascunho em pelo menos três caracteres.',
  ],
  'problem.time.correctionWithdrawRequestInvalid': [
    'A este formulario de retirada le falta una corrección o versión válida. Revisa el borrador actual antes de intentarlo de nuevo.',
    'Este formulário de retirada não contém uma correção ou versão válida. Revise o rascunho atual antes de tentar novamente.',
  ],
  'problem.time.correctionWithdrawSessionExpired': [
    'Tu sesión de propietario terminó. Vuelve a iniciar sesión y revisa el borrador de corrección antes de retirarlo.',
    'Sua sessão de proprietário terminou. Entre novamente e revise o rascunho de correção antes de retirá-lo.',
  ],
  'problem.time.correctionWithdrawReasonTooLong': [
    'Explica la retirada en no más de 2.000 caracteres.',
    'Explique a retirada em no máximo 2.000 caracteres.',
  ],
  'problem.time.correctionRequired': [
    'Las horas revisadas no se pueden eliminar. Abre el registro y solicita una corrección auditada.',
    'Horas revisadas não podem ser excluídas. Abra o registro e solicite uma correção auditada.',
  ],
  'problem.time.lockedOrInvoiced': [
    'Las horas bloqueadas o facturadas no se pueden anular. Consulta a Finanzas para un ajuste auditado.',
    'Horas bloqueadas ou faturadas não podem ser anuladas. Contate a equipe de Finanças para um ajuste auditado.',
  ],
  'problem.time.allocatedReceipt': [
    'Estas horas de equipo están vinculadas a un recibo repartido. Revisa el reparto y solicita una corrección documentada.',
    'Estas horas da equipe estão vinculadas a um recibo distribuído. Revise a distribuição e solicite uma correção documentada.',
  ],
  'problem.time.allocatedReceiptDateLocked': [
    'La fecha de trabajo no se puede cambiar mientras estas horas de equipo estén vinculadas a un recibo repartido. Revisa el reparto y solicita una corrección documentada.',
    'A data de trabalho não pode mudar enquanto estas horas da equipe estiverem vinculadas a um recibo distribuído. Revise a distribuição e solicite uma correção documentada.',
  ],
  'problem.time.deleteChanged': [
    'Este registro de horas cambió antes de eliminarlo. Revisa su estado actual.',
    'Este registro de horas mudou antes da exclusão. Revise o estado atual.',
  ],
  'problem.time.batchDuplicateDay': [
    'El lote contiene más de un registro para un día. Deja un registro por día y guarda de nuevo.',
    'O lote contém mais de um registro para um dia. Mantenha um registro por dia e salve novamente.',
  ],
  'problem.time.weekStartInvalid': [
    'Selecciona una semana que comience en lunes y revisa sus borradores antes de enviarla.',
    'Selecione uma semana que comece na segunda-feira e revise os rascunhos antes de enviar.',
  ],
  'problem.time.minutesInvalid': [
    'Introduce las horas reales entre 0 y 24.',
    'Informe as horas reais entre 0 e 24.',
  ],
  'problem.time.dailyLimit': [
    'Este trabajador ya tiene horas en el día seleccionado. El total no puede superar las 24 horas.',
    'Este trabalhador já tem horas no dia selecionado. O total não pode ultrapassar 24 horas.',
  ],
  'problem.time.intervalIncomplete': [
    'Indica tanto la hora de inicio como la de fin, o deja ambas vacías.',
    'Informe os horários de início e fim ou deixe ambos vazios.',
  ],
  'problem.time.intervalOrderInvalid': [
    'La hora de fin debe ser posterior a la de inicio en el mismo día.',
    'O horário de fim deve ser posterior ao de início no mesmo dia.',
  ],
  'problem.time.breakInvalid': [
    'Introduce una pausa válida dentro del turno.',
    'Informe um intervalo válido dentro do turno.',
  ],
  'problem.time.durationMismatch': [
    'Las horas registradas deben coincidir con el tiempo entre el inicio y el fin, descontando el descanso.',
    'As horas registradas devem corresponder ao tempo entre o início e o fim, descontando o intervalo.',
  ],
  'problem.time.correctionDurationInvalid': [
    'Indica entre 0 y 24 horas y, con hora de inicio y fin, una pausa más corta que el turno.',
    'Informe entre 0 e 24 horas e, com horário de início e término, um intervalo menor que o turno.',
  ],
  'problem.time.correctionNoChange': [
    'Cambia las horas, el horario o la nota antes de enviar la corrección.',
    'Altere as horas, os horários ou a observação antes de enviar a correção.',
  ],
  'problem.time.correctionExists': [
    'Ya existe una corrección para este registro. Ábrela desde el día para continuar.',
    'Já existe uma correção para este registro. Abra-a pelo dia para continuar.',
  ],
  'problem.time.correctionFieldInvalid': [
    'Este cambio no se puede hacer en un registro devuelto. Cambia solo las horas, el horario o la nota.',
    'Esta alteração não pode ser feita em um registro devolvido. Altere apenas as horas, os horários ou a observação.',
  ],
  'problem.expense.submissionChanged': [
    'Este borrador cambió desde que lo abriste. Revisa el gasto actualizado antes de enviarlo.',
    'Este rascunho mudou desde que você o abriu. Revise a despesa atualizada antes de enviá-la.',
  ],
  'problem.expense.submissionNotDraft': [
    'Este gasto ahora está {status}; solo se pueden enviar borradores. Revisa el registro actualizado.',
    'Esta despesa agora está {status}; somente rascunhos podem ser enviados. Revise o registro atualizado.',
  ],
  'problem.expense.submissionReceiptRequired': [
    'Este borrador requiere un recibo, pero no tiene ninguno. En Gastos, sustituye este borrador incompleto por uno con el recibo o pide ayuda a la persona responsable del proyecto.',
    'Este rascunho exige um recibo, mas não tem nenhum. Em Despesas, substitua este rascunho incompleto por outro com o recibo ou peça ajuda à pessoa responsável pelo projeto.',
  ],
  'problem.expense.submissionLocked': [
    'Este registro está bloqueado. Revisa su estado y contacta con el administrador designado antes de cambiarlo.',
    'Este registro está bloqueado. Confira o status e entre em contato com o administrador designado antes de alterá-lo.',
  ],
  'problem.expenseDetail.correctionFieldsInvalid': [
    'Revisa los campos de la corrección y el motivo antes de crear un borrador.',
    'Revise os campos da correção e o motivo antes de criar um rascunho.',
  ],
  'problem.expenseDetail.correctionBlocked': [
    'Este gasto cambió o ya no admite un borrador corregido. Revisa su estado actual antes de intentarlo de nuevo.',
    'Esta despesa mudou ou não permite mais um rascunho corrigido. Revise o estado atual antes de tentar novamente.',
  ],
  'problem.expenseDetail.correctionAccessRequired': [
    'No puedes crear este borrador de corrección. Consulta al responsable del proyecto para revisar el acceso.',
    'Você não pode criar este rascunho de correção. Contate o responsável pelo projeto para revisar o acesso.',
  ],
  'problem.expenseDetail.withdrawReasonInvalid': [
    'Escribe al menos tres caracteres para explicar por qué retiras este borrador.',
    'Informe pelo menos três caracteres explicando por que está retirando este rascunho.',
  ],
  'problem.expenseDetail.withdrawFieldsInvalid': [
    'Revisa los datos del borrador de corrección antes de retirarlo.',
    'Revise os detalhes do rascunho de correção antes de retirá-lo.',
  ],
  'problem.expenseDetail.withdrawBlocked': [
    'Este borrador de corrección cambió o ya no se puede retirar. Revisa su estado actual.',
    'Este rascunho de correção mudou ou não pode mais ser retirado. Revise o estado atual.',
  ],
  'problem.expenseDetail.withdrawAccessRequired': [
    'No puedes retirar este borrador de corrección. Consulta al responsable del proyecto para revisar el acceso.',
    'Você não pode retirar este rascunho de correção. Contate o responsável pelo projeto para revisar o acesso.',
  ],
  'problem.expenseDetail.submitFieldsInvalid': [
    'Revisa este gasto antes de enviarlo.',
    'Revise esta despesa antes de enviá-la.',
  ],
  'problem.expenseDetail.retainedReason': ['Motivo introducido', 'Motivo informado'],
  'problem.expenseDetail.correctionReasonInvalid': [
    'El motivo es opcional. Puedes usar hasta 2000 caracteres.',
    'O motivo é opcional. Use até 2000 caracteres.',
  ],
  'problem.expenseDetail.correctionAlreadyExists': [
    'Ya existe un borrador corregido para este gasto. Revisa la corrección existente.',
    'Já existe um rascunho corrigido para esta despesa. Revise a correção existente.',
  ],
  'problem.expenseDetail.correctionStateBlocked': [
    'Solo un gasto aprobado o devuelto por el revisor puede generar un borrador corregido. Revisa su estado actual.',
    'Somente uma despesa aprovada ou devolvida pelo revisor pode gerar um rascunho corrigido. Revise o estado atual.',
  ],
  'problem.expenseDetail.correctionFinanciallyFinalized': [
    'Este gasto tiene la facturación finalizada u otro bloqueo financiero. Consulta a Finanzas para un ajuste auditado.',
    'Esta despesa tem faturamento finalizado ou outro bloqueio financeiro. Contate a equipe de Finanças para um ajuste auditado.',
  ],
  'problem.expenseDetail.correctionReimbursed': [
    'Este gasto ya se reembolsó. Consulta a Finanzas para un ajuste auditado.',
    'Esta despesa já foi reembolsada. Contate a equipe de Finanças para um ajuste auditado.',
  ],
  'problem.expenseDetail.correctionRetryChanged': [
    'Este identificador de solicitud de corrección ya se usó con otros datos. Revisa la corrección guardada antes de reintentar.',
    'Este identificador de solicitação de correção já foi usado com outros dados. Revise a correção salva antes de tentar novamente.',
  ],
  'problem.expenseDetail.correctionNoChanges': [
    'Cambia al menos un campo operativo del gasto antes de crear un borrador corregido.',
    'Altere pelo menos um campo operacional da despesa antes de criar um rascunho corrigido.',
  ],
  'problem.expenseDetail.withdrawReviewed': [
    'Este registro está bloqueado. Revisa su estado y contacta con el administrador designado antes de cambiarlo.',
    'Este registro está bloqueado. Confira o status e entre em contato com o administrador designado antes de alterá-lo.',
  ],
  'problem.expenseDetail.correctionRecordUnavailable': [
    'El gasto ya no está disponible. Revisa la lista de gastos.',
    'A despesa não está mais disponível. Revise a lista de despesas.',
  ],
  'problem.expenseDetail.correctionExpenseCategoryInvalid': [
    'Elige una categoría de gasto válida.',
    'Escolha uma categoria de despesa válida.',
  ],
  'problem.expenseDetail.correctionExpenseDescriptionInvalid': [
    'Escribe una descripción del gasto de al menos tres caracteres.',
    'Informe uma descrição da despesa com pelo menos três caracteres.',
  ],
  'problem.expenseDetail.correctionOccurrenceTimeInvalid': [
    'Indica una hora válida para el gasto.',
    'Informe um horário válido para a despesa.',
  ],
  'problem.remedy.reviewExpense': ['Revisar gasto actual', 'Revisar despesa atual'],
  'problem.remedy.reviewExpenseFields': [
    'Revisar campos de la corrección',
    'Revisar campos da correção',
  ],
  'problem.remedy.reviewExpenses': ['Revisar lista de gastos', 'Revisar lista de despesas'],
  'problem.remedy.reattachSignedPdf': [
    'Selecciona de nuevo el PDF firmado antes de enviarlo.',
    'Selecione novamente o PDF assinado antes de enviar.',
  ],
  'problem.remedy.waitForScan': [
    'Comprueba la conformidad después de que termine el análisis de seguridad.',
    'Verifique a aprovação após a conclusão da verificação de segurança.',
  ],
  'problem.period.permissionRequired': [
    'Tu rol o acceso al proyecto no permite esta acción. Pide al responsable del proyecto que revise tu acceso.',
    'Sua função ou acesso ao projeto não permite esta ação. Peça ao responsável pelo projeto que revise seu acesso.',
  ],
  'problem.period.signInRequired': [
    'Tu sesión terminó. Inicia sesión de nuevo y revisa el informe antes de enviar otra acción.',
    'Sua sessão terminou. Entre novamente e revise o relatório antes de enviar outra ação.',
  ],
  'problem.period.notFound': [
    'Este informe del período ya no está disponible. Revisa la lista de informes.',
    'Este relatório do período não está mais disponível. Revise a lista de relatórios.',
  ],
  'problem.period.responsibleUnavailable': [
    'La persona responsable ya no está activa o asignada al proyecto. Revisa el informe actual antes de registrar el seguimiento.',
    'A pessoa responsável não está mais ativa ou atribuída ao projeto. Revise o relatório atual antes de registrar o acompanhamento.',
  ],
  'problem.period.followupFieldsInvalid': [
    'Revisa la fecha y los datos obligatorios del seguimiento antes de guardar.',
    'Revise a data e os detalhes obrigatórios do acompanhamento antes de salvar.',
  ],
  'problem.period.followupConformityActive': [
    'Hay una conformidad verificada del cliente. Una persona autorizada de Finanzas debe revisarla e invalidarla expresamente antes de registrar una devolución o disputa.',
    'Há uma aprovação verificada do cliente. Uma pessoa autorizada de Finanças deve revisá-la e invalidá-la expressamente antes de registrar uma devolução ou contestação.',
  ],
  'problem.period.followupRetryKeyUsed': [
    'Otro seguimiento ya usó este identificador de solicitud. Revisa el historial reciente antes de registrar un nuevo evento.',
    'Outro acompanhamento já usou este identificador de solicitação. Revise o histórico recente antes de registrar um novo evento.',
  ],
  'problem.period.followupHistoryChanged': [
    'El historial de seguimiento cambió mientras este formulario estaba abierto. Revisa el evento reciente antes de registrar otro.',
    'O histórico de acompanhamento mudou enquanto este formulário estava aberto. Revise o evento recente antes de registrar outro.',
  ],
  'problem.period.followupPdfNotReady': [
    'Se necesita un PDF del cliente listo antes de registrar el envío o el seguimiento de la firma.',
    'É necessário um PDF do cliente pronto antes de registrar o envio ou o acompanhamento da assinatura.',
  ],
  'problem.period.followupSnapshotChanged': [
    'La versión del informe para el cliente cambió mientras este formulario estaba abierto. Revisa el informe actualizado antes de registrar el seguimiento.',
    'A versão do relatório para o cliente mudou enquanto este formulário estava aberto. Revise o relatório atualizado antes de registrar o acompanhamento.',
  ],
  'problem.period.approvalChanged': [
    'La versión o el estado de aprobación del informe cambió. Revisa el informe actual antes de aprobarlo.',
    'A versão ou o estado de aprovação do relatório mudou. Revise o relatório atual antes de aprová-lo.',
  ],
  'problem.period.signoffAlreadyInvalidated': [
    'Esta conformidad del cliente ya fue invalidada. Revisa su estado actual.',
    'Esta aprovação do cliente já foi invalidada. Revise o estado atual.',
  ],
  'problem.period.signoffAlreadyExists': [
    'Ya existe una conformidad del cliente o un archivo de evidencia para esta versión. Revisa su estado actual.',
    'Já existe uma aprovação do cliente ou um arquivo de evidência para esta versão. Revise o estado atual.',
  ],
  'problem.period.signoffReportNotReady': [
    'El informe actual para el cliente o su PDF no está listo para la conformidad. Revisa el informe antes de subirlo de nuevo.',
    'O relatório atual para o cliente ou seu PDF não está pronto para aprovação. Revise o relatório antes de enviar novamente.',
  ],
  'problem.period.signoffEvidenceUnavailable': [
    'No se pudo verificar el PDF firmado para esta versión. Revisa el informe y adjunta una copia firmada completa.',
    'Não foi possível verificar o PDF assinado para esta versão. Revise o relatório e anexe uma cópia assinada completa.',
  ],
  'problem.period.signoffReportChanged': [
    'El informe o la conformidad del cliente cambió mientras este formulario estaba abierto. Revisa su estado actual antes de reintentar.',
    'O relatório ou a aprovação do cliente mudou enquanto este formulário estava aberto. Revise o estado atual antes de tentar novamente.',
  ],
  'problem.period.refreshNotReady': [
    'Este período no tiene un informe listo para recalcular, o las fechas no son válidas. Revisa el período y los registros fuente aprobados.',
    'Este período não tem um relatório pronto para recalcular, ou as datas são inválidas. Revise o período e os registros de origem aprovados.',
  ],
  'problem.period.refreshNoReports': [
    'No hay ningún informe de período disponible para estas fechas. Revisa los registros fuente aprobados y la lista de informes antes de recalcular.',
    'Não há relatório do período disponível para essas datas. Revise os registros de origem aprovados e a lista de relatórios antes de recalcular.',
  ],
  'problem.period.refreshProjectMissing': [
    'El proyecto de este informe de período ya no está disponible. Revisa la lista actual de informes.',
    'O projeto deste relatório do período não está mais disponível. Revise a lista atual de relatórios.',
  ],
  'problem.period.refreshTechnicalModeChanged': [
    'Estas selecciones técnicas requieren el modo Informes técnicos seleccionados. Revisa la configuración actualizada antes de recalcular.',
    'Essas seleções técnicas exigem o modo Relatórios técnicos selecionados. Revise a configuração atualizada antes de recalcular.',
  ],
  'problem.period.refreshTechnicalOutsidePeriod': [
    'Un informe técnico seleccionado ya no pertenece a este proyecto o período. Revisa el informe y las selecciones actuales antes de recalcular.',
    'Um relatório técnico selecionado não pertence mais a este projeto ou período. Revise o relatório e as seleções atuais antes de recalcular.',
  ],
  'problem.period.refreshTechnicalNotApproved': [
    'Un informe técnico seleccionado ya no está aprobado ni bloqueado. Revisa su estado actual antes de recalcular.',
    'Um relatório técnico selecionado não está mais aprovado nem bloqueado. Revise seu estado atual antes de recalcular.',
  ],
  'problem.period.fieldsInvalid': [
    'Revisa los datos del informe antes de continuar.',
    'Revise os detalhes do relatório antes de continuar.',
  ],
  'problem.period.approvalBindingInvalid': [
    'La versión del informe de este formulario no es válida. Revisa el informe actual antes de aprobarlo.',
    'A versão do relatório neste formulário é inválida. Revise o relatório atual antes de aprová-lo.',
  ],
  'problem.period.signoffFieldsInvalid': [
    'Revisa la firma, la fecha y el motivo del archivo. Vuelve a adjuntar el PDF firmado si lo habías seleccionado.',
    'Revise o signatário, a data e o motivo do anexo. Anexe novamente o PDF assinado se ele foi selecionado.',
  ],
  'problem.period.signoffPdfRequired': [
    'Selecciona una copia PDF firmada de hasta 20 MB y vuelve a enviarla.',
    'Selecione uma cópia PDF assinada de até 20 MB e envie novamente.',
  ],
  'problem.period.signoffPdfIncomplete': [
    'El archivo seleccionado no es un PDF completo. Selecciona una copia firmada completa y vuelve a enviarla.',
    'O arquivo selecionado não é um PDF completo. Selecione uma cópia assinada completa e envie novamente.',
  ],
  'problem.period.signoffScanPending': [
    'El PDF firmado espera el análisis de seguridad. Comprueba el estado y reintenta cuando termine; no vuelvas a subir el archivo.',
    'O PDF assinado aguarda a verificação de segurança. Verifique o estado e tente novamente após a conclusão; não envie o arquivo outra vez.',
  ],
  'problem.period.signoffDuplicateContent': [
    'Este PDF firmado ya se subió, por lo que no se aceptó esta carga. Revisa la conformidad actual y elige otra copia firmada si aún se necesita evidencia.',
    'Este PDF assinado já foi enviado, por isso este envio não foi aceito. Revise a aprovação atual e escolha outra cópia assinada se ainda for necessária uma evidência.',
  ],
  'problem.period.signoffRetryUnavailable': [
    'El PDF firmado guardado no se puede usar para esta versión del informe. Revisa el informe actual y selecciona una copia firmada si aún se necesita conformidad.',
    'O PDF assinado salvo não pode ser usado nesta versão do relatório. Revise o relatório atual e selecione uma cópia assinada se a aprovação ainda for necessária.',
  ],
  'problem.period.invalidationReasonRequired': [
    'Revisa la conformidad seleccionada. El motivo es opcional. Puedes usar hasta 2000 caracteres.',
    'Confira a aprovação selecionada. O motivo é opcional. Use até 2000 caracteres.',
  ],
  'problem.period.refreshFieldsInvalid': [
    'Revisa el proyecto, las fechas del período y el idioma antes de recalcular.',
    'Revise o projeto, as datas do período e o idioma antes de recalcular.',
  ],
  'problem.period.refreshChanged': [
    'El informe o sus registros fuente cambiaron durante el recálculo. Revisa el período actual antes de reintentar.',
    'O relatório ou seus registros de origem mudaram durante o recálculo. Revise o período atual antes de tentar novamente.',
  ],
  'problem.period.changed': [
    'Este informe cambió mientras el formulario estaba abierto. Revisa su estado actual antes de continuar.',
    'Este relatório mudou enquanto o formulário estava aberto. Revise o estado atual antes de continuar.',
  ],
  'problem.planning.accessRequired': [
    'Tu rol o acceso al proyecto no permite este cambio de planificación. Consulta al responsable del proyecto.',
    'Sua função ou acesso ao projeto não permite esta mudança no planejamento. Contate o responsável pelo projeto.',
  ],
  'problem.planning.managerAssignmentExpired': [
    'Tu asignación al proyecto ya no está vigente. Pide al responsable del proyecto que la revise antes de cambiar la planificación.',
    'Sua atribuição ao projeto não está mais vigente. Peça ao responsável pelo projeto que a revise antes de alterar o planejamento.',
  ],
  'problem.planning.projectNotFound': [
    'Este proyecto ya no está disponible. Revisa la lista de proyectos antes de planificar.',
    'Este projeto não está mais disponível. Revise a lista de projetos antes de planejar.',
  ],
  'problem.workforce.sessionEnded': [
    'Tu sesión terminó. Inicia sesión de nuevo antes de guardar.',
    'Sua sessão terminou. Entre novamente antes de salvar.',
  ],
  'problem.workforce.accountInactive': [
    'Tu cuenta ya no está activa. Consulta a un propietario para revisar el acceso.',
    'Sua conta não está mais ativa. Contate um proprietário para revisar o acesso.',
  ],
  'problem.workforce.readOnly': [
    'Tu rol de solo lectura no puede guardar cambios de personal. Consulta a un propietario si necesitas revisar el acceso.',
    'Sua função somente leitura não pode salvar alterações da equipe. Contate um proprietário se precisar revisar o acesso.',
  ],
  'problem.workforce.skillNameRequired': [
    'Escribe un nombre para esta habilidad antes de guardar.',
    'Informe um nome para esta habilidade antes de salvar.',
  ],
  'problem.workforce.skillCodeExists': [
    'Este código de habilidad ya está en uso. Revisa la lista o introduce otro código.',
    'Este código de habilidade já está em uso. Revise a lista ou informe outro código.',
  ],
  'problem.workforce.skillNotFound': [
    'Esta habilidad ya no está disponible. Revisa la lista actual de habilidades.',
    'Esta habilidade não está mais disponível. Revise a lista atual de habilidades.',
  ],
  'problem.workforce.workerUnavailable': [
    'La persona seleccionada ya no está activa. Revisa su estado antes de guardar.',
    'A pessoa selecionada não está mais ativa. Revise o estado antes de salvar.',
  ],
  'problem.workforce.skillAdminRequired': [
    'Tu rol no puede gestionar el catálogo de habilidades. Consulta a un propietario para revisar el acceso.',
    'Sua função não pode gerenciar o catálogo de habilidades. Contate um proprietário para revisar o acesso.',
  ],
  'problem.workforce.skillOwnershipRequired': [
    'Solo puedes cambiar tus propias habilidades. Revisa tu perfil o consulta al responsable del proyecto.',
    'Você só pode alterar suas próprias habilidades. Revise seu perfil ou contate o responsável pelo projeto.',
  ],
  'problem.workforce.skillScopeChanged': [
    'Esta persona ya no pertenece a un proyecto que puedes gestionar. Pide al responsable del proyecto que revise las asignaciones.',
    'Esta pessoa não pertence mais a um projeto que você pode gerenciar. Peça ao responsável pelo projeto que revise as atribuições.',
  ],
  'problem.workforce.availabilityOwnershipRequired': [
    'Este intervalo de disponibilidad no pertenece a la persona seleccionada o no puedes editarlo. Revisa el intervalo actual.',
    'Esta janela de disponibilidade não pertence à pessoa selecionada ou você não pode editá-la. Revise a janela atual.',
  ],
  'problem.workforce.availabilityScopeChanged': [
    'Esta persona ya no pertenece a un proyecto que puedes gestionar. Pide al responsable del proyecto que revise las asignaciones.',
    'Esta pessoa não pertence mais a um projeto que você pode gerenciar. Peça ao responsável pelo projeto que revise as atribuições.',
  ],
  'problem.workforce.availabilityChanged': [
    'Este intervalo de disponibilidad cambió mientras el formulario estaba abierto. Revisa el intervalo actualizado antes de guardar.',
    'Esta janela de disponibilidade mudou enquanto o formulário estava aberto. Revise a janela atualizada antes de salvar.',
  ],
  'problem.workforce.availabilityBindingInvalid': [
    'La versión del registro de disponibilidad está incompleta. Revisa el intervalo actual antes de guardar.',
    'A versão do registro de disponibilidade está incompleta. Revise a janela atual antes de salvar.',
  ],
  'problem.workforce.availabilityDatesInvalid': [
    'Introduce fechas válidas de inicio y fin para este intervalo de disponibilidad.',
    'Informe datas válidas de início e fim para esta janela de disponibilidade.',
  ],
  'problem.workforce.availabilityWindowInvalid': [
    'El fin de la disponibilidad debe ser posterior al inicio. Revisa ambas fechas.',
    'O fim da disponibilidade deve ser posterior ao início. Revise ambas as datas.',
  ],
  'problem.expenseDetail.retainedValuesTitle': [
    'Valores que introdujiste',
    'Valores que você informou',
  ],
  'problem.expenseDetail.retainedValuesHelp': [
    'El gasto cambió mientras trabajabas. Copia estos valores antes de revisar el registro actual.',
    'A despesa mudou enquanto você trabalhava. Copie estes valores antes de revisar o registro atual.',
  ],
  'problem.expense.notEditableDraft': [
    'Solo se puede editar un borrador de gasto desbloqueado. Revisa el registro o solicita una corrección.',
    'Só é possível editar um rascunho de despesa desbloqueado. Revise o registro ou solicite uma correção.',
  ],
  'problem.expense.draftChanged': [
    'Este gasto cambió mientras lo editabas. Revisa el registro actual antes de guardar.',
    'Esta despesa mudou durante a edição. Revise o registro atual antes de salvar.',
  ],
  'problem.expense.receiptRequired': [
    'Adjunta un recibo confirmado antes de guardar este gasto.',
    'Anexe um recibo confirmado antes de salvar esta despesa.',
  ],
  'problem.expense.receiptProjectAccessRevoked': [
    'Tu acceso al proyecto cambió mientras se cargaba el recibo. No se guardó ningún gasto. Consulta al propietario del proyecto para revisar el acceso y vuelve a adjuntar el recibo.',
    'Seu acesso ao projeto mudou durante o envio do recibo. Nenhuma despesa foi salva. Contate o proprietário do projeto para revisar o acesso e anexe o recibo novamente.',
  ],
  'problem.expense.accountInactive': [
    'Tu cuenta ya no está activa. Consulta a un propietario para revisar el acceso antes de guardar el gasto. Vuelve a adjuntar cualquier recibo cuando se restablezca el acceso.',
    'Sua conta não está mais ativa. Contate um proprietário para revisar o acesso antes de salvar a despesa. Anexe novamente qualquer recibo após a restauração do acesso.',
  ],
  'problem.expense.sessionEnded': [
    'Tu sesión terminó. Inicia sesión de nuevo, comprueba si se guardó el gasto y vuelve a adjuntar cualquier recibo antes de intentarlo otra vez.',
    'Sua sessão terminou. Entre novamente, verifique se a despesa foi salva e anexe qualquer recibo novamente antes de tentar outra vez.',
  ],
  'problem.expense.readOnlyRole': [
    'Tu rol de solo lectura no permite cambiar gastos. Consulta a un propietario para revisar el acceso.',
    'Sua função de somente leitura não permite alterar despesas. Contate um proprietário para revisar o acesso.',
  ],
  'problem.expense.receiptAlreadyClaimed': [
    'Este recibo ya se usó en un gasto del proyecto. Revisa la solicitud existente antes de enviar otra.',
    'Este recibo já foi usado em uma despesa do projeto. Revise a solicitação existente antes de enviar outra.',
  ],
  'problem.expense.retryChanged': [
    'Este identificador de solicitud ya se usó con otros datos del gasto. Revisa el gasto guardado antes de intentarlo de nuevo.',
    'Este identificador de solicitação já foi usado com outros dados da despesa. Revise a despesa salva antes de tentar novamente.',
  ],
  'problem.expense.assignmentRequired': [
    'Una asignación activa al proyecto debe cubrir la fecha del gasto. Consulta al propietario del proyecto para revisar el acceso.',
    'Uma atribuição ativa ao projeto deve cobrir a data da despesa. Contate o proprietário do projeto para revisar o acesso.',
  ],
  'problem.expense.timeLinkInvalid': [
    'El registro de horas vinculado debe estar activo y coincidir con este trabajador, proyecto y fecha. Revisa el registro de horas.',
    'O registro de horas vinculado deve estar ativo e corresponder a este trabalhador, projeto e data. Revise o registro de horas.',
  ],
  'problem.expense.amountInvalid': [
    'Introduce un importe de gasto mayor que cero.',
    'Informe um valor de despesa maior que zero.',
  ],
  'problem.expense.receiptProjectMismatch': [
    'Este recibo no pertenece al proyecto seleccionado. Elige un recibo de este proyecto.',
    'Este recibo não pertence ao projeto selecionado. Escolha um recibo deste projeto.',
  ],
  'problem.expense.correctionDraftLocked': [
    'Este borrador de corrección vinculado no se puede editar aquí. Revisa su registro de corrección.',
    'Este rascunho de correção vinculado não pode ser editado aqui. Revise o registro de correção.',
  ],
  'problem.expense.allocatedReceiptLocked': [
    'Este recibo está repartido entre turnos del equipo. Revisa el reparto y crea una corrección documentada.',
    'Este recibo está distribuído entre turnos da equipe. Revise a distribuição e crie uma correção documentada.',
  ],
  'problem.expense.receiptNotAvailable': [
    'El recibo seleccionado no está disponible o no se ha validado para tu cuenta. Adjunta un recibo válido.',
    'O recibo selecionado está indisponível ou não foi confirmado para sua conta. Anexe um recibo válido.',
  ],
  'problem.expense.receiptAlreadyRegistered': [
    'Este recibo ya está adjunto a otro registro. Revisa la solicitud existente antes de enviar otra.',
    'Este recibo já está anexado a outro registro. Revise a solicitação existente antes de enviar outra.',
  ],
  'problem.expense.deleteDraftOnly': [
    'Solo se puede eliminar un borrador de gasto que nunca se haya enviado. Revisa el registro o solicita una corrección.',
    'Só é possível excluir um rascunho de despesa que nunca foi enviado. Revise o registro ou solicite uma correção.',
  ],
  'problem.expense.crewWithdrawalInvalid': [
    'Revisa la versión actual del borrador. El motivo es opcional. Puedes usar hasta 2000 caracteres.',
    'Confira a versão atual do rascunho. O motivo é opcional. Use até 2000 caracteres.',
  ],
  'problem.expense.crewWithdrawalAccess': [
    'No puedes retirar este gasto de cuadrilla con tu acceso actual. Contacta con el propietario del proyecto.',
    'Você não pode retirar esta despesa da equipe com seu acesso atual. Contate o responsável pelo projeto.',
  ],
  'problem.expense.crewWithdrawalChanged': [
    'Este gasto de cuadrilla cambió o tiene historial de revisión, reparto o finanzas. Revisa el registro actual antes de retirarlo.',
    'Esta despesa da equipe mudou ou possui histórico de revisão, alocação ou financeiro. Revise o registro atual antes de retirá-la.',
  ],
  'problem.expense.crewRequestWithdrawn': [
    'Esta solicitud de gasto de cuadrilla fue retirada. Crea un gasto nuevo en lugar de reintentarla.',
    'Esta solicitação de despesa da equipe foi retirada. Crie uma nova despesa em vez de tentar novamente.',
  ],
  'problem.expense.crewDeleteRequiresWithdrawal': [
    'Este gasto de cuadrilla tiene un historial de auditoría. Indica un motivo y retira el borrador en lugar de eliminarlo.',
    'Esta despesa da equipe tem um histórico de auditoria. Informe um motivo e retire o rascunho em vez de excluí-lo.',
  ],
  'problem.expense.possibleCrewDuplicate': [
    'Ya existe un posible gasto duplicado para este trabajador, proyecto y fecha. Revísalo antes de guardar otro.',
    'Uma possível despesa duplicada já está salva para este trabalhador, projeto e data. Revise-a antes de salvar outra.',
  ],
  'problem.expense.billedOrLocked': [
    'Los gastos facturados o bloqueados no se pueden eliminar. Consulta a Finanzas para un ajuste auditado.',
    'Despesas faturadas ou bloqueadas não podem ser excluídas. Contate a equipe de Finanças para um ajuste auditado.',
  ],
  'problem.expense.deleteChanged': [
    'Este gasto cambió antes de eliminarlo. Revisa su estado actual.',
    'Esta despesa mudou antes da exclusão. Revise o estado atual.',
  ],
  'problem.milestone.changed': [
    'Este hito cambió o se eliminó. Revisa el hito actual antes de enviarlo.',
    'Este marco mudou ou foi removido. Revise o marco atual antes de enviá-lo.',
  ],
  'problem.milestone.notSubmittable': [
    'Solo se puede enviar un hito en borrador o rechazado. Revisa su estado actual.',
    'Somente um marco em rascunho ou rejeitado pode ser enviado. Revise o estado atual.',
  ],
  'problem.milestone.invalid': [
    'La referencia de este hito no es válida. Revisa el hito actual.',
    'A referência deste marco é inválida. Revise o marco atual.',
  ],
  'problem.milestone.notFound': [
    'Este hito ya no está disponible en este proyecto. Revisa la lista de hitos.',
    'Este marco não está mais disponível neste projeto. Revise a lista de marcos.',
  ],
  'problem.milestone.roleRequired': [
    'No puedes enviar este hito. Consulta al propietario del proyecto o a un gerente autorizado.',
    'Você não pode enviar este marco. Contate o proprietário do projeto ou um gerente autorizado.',
  ],
  'problem.projectDetail.personTermsChanged': [
    'Las condiciones comerciales de esta persona cambiaron mientras las editabas. Revisa las condiciones actuales antes de guardar.',
    'As condições comerciais desta pessoa mudaram durante a edição. Revise as condições atuais antes de salvar.',
  ],
  'problem.projectDetail.personTermsOutsideAssignment': [
    'La fecha de vigencia debe estar dentro de una asignación activa al proyecto. Revisa las fechas de la asignación.',
    'A data de vigência deve estar dentro de uma atribuição ativa ao projeto. Revise as datas da atribuição.',
  ],
  'problem.projectDetail.personTermsHistoryLocked': [
    'Una factura o liquidación final del trabajador se solapa con estas condiciones. Elige una fecha de vigencia posterior; el pago al trabajador y la facturación al cliente siguen separados.',
    'Uma fatura ou acerto final do trabalhador se sobrepõe a estas condições. Escolha uma data de vigência posterior; o pagamento ao trabalhador e o faturamento ao cliente permanecem separados.',
  ],
  'problem.projectDetail.personTermsAssignmentReview': [
    'Esta asignación necesita revisión antes de cambiar sus condiciones comerciales.',
    'Esta atribuição precisa de revisão antes que suas condições comerciais possam mudar.',
  ],
  'problem.projectDetail.personTermsRateDateUsed': [
    'Una tarifa de asignación ya comienza en esta fecha. Elige una fecha de vigencia posterior.',
    'Uma tarifa de atribuição já começa nesta data. Escolha uma data de vigência posterior.',
  ],
  'problem.projectDetail.personTermsOverrideControls': [
    'Una excepción de asignación más específica rige para esta persona. Revisa esas condiciones antes de cambiar este formulario.',
    'Uma exceção de atribuição mais específica rege esta pessoa. Revise essas condições antes de alterar este formulário.',
  ],
  'problem.projectDetail.personTermsPolicyDateUsed': [
    'Una política de gastos ya comienza en esta fecha. Elige una fecha de vigencia posterior.',
    'Uma política de despesas já começa nesta data. Escolha uma data de vigência posterior.',
  ],
  'problem.projectDetail.peopleTermsCountInvalid': [
    'Selecciona entre una y cincuenta personas antes de guardar sus condiciones.',
    'Selecione entre uma e cinquenta pessoas antes de salvar as condições.',
  ],
  'problem.projectDetail.peopleTermsDuplicatePerson': [
    'Una persona aparece más de una vez. Mantén una sola entrada por persona.',
    'Uma pessoa aparece mais de uma vez. Mantenha apenas uma entrada por pessoa.',
  ],
  'problem.projectDetail.peopleTermsProjectMismatch': [
    'Todas las personas seleccionadas deben pertenecer a este proyecto. Revisa la selección.',
    'Todas as pessoas selecionadas devem pertencer a este projeto. Revise a seleção.',
  ],
  'problem.projectDetail.personPayPercentInvalid': [
    'La remuneración del trabajador no puede superar el 100 %. Corrige el porcentaje de pago al trabajador.',
    'A remuneração do trabalhador não pode exceder 100%. Corrija o percentual de pagamento ao trabalhador.',
  ],
  'problem.projectDetail.personMarkupInvalid': [
    'El recargo de gastos no puede superar el 100 %. Corrige el recargo de recuperación del cliente.',
    'O acréscimo de despesas não pode exceder 100%. Corrija o acréscimo de recuperação do cliente.',
  ],
  'problem.projectDetail.personWorkerReimbursementMismatch': [
    'Solo los gastos pagados por el trabajador pueden reembolsarse al trabajador. Cambia quién paga o el reembolso.',
    'Somente despesas pagas pelo trabalhador podem ser reembolsadas a ele. Altere o pagador ou o reembolso.',
  ],
  'problem.projectDetail.personClientRecoveryMismatch': [
    'Los gastos pagados por el cliente requieren recuperación directa del cliente. Cambia quién paga o la recuperación.',
    'Despesas pagas pelo cliente exigem recuperação direta do cliente. Altere o pagador ou a recuperação.',
  ],
  'problem.projectDetail.personMarkupRequired': [
    'Introduce un porcentaje positivo de recargo para recuperar el gasto del cliente.',
    'Informe um percentual positivo de acréscimo para a recuperação do cliente.',
  ],
  'problem.projectDetail.personMarkupNotApplicable': [
    'El recargo solo se aplica cuando la recuperación del cliente usa recargo.',
    'O acréscimo só se aplica quando a recuperação do cliente usa acréscimo.',
  ],
  'problem.projectDetail.personProjectMismatch': [
    'La persona seleccionada pertenece a otro proyecto. Revisa la asignación.',
    'A pessoa selecionada pertence a outro projeto. Revise a atribuição.',
  ],
  'problem.projectDetail.personTermsInvalid': [
    'Las condiciones comerciales de esta persona contienen campos no válidos. Corrige los campos señalados.',
    'As condições comerciais desta pessoa contêm campos inválidos. Corrija os campos destacados.',
  ],
  'problem.projectDetail.peopleTermsInvalid': [
    'Las condiciones de las personas seleccionadas no son válidas. Revisa los campos señalados.',
    'As condições das pessoas selecionadas são inválidas. Revise os campos destacados.',
  ],
  'problem.projectDetail.personTermsReferenceInvalid': [
    'La referencia de las condiciones comerciales de esta persona no es válida. Revisa la persona y la asignación antes de guardar.',
    'A referência das condições comerciais desta pessoa é inválida. Revise a pessoa e a atribuição antes de salvar.',
  ],
  'problem.projectDetail.personTermsDateInvalid': [
    'Introduce una fecha de vigencia válida para las condiciones de esta persona.',
    'Informe uma data de vigência válida para as condições desta pessoa.',
  ],
  'problem.projectDetail.personTermsRateInvalid': [
    'Introduce un importe no negativo con un máximo de dos decimales para la condición comercial señalada.',
    'Informe um valor não negativo com no máximo duas casas decimais para a condição comercial destacada.',
  ],
  'problem.remedy.reviewPersonTerms': [
    'Revisar condiciones de la persona',
    'Revisar condições da pessoa',
  ],
  'problem.projectDetail.billingReferenceInvalid': [
    'La referencia de configuración de facturación no es válida. Revisa la configuración actual antes de guardar.',
    'A referência da configuração de faturamento é inválida. Revise a configuração atual antes de salvar.',
  ],
  'problem.projectDetail.billingVersionInvalid': [
    'La versión de la configuración de facturación no es válida. Revisa la configuración actual antes de guardar.',
    'A versão da configuração de faturamento é inválida. Revise a configuração atual antes de salvar.',
  ],
  'problem.projectDetail.billingRulesRevisionInvalid': [
    'La revisión de las reglas de facturación no es válida. Revisa la configuración actual antes de guardar.',
    'A revisão das regras de faturamento é inválida. Revise a configuração atual antes de salvar.',
  ],
  'problem.projectDetail.billingModeInvalid': [
    'Elige una factura combinada o facturas separadas para mano de obra y gastos.',
    'Escolha uma fatura combinada ou faturas separadas para mão de obra e despesas.',
  ],
  'problem.projectDetail.billingEffectiveDateInvalid': [
    'Introduce una fecha de vigencia válida para la configuración de facturación.',
    'Informe uma data de vigência válida para a configuração de faturamento.',
  ],
  'problem.projectDetail.billingIssuerRequired': [
    'Selecciona un emisor de facturas activo antes de guardar la configuración de facturación.',
    'Selecione um emissor de faturas ativo antes de salvar a configuração de faturamento.',
  ],
  'problem.projectDetail.billingTaxSelectionInvalid': [
    'Elige un perfil fiscal válido para el emisor de facturas seleccionado.',
    'Escolha um perfil fiscal válido para o emissor de faturas selecionado.',
  ],
  'problem.projectDetail.billingCadenceInvalid': [
    'Elige una periodicidad de facturación admitida.',
    'Escolha uma periodicidade de faturamento compatível.',
  ],
  'problem.projectDetail.billingLaborAnchorRequired': [
    'Elige una fecha de referencia para la periodicidad de facturación de mano de obra.',
    'Escolha uma data de referência para a periodicidade de faturamento de mão de obra.',
  ],
  'problem.projectDetail.billingExpenseAnchorRequired': [
    'Elige una fecha de referencia para la periodicidad de facturación de gastos.',
    'Escolha uma data de referência para a periodicidade de faturamento de despesas.',
  ],
  'problem.projectDetail.billingLayoutInvalid': [
    'Elige un diseño de factura admitido.',
    'Escolha um formato de fatura compatível.',
  ],
  'problem.projectDetail.billingGroupingInvalid': [
    'Elige una agrupación de facturas admitida.',
    'Escolha um agrupamento de faturas compatível.',
  ],
  'problem.projectDetail.billingContactInvalid': [
    'Elige un contacto de facturación válido para este cliente.',
    'Escolha um contato de faturamento válido para este cliente.',
  ],
  'problem.projectDetail.billingRecipientInvalid': [
    'Introduce un correo electrónico válido para el destinatario de la factura.',
    'Informe um endereço de e-mail válido para o destinatário da fatura.',
  ],
  'problem.projectDetail.billingPaymentTermsInvalid': [
    'El plazo de pago debe estar entre 0 y 365 días.',
    'O prazo de pagamento deve ser de 0 a 365 dias.',
  ],
  'problem.projectDetail.billingTemplateNameInvalid': [
    'Usa entre 2 y 100 caracteres para el nombre de la plantilla de facturación.',
    'Use de 2 a 100 caracteres para o nome do modelo de faturamento.',
  ],
  'problem.projectDetail.billingSetupRequestReused': [
    'Esta solicitud de configuración de facturación ya se usó con ajustes distintos. Revisa la configuración guardada antes de volver a enviarla.',
    'Esta solicitação de configuração de faturamento já foi usada com ajustes diferentes. Revise a configuração salva antes de enviar novamente.',
  ],
  'problem.projectDetail.billingSetupChanged': [
    'La configuración de facturación cambió mientras la editabas. Revisa los ajustes actuales antes de guardar.',
    'A configuração de faturamento mudou durante a edição. Revise as configurações atuais antes de salvar.',
  ],
  'problem.projectDetail.billingRulesChanged': [
    'Las reglas de facturación del proyecto cambiaron mientras este formulario estaba abierto. Revísalas antes de guardar.',
    'As regras de faturamento do projeto mudaram enquanto este formulário estava aberto. Revise-as antes de salvar.',
  ],
  'problem.projectDetail.billingSetupBackdateBlocked': [
    'Los cambios en una configuración de facturación existente deben comenzar hoy o después. Elige una fecha de vigencia posterior.',
    'As alterações em uma configuração de faturamento existente devem começar hoje ou depois. Escolha uma data de vigência posterior.',
  ],
  'problem.projectDetail.billingSetupHistoryOverlap': [
    'Una factura o un período de facturación se solapa con esta configuración retroactiva. Elige una fecha de vigencia posterior.',
    'Uma fatura ou um período de faturamento se sobrepõe a esta configuração retroativa. Escolha uma data de vigência posterior.',
  ],
  'problem.projectDetail.billingTemplateUnavailable': [
    'La plantilla de facturación seleccionada no está disponible para esta moneda. Elige una plantilla vigente.',
    'O modelo de faturamento selecionado não está disponível para esta moeda. Escolha um modelo vigente.',
  ],
  'problem.projectDetail.billingContactMismatch': [
    'El contacto de facturación seleccionado no pertenece a este cliente. Elige uno de sus contactos.',
    'O contato de faturamento selecionado não pertence a este cliente. Escolha um dos contatos dele.',
  ],
  'problem.projectDetail.billingIssuerInvalid': [
    'El cliente y el emisor de facturas deben estar activos y usar la moneda del proyecto. Revisa el emisor antes de guardar.',
    'O cliente e o emissor de faturas devem estar ativos e usar a moeda do projeto. Revise o emissor antes de salvar.',
  ],
  'problem.projectDetail.billingTaxInvalid': [
    'Elige perfiles fiscales activos para el emisor de facturas y la moneda del proyecto.',
    'Escolha perfis fiscais ativos para o emissor de faturas e a moeda do projeto.',
  ],
  'problem.projectDetail.billingRulesOverlap': [
    'Las reglas de facturación se solapan. Finanzas debe revisarlas antes de guardar esta configuración.',
    'As regras de faturamento se sobrepõem. A equipe de Finanças deve revisá-las antes de salvar esta configuração.',
  ],
  'problem.projectDetail.billingRuleHistoryLocked': [
    'Esta regla de facturación tiene historial de facturas o períodos. Elige una fecha de vigencia posterior.',
    'Esta regra de faturamento tem histórico de faturas ou períodos. Escolha uma data de vigência posterior.',
  ],
  'problem.projectDetail.expenseRuleHistoryLocked': [
    'La regla de gastos ya tiene historial de facturación. Elige una fecha de vigencia posterior.',
    'A regra de despesas já tem histórico de faturamento. Escolha uma data de vigência posterior.',
  ],
  'problem.projectDetail.billingEffectiveDateOverlap': [
    'Una factura o un período de facturación existente se solapa con esta fecha de vigencia. Elige una fecha posterior.',
    'Uma fatura ou um período de faturamento existente se sobrepõe a esta data de vigência. Escolha uma data posterior.',
  ],
  'problem.projectDetail.billingSetupInvalid': [
    'La configuración de facturación contiene campos no válidos. Corrige los ajustes señalados.',
    'A configuração de faturamento contém campos inválidos. Corrija as configurações destacadas.',
  ],
  'problem.projectDetail.billingProjectMismatch': [
    'Esta configuración de facturación pertenece a otro proyecto. Revisa el proyecto seleccionado.',
    'Esta configuração de faturamento pertence a outro projeto. Revise o projeto selecionado.',
  ],
  'problem.projectDetail.invoicePeriodInvalid': [
    'Elige un flujo de facturación y un período válidos antes de crear un borrador.',
    'Escolha um fluxo de faturamento e um período válidos antes de criar um rascunho.',
  ],
  'problem.projectDetail.invoiceRuleUnavailable': [
    'El flujo de facturación seleccionado ya no está disponible en este proyecto. Revisa los flujos actuales.',
    'O fluxo de faturamento selecionado não está mais disponível neste projeto. Revise os fluxos atuais.',
  ],
  'problem.projectDetail.invoicePeriodReversed': [
    'El fin del período de facturación debe ser posterior al inicio. Corrige las fechas del período.',
    'O fim do período de faturamento deve ser posterior ao início. Corrija as datas do período.',
  ],
  'problem.projectDetail.invoiceDraftChanged': [
    'El borrador de factura cambió mientras se actualizaba. Revisa el borrador actual antes de intentarlo de nuevo.',
    'O rascunho da fatura mudou durante a atualização. Revise o rascunho atual antes de tentar novamente.',
  ],
  'problem.projectDetail.ownerRequired': [
    'Solo un propietario autorizado del proyecto puede modificar o eliminar este proyecto.',
    'Somente um proprietário autorizado do projeto pode alterar ou excluir este projeto.',
  ],
  'problem.projectDetail.readOnlyRole': [
    'Tu rol es de solo lectura. Consulta a un propietario si es necesario cambiar este proyecto.',
    'Sua função permite apenas leitura. Contate um proprietário se este projeto precisar de alterações.',
  ],
  'problem.projectDetail.roleChanged': [
    'Tu acceso cambió mientras este formulario estaba abierto. Vuelve a iniciar sesión antes de continuar.',
    'Seu acesso mudou enquanto este formulário estava aberto. Entre novamente antes de continuar.',
  ],
  'problem.projectDetail.notFound': [
    'Este proyecto ya no está disponible. Revisa la lista de proyectos.',
    'Este projeto não está mais disponível. Revise a lista de projetos.',
  ],
  'problem.projectDetail.statusProtected': [
    'Los cambios de estado del proyecto requieren los controles del ciclo de vida. Revisa el estado actual.',
    'As alterações de status do projeto exigem os controles do ciclo de vida. Revise o status atual.',
  ],
  'problem.projectDetail.closeDateProtected': [
    'La fecha de cierre se cambia mediante los controles del ciclo de vida del proyecto. Revisa el estado actual.',
    'A data de encerramento muda pelos controles do ciclo de vida do projeto. Revise o status atual.',
  ],
  'problem.projectDetail.commercialModelInvalid': [
    'Elige un modelo comercial válido para este proyecto.',
    'Escolha um modelo comercial válido para este projeto.',
  ],
  'problem.projectDetail.datesInvalid': [
    'La fecha de fin prevista debe ser posterior a la de inicio. Corrige las fechas del proyecto.',
    'A data de término planejada deve ser posterior à data de início. Corrija as datas do projeto.',
  ],
  'problem.projectDetail.clientUnavailable': [
    'El cliente del proyecto ya no está disponible. Revisa el proyecto antes de cambiar su configuración.',
    'O cliente do projeto não está mais disponível. Revise o projeto antes de alterar suas configurações.',
  ],
  'problem.projectDetail.costCenterInvalid': [
    'El código del centro de coste debe terminar en cifras para formar un número de proyecto. Corrige el código.',
    'O código do centro de custo deve terminar em dígitos para formar o número do projeto. Corrija o código.',
  ],
  'problem.projectDetail.numberLocked': [
    'Una factura ya usa este número de proyecto. Mantén el código actual del centro de coste o revisa el historial de facturación.',
    'Uma fatura já usa este número de projeto. Mantenha o código atual do centro de custo ou revise o histórico de faturamento.',
  ],
  'problem.projectDetail.costCenterDuplicate': [
    'Otro proyecto de este cliente usa ese código de centro de coste. Elige otro código.',
    'Outro projeto deste cliente usa esse código de centro de custo. Escolha outro código.',
  ],
  'problem.projectDetail.managerHistoryInvalid': [
    'Es necesario revisar el historial de asignaciones del gerente del proyecto antes de sustituirlo.',
    'O histórico de atribuições do gerente do projeto precisa de revisão antes da substituição.',
  ],
  'problem.projectDetail.managerChanged': [
    'La asignación del gerente del proyecto cambió. Revisa el proyecto actualizado antes de sustituirlo.',
    'A atribuição do gerente do projeto mudou. Revise o projeto atualizado antes de substituí-lo.',
  ],
  'problem.projectDetail.moneyTooLarge': [
    'Un importe es demasiado grande para guardarlo. Introduce un importe exacto menor.',
    'Um valor é grande demais para salvar. Informe um valor exato menor.',
  ],
  'problem.projectDetail.fieldInvalid': [
    'Falta un campo del proyecto o no es válido. Corrige el campo señalado antes de guardar.',
    'Um campo do projeto está ausente ou é inválido. Corrija o campo destacado antes de salvar.',
  ],
  'problem.projectDetail.versionInvalid': [
    'Falta la versión del proyecto o no es válida. Revisa el proyecto actual antes de guardar.',
    'A versão do projeto está ausente ou é inválida. Revise o projeto atual antes de salvar.',
  ],
  'problem.projectDetail.optionUnavailable': [
    'La opción seleccionada anteriormente ya no está disponible',
    'A opção selecionada anteriormente não está mais disponível',
  ],
  'problem.projectDetail.accountUnavailable': [
    'Tu cuenta ya no está activa. Consulta a un propietario antes de cambiar este proyecto.',
    'Sua conta não está mais ativa. Contate um proprietário antes de alterar este projeto.',
  ],
  'problem.projectDetail.sessionExpired': [
    'Tu sesión caducó. Vuelve a iniciar sesión antes de continuar.',
    'Sua sessão expirou. Entre novamente antes de continuar.',
  ],
  'problem.report.retainedValuesTitle': [
    'Los valores que introdujiste en el informe',
    'Os valores que você informou no relatório',
  ],
  'problem.report.retainedValuesHelp': [
    'El informe cambió mientras el formulario estaba abierto. Revisa el registro actual y copia el texto necesario en una corrección autorizada.',
    'O relatório mudou enquanto o formulário estava aberto. Revise o registro atual e copie o texto necessário para uma correção autorizada.',
  ],
  'problem.report.checked': ['Marcado', 'Marcado'],
  'problem.report.notChecked': ['Sin marcar', 'Não marcado'],
  'problem.report.draftChanged': [
    'Este informe cambió mientras lo editabas. Revisa la versión actual antes de guardar.',
    'Este relatório mudou durante a edição. Revise a versão atual antes de salvar.',
  ],
  'Problem, diagnosis, and change performed are required': [
    'Se requieren el problema, el diagnóstico y el cambio realizado',
    'Problema, diagnóstico e alteração realizada são obrigatórios',
  ],
  'Safety-related changes require validation detail': [
    'Los cambios relacionados con la seguridad requieren detalles de validación',
    'Alterações relacionadas à segurança exigem detalhes de validação',
  ],
  'Safety-related changes require rollback detail': [
    'Los cambios relacionados con la seguridad requieren detalles de reversión',
    'Alterações relacionadas à segurança exigem detalhes de reversão',
  ],
  'problem.report.routeMismatch': [
    'El enlace y el formulario ya no corresponden al mismo informe. Revisa el informe actual.',
    'O link e o formulário não correspondem mais ao mesmo relatório. Revise o relatório atual.',
  ],
  'problem.report.fieldsInvalid': [
    'Revisa los campos señalados del informe antes de guardar.',
    'Revise os campos destacados do relatório antes de salvar.',
  ],
  'problem.report.workerRequired': [
    'Selecciona un trabajador asignado a este proyecto en la fecha del informe.',
    'Selecione um colaborador atribuído a este projeto na data do relatório.',
  ],
  'problem.report.notFound': [
    'Este informe ya no está disponible. Revisa la lista de informes.',
    'Este relatório não está mais disponível. Revise a lista de relatórios.',
  ],
  'problem.report.editAccessRequired': [
    'No puedes editar este informe. Consulta al propietario del proyecto para revisar tu acceso.',
    'Você não pode editar este relatório. Contate o proprietário do projeto para revisar seu acesso.',
  ],
  'problem.report.signInRequired': [
    'Tu sesión terminó. Inicia sesión de nuevo antes de continuar con los informes.',
    'Sua sessão terminou. Entre novamente antes de continuar com os relatórios.',
  ],
  'problem.report.activeAccountRequired': [
    'Tu cuenta ya no está activa. Consulta a una persona propietaria para revisar el acceso antes de trabajar con informes.',
    'Sua conta não está mais ativa. Entre em contato com uma pessoa proprietária para revisar o acesso antes de trabalhar com relatórios.',
  ],
  'problem.report.dateProvenanceChanged': [
    'La fecha de este informe técnico tiene un origen diferente. Revisa el informe actual antes de guardar.',
    'A data deste relatório técnico tem uma origem diferente. Revise o relatório atual antes de salvar.',
  ],
  'problem.report.downtimeInvalid': [
    'El tiempo de parada debe estar entre 0 y 24 horas. Revisa las horas introducidas.',
    'O tempo de parada deve ser de 0 a 24 horas. Revise as horas informadas.',
  ],
  'problem.report.submissionChanged': [
    'Este informe cambió desde que lo abriste. Revisa la versión actualizada antes de enviarlo.',
    'Este relatório mudou desde que você o abriu. Revise a versão atualizada antes de enviá-lo.',
  ],
  'problem.report.submissionStateBlocked': [
    'Este informe ahora está {status}. Solo se pueden enviar informes en Borrador o Requiere cambios. Revisa el estado actual.',
    'Este relatório agora está {status}. Somente relatórios em Rascunho ou Precisa de ajustes podem ser enviados. Revise o estado atual.',
  ],
  'problem.report.correctionRequired': [
    'Los informes enviados o aprobados requieren un borrador de corrección auditado antes de editarlos.',
    'Relatórios enviados ou aprovados exigem um rascunho de correção auditado antes da edição.',
  ],
  'problem.report.finalized': [
    'Este informe forma parte de un informe finalizado. Revisa el registro actual y solicita una corrección con nueva versión.',
    'Este relatório faz parte de um relatório finalizado. Revise o registro atual e solicite uma correção com nova versão.',
  ],
  'problem.report.correctionDraftLocked': [
    'Este borrador de corrección vinculado no se puede editar aquí. Revisa su registro de corrección.',
    'Este rascunho de correção vinculado não pode ser editado aqui. Revise o registro de correção.',
  ],
  'problem.report.deleteDraftOnly': [
    'Solo se puede eliminar un borrador de informe que nunca se haya enviado. Revisa el informe o solicita una corrección.',
    'Só é possível excluir um rascunho de relatório que nunca foi enviado. Revise o relatório ou solicite uma correção.',
  ],
  'problem.report.reviewHistoryLocked': [
    'Este informe tiene historial de revisión y no se puede eliminar. Solicita una corrección auditada.',
    'Este relatório tem histórico de revisão e não pode ser excluído. Solicite uma correção auditada.',
  ],
  'problem.report.linkedTechnicalChanges': [
    'Este informe tiene cambios técnicos vinculados. Revísalos antes de eliminar el borrador.',
    'Este relatório tem alterações técnicas vinculadas. Revise-as antes de excluir o rascunho.',
  ],
  'problem.report.deleteChanged': [
    'Este registro cambió antes de eliminarlo. Revisa su estado actual.',
    'Este registro mudou antes da exclusão. Revise o estado atual.',
  ],
  'problem.report.reviewStateChanged': [
    'Este informe ya no está enviado para revisión. Abre la versión actual antes de tomar una decisión.',
    'Este relatório não está mais enviado para revisão. Abra a versão atual antes de decidir.',
  ],
  'problem.report.projectNotActive': [
    'El proyecto ya no está activo para enviar informes. Consulta al propietario del proyecto sobre su estado.',
    'O projeto não está mais ativo para enviar relatórios. Contate o proprietário do projeto para revisar o estado.',
  ],
  'problem.report.assignmentRequired': [
    'Una asignación vigente al proyecto debe cubrir la fecha del informe. Consulta al propietario del proyecto para revisar el acceso.',
    'Uma atribuição vigente ao projeto deve cobrir a data do relatório. Contate o proprietário do projeto para revisar o acesso.',
  ],
  'problem.report.safetyDetailsRequired': [
    'Los cambios relacionados con la seguridad requieren detalles de validación y reversión antes de guardar.',
    'Alterações relacionadas à segurança exigem detalhes de validação e reversão antes de salvar.',
  ],
  'problem.approval.ownerReviewRequired': [
    'Estas horas de proveedor requieren revisión del Propietario. Consulta a un Propietario para que tome la decisión.',
    'Estas horas do fornecedor exigem revisão do Proprietário. Contate um Proprietário para tomar a decisão.',
  ],
  'problem.approval.reviewPermissionRequired': [
    'Ya no tienes permiso para revisar este proyecto. Consulta a un revisor del proyecto.',
    'Você não tem mais permissão para revisar este projeto. Contate um revisor do projeto.',
  ],
  'problem.approval.recordNotSubmitted': [
    'Este registro ya no está enviado. Revisa su estado actual antes de tomar una decisión.',
    'Este registro não está mais enviado. Revise o estado atual antes de decidir.',
  ],
  'problem.approval.recordChanged': [
    'Este registro cambió mientras lo revisabas. Revisa el registro actualizado antes de tomar una decisión.',
    'Este registro mudou durante a revisão. Revise o registro atualizado antes de decidir.',
  ],
  'problem.approval.financeReviewUnavailable': [
    'La revisión de Finanzas ya no está disponible para este registro. Revisa su estado actual de aprobación y facturación.',
    'A revisão de Finanças não está mais disponível para este registro. Revise o estado atual de aprovação e faturamento.',
  ],
  'problem.approval.reasonRequired': [
    'Introduce un motivo antes de devolver o rechazar este registro.',
    'Informe um motivo antes de devolver ou rejeitar este registro.',
  ],
  'problem.approval.recordUnavailable': [
    'Este registro ya no está disponible en la cola de revisión. Actualiza la cola antes de decidir.',
    'Este registro não está mais disponível na fila de revisão. Atualize a fila antes de decidir.',
  ],
  'problem.approval.accountInactive': [
    'Tu cuenta ya no está activa. Consulta al responsable del proyecto para revisar el acceso.',
    'Sua conta não está mais ativa. Contate o responsável pelo projeto para revisar o acesso.',
  ],
  'problem.approval.readOnlyRole': [
    'Tu función no puede registrar decisiones de revisión. Consulta a una persona autorizada para revisar.',
    'Sua função não pode registrar decisões de revisão. Contate uma pessoa autorizada a revisar.',
  ],
  'problem.approval.decisionFieldsInvalid': [
    'Revisa los campos de decisión antes de registrarla.',
    'Revise os campos da decisão antes de registrá-la.',
  ],
  'problem.approval.financeFieldsInvalid': [
    'Elige un registro y tratamiento financiero válidos antes de registrar la revisión.',
    'Escolha um registro e tratamento financeiro válidos antes de registrar a revisão.',
  ],
  'problem.approval.financeTreatmentRequired': [
    'Elige si las horas aprobadas son facturables o no antes de registrar la revisión financiera.',
    'Escolha se as horas aprovadas são faturáveis ou não antes de registrar a revisão financeira.',
  ],
  'problem.approval.reasonInvalid': [
    'El motivo es opcional. Puedes usar hasta 2000 caracteres.',
    'O motivo é opcional. Use até 2000 caracteres.',
  ],
  'problem.approval.projectNotActive': [
    'Este proyecto ya no está activo, por lo que no se puede registrar la revisión. Consulta al responsable del proyecto para revisar su estado.',
    'Este projeto não está mais ativo, então a revisão não pode ser registrada. Contate o responsável pelo projeto para revisar seu status.',
  ],
  'problem.approval.safetyEvidenceRequired': [
    'Este cambio con impacto en la seguridad necesita datos de validación y reversión antes de aprobarse. Devuélvelo para corregirlo.',
    'Esta alteração com impacto na segurança precisa de informações de validação e reversão antes da aprovação. Devolva-a para correção.',
  ],
  'problem.approval.milestoneDecisionInvalid': [
    'Los hitos solo se pueden aprobar o rechazar. Elige una de esas decisiones.',
    'Marcos só podem ser aprovados ou rejeitados. Escolha uma dessas decisões.',
  ],
  'problem.approval.reviewFieldsInvalid': [
    'Revisa los campos del registro y la decisión antes de registrar esta revisión.',
    'Revise os campos do registro e da decisão antes de registrar esta revisão.',
  ],
  'problem.approval.reviewReasonInvalid': [
    'El motivo es opcional. Puedes usar hasta 2000 caracteres.',
    'O motivo é opcional. Use até 2000 caracteres.',
  ],
  'problem.remedy.returnForCorrection': [
    'Devolver el cambio para corregirlo',
    'Devolver a alteração para correção',
  ],
  'problem.remedy.reviewApprovalQueue': [
    'Actualizar la cola de aprobaciones',
    'Atualizar a fila de aprovações',
  ],
  'problem.approval.expenseClassificationRequired': [
    'Clasifica este gasto en Finanzas antes de registrar la revisión financiera.',
    'Classifique esta despesa em Finanças antes de registrar a revisão financeira.',
  ],
  'problem.finance.roleRequired': [
    'Se requiere acceso a Finanzas para esta acción.',
    'É necessário acesso a Finanças para esta ação.',
  ],
  'problem.finance.cashFilterInvalid': [
    'Esta vista de caja no está disponible. Elige un filtro de la lista actual.',
    'Esta vista de caixa não está disponível. Escolha um filtro da lista atual.',
  ],
  'problem.finance.cashCurrencyInvalid': [
    'Elige USD, EUR o BRL para el filtro de moneda de caja.',
    'Escolha USD, EUR ou BRL para o filtro de moeda do calendário de caixa.',
  ],
  'problem.finance.cashGroupInvalid': [
    'Elige la agrupación semanal o mensual para el calendario de caja.',
    'Escolha o agrupamento semanal ou mensal para o calendário de caixa.',
  ],
  'problem.finance.cashDateInvalid': [
    'Introduce fechas de inicio y fin reales para el calendario de caja.',
    'Informe datas de início e fim válidas para o calendário de caixa.',
  ],
  'problem.finance.cashDateOrderInvalid': [
    'La fecha de fin es anterior a la de inicio. Elige una fecha de fin igual o posterior a la de inicio.',
    'A data de fim é anterior à de início. Escolha uma data de fim igual ou posterior à de início.',
  ],
  'problem.finance.cashProjectUnavailable': [
    'El proyecto seleccionado ya no está disponible en esta vista de caja. Elige un proyecto de la lista actual o Todos los proyectos.',
    'O projeto selecionado não está mais disponível nesta vista de caixa. Escolha um projeto da lista atual ou Todos os projetos.',
  ],
  'problem.finance.reimbursementConflict': [
    'La política de reembolso al trabajador cambió. Revisa la política actual antes de guardar de nuevo; la facturación al cliente se gestiona por separado.',
    'A política de reembolso ao trabalhador mudou. Revise a política atual antes de salvar novamente; o faturamento do cliente é separado.',
  ],
  'problem.finance.projectIssuingAuthorityRequired': [
    'Configura una entidad emisora del proyecto vigente en la fecha de este gasto antes de clasificarlo.',
    'Configure uma entidade emissora do projeto vigente na data desta despesa antes de classificá-la.',
  ],
  'problem.finance.issuingCurrencyMismatch': [
    'La moneda del proyecto y la de la entidad emisora son distintas. Revisa la entidad emisora antes de clasificar este gasto.',
    'A moeda do projeto difere da moeda da entidade emissora. Revise a entidade emissora antes de classificar esta despesa.',
  ],
  'problem.finance.workerReimbursementRequired': [
    'Clasifica el gasto y define el reembolso al trabajador antes de registrar el pago. La recuperación del cliente es una decisión aparte.',
    'Classifique a despesa e defina o reembolso ao trabalhador antes de registrar o pagamento. A recuperação junto ao cliente é uma decisão separada.',
  ],
  'problem.finance.returnedPaymentReference': [
    'Esta transferencia fue devuelta. Introduce la referencia del nuevo pago.',
    'Esta transferência foi devolvida. Informe a referência do novo pagamento.',
  ],
  'problem.finance.reimbursementFinalized': [
    'Este reembolso al trabajador ya se finalizó con otros datos. Revisa el pago registrado antes de hacer una corrección.',
    'Este reembolso ao trabalhador já foi finalizado com outros dados. Revise o pagamento registrado antes de fazer uma correção.',
  ],
  'problem.finance.reimbursementUnavailable': [
    'Solo se puede reembolsar un gasto aprobado y pagado por el trabajador. Revisa el estado del gasto y quién lo pagó.',
    'Só é possível reembolsar uma despesa aprovada e paga pelo trabalhador. Revise o estado da despesa e quem a pagou.',
  ],
  'problem.finance.expensePayerTreatmentMismatch': [
    'El pagador y el tratamiento no coinciden. El reembolso al trabajador solo se aplica si pagó el trabajador; los gastos pagados por el cliente requieren recuperación directa del cliente.',
    'O pagador e o tratamento não correspondem. O reembolso ao trabalhador só se aplica quando ele pagou; despesas pagas pelo cliente exigem recuperação direta do cliente.',
  ],
  'problem.finance.policyConflict': [
    'Este período de vigencia se solapa con una política o asignación existente. Revisa los períodos actuales antes de guardar.',
    'Este período de vigência se sobrepõe a uma política ou atribuição existente. Revise os períodos atuais antes de salvar.',
  ],
  'problem.finance.compensationNotFinalized': [
    'Finaliza la liquidación de remuneración del trabajador antes de registrar su pago.',
    'Finalize a liquidação da remuneração do trabalhador antes de registrar o pagamento.',
  ],
  'problem.finance.paymentRetryConflict': [
    'Esta solicitud de pago ya se usó con otros datos. Revisa los pagos registrados a trabajadores antes de intentarlo de nuevo.',
    'Esta solicitação de pagamento já foi usada com outros dados. Revise os pagamentos registrados aos trabalhadores antes de tentar novamente.',
  ],
  'problem.finance.paymentReversalRetryConflict': [
    'Esta solicitud de reversión ya se usó para otro pago, fecha o motivo. Revisa los pagos a trabajadores antes de intentarlo de nuevo.',
    'Esta solicitação de estorno já foi usada para outro pagamento, data ou motivo. Revise os pagamentos aos trabalhadores antes de tentar novamente.',
  ],
  'problem.finance.paymentAlreadyReversed': [
    'Este pago al trabajador ya se revirtió. Revisa los pagos a trabajadores antes de realizar otra acción.',
    'Este pagamento ao trabalhador já foi estornado. Revise os pagamentos aos trabalhadores antes de tomar outra medida.',
  ],
  'problem.finance.paymentReversalOriginalMissing': [
    'El pago original al trabajador ya no está disponible. Revisa los pagos actuales a trabajadores.',
    'O pagamento original ao trabalhador não está mais disponível. Revise os pagamentos atuais aos trabalhadores.',
  ],
  'problem.finance.recordChanged': [
    'Este registro de Finanzas cambió mientras el formulario estaba abierto. Revisa el registro actualizado antes de guardar de nuevo.',
    'Este registro de Finanças mudou enquanto o formulário estava aberto. Revise o registro atualizado antes de salvar novamente.',
  ],
  'problem.finance.expenseImmutable': [
    'Este gasto ya forma parte del historial de facturación o pagos a trabajadores. Revisa el registro y utiliza su vía de corrección.',
    'Esta despesa já faz parte do histórico de faturamento ou pagamento a trabalhadores. Revise o registro e use o procedimento de correção.',
  ],
  'problem.finance.expenseUnavailableForClassification': [
    'Este gasto se retiró o rechazó y no se puede clasificar. Revisa los gastos activos.',
    'Esta despesa foi retirada ou rejeitada e não pode ser classificada. Revise as despesas ativas.',
  ],
  'Contact a project owner': [
    'Consultar a un propietario del proyecto',
    'Contatar um proprietário do projeto',
  ],
  'Contact a project reviewer': [
    'Consultar a un revisor del proyecto',
    'Contatar um revisor do projeto',
  ],
  'Contact Finance or an owner': [
    'Consultar a Finanzas o a un propietario',
    'Contatar Finanças ou um proprietário',
  ],
  'Review updated record': ['Revisar el registro actualizado', 'Revisar o registro atualizado'],
  'Review worker payments': [
    'Revisar pagos a trabajadores',
    'Revisar pagamentos aos trabalhadores',
  ],
  'Classify expense in Finance': [
    'Clasificar el gasto en Finanzas',
    'Classificar a despesa em Finanças',
  ],
  'Review expense policy': ['Revisar la política de gastos', 'Revisar a política de despesas'],
  'Review expense classification': [
    'Revisar la clasificación del gasto',
    'Revisar a classificação da despesa',
  ],
  'Review project issuing authority': [
    'Revisar la entidad emisora del proyecto',
    'Revisar a entidade emissora do projeto',
  ],
  'Reattach the receipt before saving again.': [
    'Vuelve a adjuntar el recibo antes de guardar de nuevo.',
    'Anexe o recibo novamente antes de salvar.',
  ],
  'problem.project.assignmentBlockedStatus': [
    '{projectName} está en estado {status}. Las nuevas asignaciones solo se permiten en proyectos Activos, Planificados o Pausados.',
    '{projectName} está no estado {status}. Novas atribuições só são permitidas em projetos Ativos, Planejados ou Pausados.',
  ],
  'problem.project.assignmentAllowedStatuses': [
    'Las nuevas asignaciones solo se permiten en proyectos Activos, Planificados o Pausados.',
    'Novas atribuições só são permitidas em projetos Ativos, Planejados ou Pausados.',
  ],
  'problem.project.unavailableOption': [
    '{projectName} — {status} (no disponible para nuevas asignaciones)',
    '{projectName} — {status} (indisponível para novas atribuições)',
  ],
  'problem.project.assignmentAdvanceWarning': [
    'Este proyecto no admite nuevas asignaciones mientras esté en estado {status}. Revisa su estado antes de continuar.',
    'Este projeto não aceita novas atribuições enquanto estiver no estado {status}. Revise o estado antes de continuar.',
  ],
  'problem.remedy.reviewProjectStatus': [
    'Revisar el estado del proyecto',
    'Revisar o estado do projeto',
  ],
  'problem.remedy.contactOwner': [
    'Consulta al propietario del proyecto sobre su estado.',
    'Contate o proprietário do projeto sobre o estado dele.',
  ],
  'problem.remedy.reviewSupplierProject': [
    'Revisar el estado del proyecto',
    'Rever o status do projeto',
  ],
  'problem.remedy.retrySupplierReportDownload': [
    'Volver a descargar el CSV',
    'Baixar o CSV novamente',
  ],
  'problem.remedy.chooseSupplier': ['Elegir otro proveedor', 'Escolher outro fornecedor'],
  'problem.field.summary': [
    'Revisa los {count} campos señalados.',
    'Revise os {count} campos destacados.',
  ],
  'problem.error.unexpected': [
    'No pudimos confirmar si la acción se completó. Comprueba el registro antes de intentarlo de nuevo. Referencia: {correlationId}.',
    'Não foi possível confirmar se a ação foi concluída. Confira o registro antes de tentar novamente. Referência: {correlationId}.',
  ],
  'problem.error.reference': ['Referencia: {correlationId}', 'Referência: {correlationId}'],
  'problem.notice.actionNeeded': ['Se requiere una acción', 'Ação necessária'],
  'problem.notice.beforeContinue': ['Antes de continuar', 'Antes de continuar'],
  'problem.notice.serviceUnavailable': [
    'Servicio temporalmente no disponible',
    'Serviço temporariamente indisponível',
  ],
  'problem.notice.saved': ['Cambios guardados', 'Alterações salvas'],
  'problem.notice.checkSaveBeforeRetry': [
    'Comprueba si el registro se guardó antes de volver a enviarlo.',
    'Confira se o registro foi salvo antes de enviar novamente.',
  ],
  'Current status: {status}': ['Estado actual: {status}', 'Estado atual: {status}'],
  'Shared crew receipt · allocation locked': [
    'Recibo compartido de cuadrilla · reparto bloqueado',
    'Recibo partilhado da equipe · distribuição bloqueada',
  ],
  'This record has financial history. Use a financial correction.': [
    'Este registro tiene historial financiero. Utiliza una corrección financiera.',
    'Este registro tem histórico financeiro. Utilize uma correção financeira.',
  ],
  'Approved reimbursements awaiting payment': [
    'Reembolsos aprobados pendientes de pago',
    'Reembolsos aprovados aguardando pagamento',
  ],
  'Reimbursement state': ['Estado del reembolso', 'Estado do reembolso'],
  'Unpaid reviewed settlements': [
    'Liquidaciones revisadas sin pagar',
    'Liquidações revisadas não pagas',
  ],
  'Worker pay review': [
    'Revisión de pagos por trabajador',
    'Revisão de pagamentos por trabalhador',
  ],
  'Current approved and pending worker compensation, reimbursements, and settlement status.': [
    'Remuneración aprobada y pendiente, reembolsos y estado de las liquidaciones por trabajador.',
    'Remuneração aprovada e pendente, reembolsos e estado das liquidações por trabalhador.',
  ],
  'Select worker and period': [
    'Seleccionar trabajador y período',
    'Selecionar trabalhador e período',
  ],
  'Select worker': ['Seleccionar trabajador', 'Selecionar trabalhador'],
  'Search workers': ['Buscar trabajadores', 'Pesquisar trabalhadores'],
  'Name or email': ['Nombre o correo electrónico', 'Nome ou e-mail'],
  'No workers match this search.': [
    'Ningún trabajador coincide con la búsqueda.',
    'Nenhum trabalhador corresponde à pesquisa.',
  ],
  'No assigned worker is available for this project and date.': [
    'No hay ningún trabajador asignado a este proyecto en esta fecha.',
    'Não há nenhum colaborador atribuído a este projeto nesta data.',
  ],
  'Approved compensation': ['Remuneración aprobada', 'Remuneração aprovada'],
  'Pending compensation': ['Remuneración pendiente', 'Remuneração pendente'],
  'Approved reimbursements': ['Reembolsos aprobados', 'Reembolsos aprovados'],
  'Pending reimbursements': ['Reembolsos pendientes', 'Reembolsos pendentes'],
  'Estimates are not proof of payment.': [
    'Las estimaciones no acreditan un pago.',
    'As estimativas não comprovam um pagamento.',
  ],
  'Reviewed settlements and approved reimbursements awaiting actual payment.': [
    'Liquidaciones revisadas y reembolsos aprobados pendientes del pago efectivo.',
    'Liquidações revisadas e reembolsos aprovados aguardando pagamento efetivo.',
  ],
  'Activity detail': ['Detalle de actividad', 'Detalhe da atividade'],
  'A reviewed settlement is not proof of payment.': [
    'Una liquidación revisada no acredita un pago.',
    'Uma liquidação revista não comprova um pagamento.',
  ],
  Reimbursements: ['Reembolsos', 'Reembolsos'],
  'No settlements in this period.': [
    'No hay liquidaciones en este período.',
    'Não há liquidações neste período.',
  ],
  'No reimbursements in this period.': [
    'No hay reembolsos en este período.',
    'Não há reembolsos neste período.',
  ],
  'Select a worker to review their current pay statement.': [
    'Selecciona un trabajador para revisar su estado de remuneración actual.',
    'Selecione um trabalhador para rever o estado atual da sua remuneração.',
  ],
  'Current project assignment': ['Asignación actual al proyecto', 'Atribuição atual ao projeto'],
  'Past project assignment': ['Asignación anterior al proyecto', 'Atribuição anterior ao projeto'],
  'Upcoming project assignment': [
    'Próxima asignación al proyecto',
    'Próxima atribuição ao projeto',
  ],
  'Worker choices belong to the selected project, including past assignments. Choose dates to show only people whose assignment covers the full period.':
    [
      'Se muestran las personas asignadas al proyecto seleccionado, también las de períodos anteriores. Al elegir las fechas, verás sólo quienes tengan una asignación que cubra todo el período.',
      'São mostradas as pessoas atribuídas ao projeto selecionado, incluindo períodos anteriores. Ao escolher as datas, verá apenas quem tenha uma atribuição que cubra todo o período.',
    ],
  'No assigned worker covers the selected settlement period.': [
    'Ninguna persona asignada cubre el período de liquidación seleccionado.',
    'Nenhuma pessoa atribuída cobre o período de liquidação selecionado.',
  ],
  'No active worker or project manager assignment exists for this project.': [
    'Este proyecto no tiene asignaciones activas de trabajadores o responsables.',
    'Este projeto não tem atribuições ativas de trabalhadores ou gestores.',
  ],
  'Select a project before finalizing compensation.': [
    'Selecciona un proyecto antes de liquidar la remuneración.',
    'Selecione um projeto antes de finalizar a remuneração.',
  ],
  'action.finance.assignmentCommercialFallbackSaved': [
    'Preferencia de reglas de la asignación guardada.',
    'Preferência de regras da atribuição salva.',
  ],
  'action.finance.assignmentCommercialReferencesSaved': [
    'Reglas comerciales de la asignación guardadas.',
    'Regras comerciais da atribuição salvas.',
  ],
  'action.finance.assignmentExpensePolicyCreated': [
    'Política de gastos de la asignación guardada.',
    'Política de despesas da atribuição salva.',
  ],
  'action.finance.projectReimbursementSaved': [
    'Reembolso predeterminado del proyecto guardado.',
    'Reembolso padrão do projeto salvo.',
  ],
  'action.finance.workerReimbursementSaved': [
    'Excepción de reembolso del trabajador guardada.',
    'Exceção de reembolso do trabalhador salva.',
  ],
  'action.finance.canonicalLegalEntityRevisionCreated': [
    'Revisión de la entidad emisora guardada.',
    'Revisão da entidade emissora salva.',
  ],
  'action.validation.assignmentCommercialFallback': [
    'Revisa la preferencia de reglas de la asignación.',
    'Revise a preferência de regras da atribuição.',
  ],
  'action.validation.assignmentCommercialReferences': [
    'Revisa las reglas comerciales de la asignación.',
    'Revise as regras comerciais da atribuição.',
  ],
  'action.validation.assignmentExpensePolicy': [
    'Revisa la política de gastos de la asignación.',
    'Revise a política de despesas da atribuição.',
  ],
  'action.validation.projectReimbursement': [
    'Revisa los datos de reembolso del proyecto.',
    'Revise os dados de reembolso do projeto.',
  ],
  'action.validation.workerReimbursement': [
    'Revisa los datos de reembolso del trabajador.',
    'Revise os dados de reembolso do trabalhador.',
  ],
  'action.validation.canonicalLegalEntityRevision': [
    'Revisa la revisión de la entidad emisora.',
    'Revise a revisão da entidade emissora.',
  ],
  'Check project fields': ['Revisa los campos del proyecto.', 'Revise os campos do projeto.'],
  'Check the highlighted fields': ['Revisa los campos señalados.', 'Revise os campos destacados.'],
  'All expertise': ['Todas las especialidades', 'Todas as especialidades'],
  'Filter workers by expertise': [
    'Filtrar trabajadores por especialidad',
    'Filtrar trabalhadores por especialidade',
  ],
  'No active workers match this expertise.': [
    'No hay trabajadores activos que coincidan con esta especialidad.',
    'Nenhum trabalhador ativo corresponde a esta especialidade.',
  ],
  'Customer labor uses approved billable time and the selected customer rule. Worker pay follows its separate method; expense reimbursement and customer recovery are calculated independently. Invoice totals also apply the configured minimums, caps, tax, and rounding.':
    [
      'El trabajo facturado al cliente se calcula con las horas facturables aprobadas y la tarifa seleccionada. La remuneración del trabajador sigue un método independiente; el reembolso de gastos y su cobro al cliente se calculan por separado. Los totales de la factura también aplican los mínimos, límites, impuestos y redondeos configurados.',
      'A mão de obra faturada ao cliente é calculada com as horas faturáveis aprovadas e a tarifa selecionada. O pagamento do trabalhador segue um método independente; o reembolso de despesas e a cobrança ao cliente são calculados separadamente. Os totais da fatura também aplicam os mínimos, limites, impostos e arredondamentos configurados.',
    ],
  Payer: ['Pagador', 'Pagador'],
  'Postal code': ['Código postal', 'CEP'],
  Region: ['Región', 'Região'],
  'Ground transport': ['Transporte terrestre', 'Transporte terrestre'],
  'Payment method (optional)': ['Método de pago (opcional)', 'Forma de pagamento (opcional)'],
  'Phone/data': ['Teléfono/datos', 'Telefone/dados'],
  'Select currency': ['Seleccionar moneda', 'Selecionar moeda'],
  Tools: ['Herramientas', 'Ferramentas'],
  'Visa/permit': ['Visado/permiso', 'Visto/permissão'],
  'Actual duration': ['Duración real', 'Duração real'],
  'Enter a valid number of hours from 0 to 24.': [
    'Introduce una cantidad válida de horas entre 0 y 24.',
    'Informe um número válido de horas entre 0 e 24.',
  ],
  'Enter decimal hours, for example 7.5 for 7 h 30 min. The amount is rounded to the nearest minute.':
    [
      'Introduce horas decimales, por ejemplo 7.5 para 7 h 30 min. La cantidad se redondea al minuto más cercano.',
      'Informe horas decimais, por exemplo 7.5 para 7 h 30 min. A quantidade é arredondada para o minuto mais próximo.',
    ],
  'Issuing authority not configured': [
    'Entidad emisora sin configurar',
    'Entidade emissora não configurada',
  ],
  'Assign a reviewed project issuing authority before issuing this invoice.': [
    'Asigna una entidad emisora revisada al proyecto antes de emitir esta factura.',
    'Atribua uma entidade emissora revisada ao projeto antes de emitir esta fatura.',
  ],
  Budget: ['Presupuesto', 'Orçamento'],
  'Configure person rates': ['Configurar tarifas por persona', 'Configurar tarifas por pessoa'],
  'Crew hours': ['Horas del equipo', 'Horas da equipe'],
  'Explicit fixed labor price': [
    'Precio fijo explícito de mano de obra',
    'Preço fixo explícito para mão de obra',
  ],
  'Other cost budget': ['Presupuesto de otros costes', 'Orçamento de outros custos'],
  '2 · People': ['2 · Personas', '2 · Pessoas'],
  '3 · Commercial defaults': [
    '3 · Condiciones comerciales generales',
    '3 · Condições comerciais gerais',
  ],
  '4 · Optional planning and budget': [
    '4 · Planificación y presupuesto opcionales',
    '4 · Planejamento e orçamento opcionais',
  ],
  'People (optional)': ['Personas (opcional)', 'Pessoas (opcional)'],
  'Worker assignment start date (optional)': [
    'Fecha de inicio de las asignaciones (opcional)',
    'Data de início das atribuições (opcional)',
  ],
  'Defaults to the project start date.': [
    'Si se deja en blanco, se usa la fecha de inicio del proyecto.',
    'Se ficar em branco, será usada a data de início do projeto.',
  ],
  'An owner can assign people after this project is created.': [
    'Un propietario puede asignar personas después de crear el proyecto.',
    'Um proprietário pode atribuir pessoas após a criação do projeto.',
  ],
  'Choose workers now or leave the project without assignments. Set each person’s customer rate, pay and expense policy after creation.':
    [
      'Selecciona trabajadores ahora o deja el proyecto sin asignaciones. Después de crearlo, configura la tarifa al cliente, la remuneración y los gastos de cada persona.',
      'Selecione trabalhadores agora ou deixe o projeto sem atribuições. Após a criação, configure a tarifa ao cliente, o pagamento e as despesas de cada pessoa.',
    ],
  'Set up the project and choose its people. After saving, configure each person’s commercial terms and review the project.':
    [
      'Configura el proyecto y elige a las personas. Después de guardarlo, define las condiciones comerciales de cada una y revisa el proyecto.',
      'Configure o projeto e escolha as pessoas. Após salvar, defina as condições comerciais de cada uma e revise o projeto.',
    ],
  Expertise: ['Especialidad', 'Especialidade'],
  'Expertise and availability': [
    'Especialidades y disponibilidad',
    'Especialidades e disponibilidade',
  ],
  'Required expertise': ['Especialidad requerida', 'Especialidade necessária'],
  'Manage worker expertise': [
    'Gestionar especialidades de los trabajadores',
    'Gerenciar especialidades dos trabalhadores',
  ],
  'New expertise': ['Nueva especialidad', 'Nova especialidade'],
  'Add expertise': ['Añadir especialidad', 'Adicionar especialidade'],
  'Save expertise': ['Guardar especialidad', 'Salvar especialidade'],
  'Update expertise': ['Actualizar especialidad', 'Atualizar especialidade'],
  'Delete expertise': ['Eliminar especialidad', 'Excluir especialidade'],
  'Assign expertise': ['Asignar especialidad', 'Atribuir especialidade'],
  'Update expertise matrix': [
    'Actualizar matriz de especialidades',
    'Atualizar matriz de especialidades',
  ],
  'Remove worker expertise': [
    'Quitar especialidad del trabajador',
    'Remover especialidade do trabalhador',
  ],
  'Remove expertise': ['Quitar especialidad', 'Remover especialidade'],
  'Select expertise': ['Seleccionar especialidad', 'Selecionar especialidade'],
  'No expertise recorded.': [
    'No hay especialidades registradas.',
    'Nenhuma especialidade registrada.',
  ],
  'Assign expertise and availability windows for an individual worker. These controls do not expose compensation or client-rate data.':
    [
      'Asigna especialidades y periodos de disponibilidad a un trabajador. Estos controles no muestran datos de remuneración ni tarifas al cliente.',
      'Atribua especialidades e períodos de disponibilidade a um trabalhador. Estes controles não exibem dados de remuneração nem tarifas cobradas do cliente.',
    ],
  'Continue project setup': [
    'Continuar la configuración del proyecto',
    'Continuar a configuração do projeto',
  ],
  'Project created': ['Proyecto creado', 'Projeto criado'],
  'Now add people and configure how their work and expenses are calculated.': [
    'Ahora añade personas y configura cómo se calculan su trabajo y gastos.',
    'Agora adicione pessoas e configure como o trabalho e as despesas são calculados.',
  ],
  Basics: ['Datos básicos', 'Dados básicos'],
  Saved: ['Guardado', 'Salvo'],
  People: ['Personas', 'Pessoas'],
  'Assign workers by expertise': [
    'Asignar trabajadores por especialidad',
    'Atribuir trabalhadores por especialidade',
  ],
  'Review assigned people': ['Revisar personas asignadas', 'Revisar pessoas atribuídas'],
  'Commercial terms': ['Condiciones comerciales', 'Condições comerciais'],
  'Configure per-person rates and expenses': [
    'Configurar tarifas y gastos por persona',
    'Configurar tarifas e despesas por pessoa',
  ],
  Review: ['Revisar', 'Revisar'],
  'Review project configuration': [
    'Revisar la configuración del proyecto',
    'Revisar a configuração do projeto',
  ],
  'Time can be recorded while commercial terms are incomplete. Billing waits for the required rates and policies.':
    [
      'Se pueden registrar horas aunque falten condiciones comerciales. La facturación espera las tarifas y políticas necesarias.',
      'As horas podem ser registradas mesmo com condições comerciais incompletas. A faturação aguarda as tarifas e políticas necessárias.',
    ],
  'Start with project basics. After saving, assign people, set their commercial terms, then review the project.':
    [
      'Empieza por los datos básicos. Después de guardar, asigna personas, define sus condiciones comerciales y revisa el proyecto.',
      'Comece pelos dados básicos. Após salvar, atribua pessoas, defina as condições comerciais e revise o projeto.',
    ],
  '1 · Basics': ['1 · Datos básicos', '1 · Dados básicos'],
  '2 · Commercial defaults': [
    '2 · Condiciones comerciales generales',
    '2 · Condições comerciais gerais',
  ],
  '3 · Optional planning and budget': [
    '3 · Planificación y presupuesto opcionales',
    '3 · Planejamento e orçamento opcionais',
  ],
  'Person-specific customer rates, worker pay and expense policies are configured after the people are assigned.':
    [
      'Las tarifas al cliente, la remuneración y las políticas de gastos por persona se configuran después de asignar a las personas.',
      'As tarifas ao cliente, o pagamento e as políticas de despesas por pessoa são configurados após a atribuição das pessoas.',
    ],
  'Leave budgets blank when they are not agreed. A planning target does not limit billing; choose capped T&M and configure a cap only when the contract requires one.':
    [
      'Deja los presupuestos en blanco si no se han acordado. Una previsión no limita la facturación; elige tiempo y materiales con límite solo si el contrato lo exige.',
      'Deixe os orçamentos em branco quando não forem acordados. Uma previsão não limita a faturação; escolha tempo e materiais com limite apenas quando o contrato o exigir.',
    ],
  'Revenue budget': ['Presupuesto de ingresos', 'Orçamento de receitas'],
  'PO cap': ['Límite de la orden de compra', 'Limite da ordem de compra'],
  'Planned labor hours': ['Horas de trabajo previstas', 'Horas de trabalho previstas'],
  'Travel budget': ['Presupuesto de viajes', 'Orçamento de viagens'],
  Help: ['Ayuda', 'Ajuda'],
  'Finance Overview': ['Resumen financiero', 'Visão financeira'],
  'Report: {title}': ['Informe: {title}', 'Relatório: {title}'],
  'Enter a valid date.': ['Introduce una fecha válida.', 'Informe uma data válida.'],
  'Enter a valid time.': ['Introduce una hora válida.', 'Informe um horário válido.'],
  Published: ['Publicado', 'Publicado'],
  Cancelled: ['Cancelado', 'Cancelado'],
  'Please complete this field.': ['Completa este campo.', 'Preencha este campo.'],
  'Please select an option.': ['Selecciona una opción.', 'Selecione uma opção.'],
  'Please check this box.': ['Marca esta casilla.', 'Marque esta caixa.'],
  'Enter a valid email address.': [
    'Introduce una dirección de correo válida.',
    'Informe um endereço de e-mail válido.',
  ],
  'Enter a valid URL.': ['Introduce una URL válida.', 'Informe uma URL válida.'],
  'Enter a valid number.': ['Introduce un número válido.', 'Informe um número válido.'],
  'Match the requested format.': ['Utiliza el formato solicitado.', 'Use o formato solicitado.'],
  'Use at least {min} characters.': [
    'Utiliza al menos {min} caracteres.',
    'Use pelo menos {min} caracteres.',
  ],
  'Use no more than {max} characters.': [
    'Utiliza como máximo {max} caracteres.',
    'Use no máximo {max} caracteres.',
  ],
  'Enter a value of at least {min}.': [
    'Introduce un valor igual o superior a {min}.',
    'Informe um valor maior ou igual a {min}.',
  ],
  'Enter a value no greater than {max}.': [
    'Introduce un valor igual o inferior a {max}.',
    'Informe um valor menor ou igual a {max}.',
  ],
  'Enter a value matching the required step.': [
    'Introduce un valor que respete el intervalo permitido.',
    'Informe um valor que respeite o intervalo permitido.',
  ],
  'Enter a valid value.': ['Introduce un valor válido.', 'Informe um valor válido.'],
  'Please correct the following fields: {messages}': [
    'Corrige los siguientes campos: {messages}',
    'Corrija os seguintes campos: {messages}',
  ],
  'Existing person (optional)': ['Persona existente (opcional)', 'Pessoa existente (opcional)'],
  'Create a new person': ['Crear una persona nueva', 'Criar uma nova pessoa'],
  'email required': ['correo obligatorio', 'e-mail obrigatório'],
  'Choose an existing supplier person or team member to add credentials without duplicating their directory record.':
    [
      'Elige una persona de supplier o del equipo ya existente para añadir credenciales sin duplicar su ficha del directorio.',
      'Escolha uma pessoa de fornecedor ou da equipe já existente para adicionar credenciais sem duplicar seu registro no diretório.',
    ],
  'Priority then oldest': ['Prioridad y después más antiguos', 'Prioridade e depois mais antigos'],
  'Enter a valid amount with no more than two decimal places.': [
    'Introduce un importe válido con un máximo de dos decimales.',
    'Informe um valor válido com no máximo duas casas decimais.',
  ],
  'Enter a valid percentage from 0 to 100.': [
    'Introduce un porcentaje válido entre 0 y 100.',
    'Informe um percentual válido entre 0 e 100.',
  ],
  'Enter a valid multiplier from 0 to 10.': [
    'Introduce un multiplicador válido entre 0 y 10.',
    'Informe um multiplicador válido entre 0 e 10.',
  ],
  'Fixed period amount': ['Importe fijo del periodo', 'Valor fixo do período'],
  'Approved adjustment amount': ['Importe del ajuste aprobado', 'Valor do ajuste aprovado'],
  'Overtime percentage': ['Porcentaje de horas extra', 'Percentual de horas extras'],
  'Hourly labor with included expenses (all-in)': [
    'Mano de obra por horas con gastos incluidos (all-in)',
    'Mão de obra por hora com despesas incluídas (all-in)',
  ],
  'Expected hours are planning context. The client daily minimum is a separate commercial top-up applied once per worker, project and day; it never changes actual recorded hours or worker compensation.':
    [
      'Las horas previstas son contexto de planificación. El mínimo diario del cliente es un ajuste comercial independiente que se aplica una sola vez por trabajador, proyecto y día; nunca cambia las horas reales registradas ni la remuneración del trabajador.',
      'As horas previstas são contexto de planejamento. O mínimo diário do cliente é um ajuste comercial separado aplicado uma vez por colaborador, projeto e dia; nunca altera as horas reais registradas nem a remuneração do colaborador.',
    ],
  'All-in keeps labor hourly unless an explicit fixed labor price is configured. It only means selected expenses are included instead of billed separately.':
    [
      'All-in mantiene la mano de obra por horas salvo que se configure expresamente un precio fijo de mano de obra. Sólo significa que determinados gastos están incluidos en vez de facturarse por separado.',
      'All-in mantém a mão de obra por hora, salvo se um preço fixo de mão de obra for configurado explicitamente. Significa apenas que determinadas despesas estão incluídas em vez de faturadas separadamente.',
    ],
  'Explicit fixed labor price · minor units': [
    'Precio fijo explícito de mano de obra · unidades menores',
    'Preço fixo explícito de mão de obra · unidades menores',
  ],
  'Select a billing stream and valid period first.': [
    'Selecciona primero un flujo de facturación y un periodo válido.',
    'Selecione primeiro um fluxo de faturamento e um período válido.',
  ],
  'The selected billing period could not be checked.': [
    'No se pudo comprobar el periodo de facturación seleccionado.',
    'Não foi possível verificar o período de faturamento selecionado.',
  ],
  Reference: ['Referencia', 'Referência'],
  'Checking period…': ['Comprobando periodo…', 'Verificando período…'],
  'Check selected period': ['Comprobar periodo seleccionado', 'Verificar período selecionado'],
  'Included source records': ['Registros fuente incluidos', 'Registros de origem incluídos'],
  'Period readiness': ['Preparación del periodo', 'Preparação do período'],
  'Excluded or pending source records': [
    'Registros fuente excluidos o pendientes',
    'Registros de origem excluídos ou pendentes',
  ],
  'No blocking conditions were found for this exact period.': [
    'No se encontraron bloqueos para este periodo exacto.',
    'Nenhum bloqueio foi encontrado para este período exato.',
  ],
  'Customer report content': [
    'Contenido del informe para el cliente',
    'Conteúdo do relatório para o cliente',
  ],
  'Hours only': ['Sólo horas', 'Somente horas'],
  'Hours and activity summary': ['Horas y resumen de actividad', 'Horas e resumo de atividade'],
  'Hours, activity and selected technical reports': [
    'Horas, actividad e informes técnicos seleccionados',
    'Horas, atividade e relatórios técnicos selecionados',
  ],
  'Technical / PLC details are excluded unless you explicitly select the technical-report option and the records below.':
    [
      'Los detalles Technical / PLC se excluyen salvo que elijas expresamente la opción de informes técnicos y los registros de abajo.',
      'Os detalhes Technical / PLC ficam excluídos, a menos que você selecione explicitamente a opção de relatórios técnicos e os registros abaixo.',
    ],
  'Technical reports to include': [
    'Informes técnicos que se incluirán',
    'Relatórios técnicos a incluir',
  ],
  'No technical reports are available for the selected project.': [
    'No hay informes técnicos disponibles para el proyecto seleccionado.',
    'Não há relatórios técnicos disponíveis para o projeto selecionado.',
  ],
  'Select a project to choose technical reports.': [
    'Selecciona un proyecto para elegir informes técnicos.',
    'Selecione um projeto para escolher os relatórios técnicos.',
  ],
  'All workers': ['Todos los trabajadores', 'Todos os colaboradores'],
  'All clients': ['Todos los clientes', 'Todos os clientes'],
  'All currencies': ['Todas las monedas', 'Todas as moedas'],
  'Invoice data': ['Datos de la factura', 'Dados da fatura'],
  Missing: ['Falta', 'Ausente'],
  Taxes: ['Impuestos', 'Impostos'],
  'Open record': ['Abrir registro', 'Abrir registro'],
  'Not generated yet': ['Todavía no generado', 'Ainda não gerado'],
  'Sign in again to continue.': [
    'Inicia sesión de nuevo para continuar.',
    'Entre novamente para continuar.',
  ],
  'You do not have permission to generate this PDF or its source is unavailable.': [
    'No tienes permiso para generar este PDF o su fuente no está disponible.',
    'Você não tem permissão para gerar este PDF ou a fonte não está disponível.',
  ],
  'The source changed. Refresh this page and generate the PDF again.': [
    'La fuente cambió. Actualiza esta página y vuelve a generar el PDF.',
    'A fonte mudou. Atualize esta página e gere o PDF novamente.',
  ],
  'The PDF could not be generated. Try again shortly.': [
    'No se pudo generar el PDF. Vuelve a intentarlo en unos instantes.',
    'Não foi possível gerar o PDF. Tente novamente em instantes.',
  ],
  'The PDF list could not be loaded.': [
    'No se pudo cargar la lista de PDF.',
    'Não foi possível carregar a lista de PDF.',
  ],
  'matching record': ['registro coincidente', 'registro correspondente'],
  'matching records': ['registros coincidentes', 'registros correspondentes'],
  'Export filtered results': ['Exportar resultados filtrados', 'Exportar resultados filtrados'],
  'Download exactly the expenses currently selected by the register filters.': [
    'Descarga exactamente los gastos seleccionados por los filtros del registro.',
    'Baixe exatamente as despesas selecionadas pelos filtros do registro.',
  ],
  'Create report with another scope': [
    'Crear reporte con otro alcance',
    'Criar relatório com outro escopo',
  ],
  'Choose a separate period and scope without changing the register above.': [
    'Elige un período y alcance independientes sin cambiar el registro superior.',
    'Escolha um período e escopo separados sem alterar o registro acima.',
  ],
  'Workers submit Daily or Technical reports, the Project Manager or Owner reviews the operational facts, Finance or Owner generates the customer-safe period file, and an authorized Owner or Finance user records the customer signed copy.':
    [
      'Los trabajadores envían informes diarios o técnicos, el gestor del proyecto o el propietario revisa los hechos operativos, Finanzas o el propietario genera el archivo de período seguro para el cliente y un usuario autorizado registra la copia firmada por el cliente.',
      'Os colaboradores enviam relatórios diários ou técnicos, o gestor do projeto ou o proprietário revisa os fatos operacionais, Finanças ou o proprietário gera o arquivo de período seguro para o cliente e um usuário autorizado registra a cópia assinada pelo cliente.',
    ],
  'Create source report': ['Crear reporte de origen', 'Criar relatório de origem'],
  'Current source records': ['Registros de origen actuales', 'Registros de origem atuais'],
  'No reviewed operational sources in this period': [
    'No hay fuentes operativas revisadas en este período',
    'Não há fontes operacionais revisadas neste período',
  ],
  'This period has no Daily, Technical / PLC or time source records. Create or review the missing operational records before recalculating the period file.':
    [
      'Este período no tiene registros de origen diarios, técnicos / PLC ni de horas. Crea o revisa los registros operativos que faltan antes de recalcular el archivo del período.',
      'Este período não tem registros de origem diários, técnicos / PLC nem de horas. Crie ou revise os registros operacionais ausentes antes de recalcular o arquivo do período.',
    ],
  'Action queue': ['Cola de acciones', 'Fila de ações'],
  'Records needing action come first, then explicit priority and oldest date. Approved records remain below for audit and correction follow-up.':
    [
      'Primero aparecen los registros que necesitan acción, después la prioridad explícita y la fecha más antigua. Los aprobados permanecen debajo para auditoría y seguimiento de correcciones.',
      'Primeiro aparecem os registros que exigem ação, depois a prioridade explícita e a data mais antiga. Os aprovados permanecem abaixo para auditoria e acompanhamento de correções.',
    ],
  'A project appears here when a commercial milestone has been submitted for authorization. Approve confirms that milestone for its next commercial step; Reject returns it with a reason. It does not approve time, expenses or reports.':
    [
      'Un proyecto aparece aquí cuando se envía un hito comercial para autorización. Aprobar confirma ese hito para su siguiente paso comercial; Rechazar lo devuelve con un motivo. No aprueba horas, gastos ni reportes.',
      'Um projeto aparece aqui quando um marco comercial é enviado para autorização. Aprovar confirma esse marco para a próxima etapa comercial; Rejeitar o devolve com um motivo. Isso não aprova horas, despesas nem relatórios.',
    ],
  'Finance review starts only after operational approval. Finance must confirm billability or expense treatment before a record can move into billing, reimbursement or settlement; it does not rewrite the operational facts.':
    [
      'La revisión financiera comienza después de la aprobación operativa. Finanzas debe confirmar la facturabilidad o el tratamiento del gasto antes de que un registro pase a facturación, reembolso o liquidación; no reescribe los hechos operativos.',
      'A revisão financeira começa após a aprovação operacional. Finanças deve confirmar a faturabilidade ou o tratamento da despesa antes que um registro avance para faturamento, reembolso ou liquidação; ela não reescreve os fatos operacionais.',
    ],
  Corrections: ['Correcciones', 'Correções'],
  'No records found': ['No se encontraron registros', 'Nenhum registro encontrado'],
  'Upload document': ['Subir documento', 'Enviar documento'],
  'Send the invitation email to this address?': [
    '¿Enviar el correo de invitación a esta dirección?',
    'Enviar o e-mail de convite para este endereço?',
  ],
  'Send the invoice PDF to this address?': [
    '¿Enviar el PDF de la factura a esta dirección?',
    'Enviar o PDF da fatura para este endereço?',
  ],
  'Choose an option': ['Elige una opción', 'Escolha uma opção'],
  'No, do not send email': ['No, no enviar correo', 'Não, não enviar e-mail'],
  'Yes, send this email': ['Sí, enviar este correo', 'Sim, enviar este e-mail'],
  'action.billing.invoiceEmail.declined': ['Correo no enviado', 'E-mail não enviado'],
  'Email not sent': ['Correo no enviado', 'E-mail não enviado'],

  'PLC report required': ['Informe de PLC obligatorio', 'Relatório de PLC obrigatório'],
  'PLC report': ['Informe de PLC', 'Relatório de PLC'],
  'action.closeout.draftPrepared': [
    'Borrador de cierre preparado.',
    'Rascunho de encerramento preparado.',
  ],
  'action.closeout.draftRefreshed': [
    'Borrador de cierre actualizado; revisa y confirma la nueva instantánea del cliente.',
    'Rascunho de encerramento atualizado; revise e confirme o novo instantâneo do cliente.',
  ],
  'action.closeout.clientSnapshotConfirmed': [
    'Instantánea exacta del cliente confirmada.',
    'Instantâneo exato do cliente confirmado.',
  ],
  'action.closeout.packagesFinalized': [
    'Paquetes de cierre finalizados.',
    'Pacotes de encerramento finalizados.',
  ],
  'action.closeout.reopened': ['Cierre reabierto.', 'Encerramento reaberto.'],
  'action.reports.periodFollowupRecorded': [
    'Seguimiento del período registrado.',
    'Acompanhamento do período registrado.',
  ],
  'action.success': ['Cambios guardados.', 'Alterações salvas.'],
  'PLC / TECHNICAL REPORT': ['PLC / INFORME TÉCNICO', 'PLC / RELATÓRIO TÉCNICO'],
  'PO / PROJECT BUDGET': [
    'ORDEN DE COMPRA / PRESUPUESTO DEL PROYECTO',
    'ORDEM DE COMPRA / ORÇAMENTO DO PROJETO',
  ],
  'action.billing.invoicePlanningDatesSaved': [
    'Fechas previstas de la factura guardadas.',
    'Datas previstas da fatura salvas.',
  ],
  'action.finance.compensationExpectedPaymentSaved': [
    'Fecha prevista de pago al trabajador guardada.',
    'Data prevista de pagamento ao trabalhador salva.',
  ],
  'action.finance.compensationPaymentRecorded': [
    'Pago real de compensación registrado.',
    'Pagamento real de remuneração registrado.',
  ],
  'action.finance.compensationPaymentReversed': [
    'Pago de compensación revertido con trazabilidad.',
    'Pagamento de remuneração revertido com rastreabilidade.',
  ],
  'action.finance.compensationPaymentReversalAlreadyRecorded': [
    'Esta reversión del pago al trabajador ya estaba registrada. Revisa los pagos a trabajadores para confirmarla.',
    'Este estorno do pagamento ao trabalhador já estava registrado. Revise os pagamentos aos trabalhadores para verificar o registro.',
  ],
  'action.validation.compensationPayment': [
    'Revisa los campos del pago real.',
    'Revise os campos do pagamento real.',
  ],
  'action.validation.compensationPaymentReversal': [
    'Revisa la fecha y el motivo de la reversión.',
    'Revise a data e o motivo da reversão.',
  ],
  'action.finance.expenseClassified': [
    'Clasificación comercial del gasto guardada.',
    'Classificação comercial da despesa salva.',
  ],
  'action.finance.expensePlanningDatesSaved': [
    'Fechas previstas del gasto guardadas.',
    'Datas previstas da despesa salvas.',
  ],
  'action.finance.projectCommercialPolicySaved': [
    'Política comercial del proyecto guardada.',
    'Política comercial do projeto salva.',
  ],
  'action.validation.compensationSettlementPlanning': [
    'Revisa la fecha prevista de pago al trabajador.',
    'Verifique a data prevista de pagamento ao trabalhador.',
  ],
  'action.validation.expenseCommercialClassification': [
    'Revisa los campos de clasificación comercial del gasto.',
    'Verifique os campos de classificação comercial da despesa.',
  ],
  'action.validation.expensePlanningDates': [
    'Revisa las fechas previstas del gasto.',
    'Verifique as datas previstas da despesa.',
  ],
  'action.validation.invoicePlanningDates': [
    'Revisa las fechas previstas de la factura.',
    'Verifique as datas previstas da fatura.',
  ],
  'action.validation.paymentReversal': [
    'Revisa los datos y el motivo de la anulación del pago.',
    'Verifique os dados e o motivo do estorno do pagamento.',
  ],
  'action.validation.projectCommercialPolicy': [
    'Revisa los campos de la política comercial del proyecto.',
    'Verifique os campos da política comercial do projeto.',
  ],
  'ACCOUNT MFA': ['MFA DE LA CUENTA', 'MFA DA CONTA'],
  'ACCOUNT SECURITY': ['SEGURIDAD DE LA CUENTA', 'SEGURANÇA DA CONTA'],
  'ACTIVITY INBOX · NOTIFICATION': [
    'BANDEJA DE ACTIVIDAD · NOTIFICACIÓN',
    'CAIXA DE ATIVIDADES · NOTIFICAÇÃO',
  ],
  'APPROVED COMPENSATION': ['REMUNERACIÓN APROBADA', 'REMUNERAÇÃO APROVADA'],
  'Activity inbox': ['Bandeja de actividad', 'Caixa de atividades'],
  'Notification unavailable': ['Notificación no disponible', 'Notificação indisponível'],
  'Adjustment amount': ['Importe del ajuste', 'Valor do ajuste'],
  'Administration notes': ['Notas de administración', 'Notas de administração'],
  'Already invoiced': ['Ya facturado', 'Já faturado'],
  'Artifact type': ['Tipo de archivo generado', 'Tipo de arquivo gerado'],
  'Assignment ID': ['ID de la asignación', 'ID da atribuição'],
  'Authenticator app': ['Aplicación de autenticación', 'Aplicativo autenticador'],
  'Authenticator code': ['Código de autenticación', 'Código do autenticador'],
  'Budget type': ['Tipo de presupuesto', 'Tipo de orçamento'],
  'CONTRIBUTION MARGIN': ['MARGEN DE CONTRIBUCIÓN', 'MARGEM DE CONTRIBUIÇÃO'],
  'Client labor rate': [
    'Tarifa de mano de obra para el cliente',
    'Tarifa de mão de obra para o cliente',
  ],
  'Client payment': ['Pago del cliente', 'Pagamento do cliente'],
  'Close navigation': ['Cerrar navegación', 'Fechar navegação'],
  'Company card': ['Tarjeta de empresa', 'Cartão da empresa'],
  'Company direct': ['Pago directo de la empresa', 'Pagamento direto da empresa'],
  'DIRECT LABOR COST': ['COSTE DIRECTO DE MANO DE OBRA', 'CUSTO DIRETO DE MÃO DE OBRA'],
  'DRAFT INVOICE': ['FACTURA EN BORRADOR', 'RASCUNHO DE FATURA'],
  'Direct cost': ['Coste directo', 'Custo direto'],
  'EXPECTED DAY': ['JORNADA PREVISTA', 'JORNADA PREVISTA'],
  'EXPENSE · SOURCE RECORD': ['GASTO · REGISTRO DE ORIGEN', 'DESPESA · REGISTRO DE ORIGEM'],
  'Edit draft': ['Editar borrador', 'Editar rascunho'],
  'Enter a recovery code': [
    'Introduce un código de recuperación',
    'Digite um código de recuperação',
  ],
  'Enter your password': ['Introduce tu contraseña', 'Digite sua senha'],
  'FORECAST ETC': ['PREVISIÓN DEL COSTE RESTANTE', 'PREVISÃO DO CUSTO RESTANTE'],
  'Fixed project amount': ['Importe fijo del proyecto', 'Valor fixo do projeto'],
  'Internal loaded cost': ['Coste interno con cargas', 'Custo interno com encargos'],
  'Labor cost': ['Coste de mano de obra', 'Custo de mão de obra'],
  'Loaded cost': ['Coste con cargas', 'Custo com encargos'],
  'OPEN PROJECT →': ['ABRIR PROYECTO →', 'ABRIR PROJETO →'],
  'Open / not closed': ['Abierto / sin cerrar', 'Aberto / não encerrado'],
  'Open Accounting Pack': ['Abrir paquete contable', 'Abrir pacote contábil'],
  'Open private receipt': ['Abrir recibo privado', 'Abrir comprovante privado'],
  'Open project': ['Abrir proyecto', 'Abrir projeto'],
  'Open record →': ['Abrir registro →', 'Abrir registro →'],
  'Open source record': ['Abrir registro de origen', 'Abrir registro de origem'],
  'Open target': ['Abrir destino', 'Abrir destino'],
  'Open week': ['Abrir semana', 'Abrir semana'],
  'PLANNED HOURS': ['HORAS PLANIFICADAS', 'HORAS PLANEJADAS'],
  'Percentage compensation': ['Remuneración porcentual', 'Remuneração percentual'],
  'Primary contact': ['Contacto principal', 'Contato principal'],
  'Primary navigation': ['Navegación principal', 'Navegação principal'],
  'Profile & security': ['Perfil y seguridad', 'Perfil e segurança'],
  'Project Administration': ['Administración del proyecto', 'Administração do projeto'],
  'Project number': ['Número del proyecto', 'Número do projeto'],
  'RECORDED HOURS': ['HORAS REGISTRADAS', 'HORAS REGISTRADAS'],
  'Receipt required': ['Recibo obligatorio', 'Comprovante obrigatório'],
  'Recovery code': ['Código de recuperación', 'Código de recuperação'],
  'Registered private receipt': ['Recibo privado registrado', 'Comprovante privado registrado'],
  'Rule type': ['Tipo de regla', 'Tipo de regra'],
  'SOURCE RECORD': ['REGISTRO DE ORIGEN', 'REGISTRO DE ORIGEM'],
  'Save PLC report': ['Guardar informe de PLC', 'Salvar relatório de PLC'],
  'Save client rate': ['Guardar tarifa del cliente', 'Salvar tarifa do cliente'],
  'Save compensation rule': ['Guardar regla de remuneración', 'Salvar regra de remuneração'],
  'Save internal cost': ['Guardar coste interno', 'Salvar custo interno'],
  'Secure company access.': ['Acceso seguro a la empresa.', 'Acesso seguro à empresa.'],
  'Source ID': ['ID del origen', 'ID da origem'],
  'System type': ['Tipo de sistema', 'Tipo de sistema'],
  'Tax profile': ['Perfil fiscal', 'Perfil fiscal'],
  'Technical / PLC records': ['Registros técnicos / de PLC', 'Registros técnicos / de PLC'],
  'Technical reporting required': ['Informe técnico obligatorio', 'Relatório técnico obrigatório'],
  'Toggle navigation': ['Mostrar u ocultar navegación', 'Mostrar ou ocultar navegação'],
  'Travel / expense': ['Viajes / gastos', 'Viagens / despesas'],
  'Update Client': ['Actualizar cliente', 'Atualizar cliente'],
  'Update Tax Profile': ['Actualizar perfil fiscal', 'Atualizar perfil fiscal'],
  'Update assignment': ['Actualizar asignación', 'Atualizar atribuição'],
  'Use a recovery code': ['Usar un código de recuperación', 'Usar um código de recuperação'],
  'Use authenticator code': ['Usar código de autenticación', 'Usar código do autenticador'],
  'Validation result': ['Resultado de la validación', 'Resultado da validação'],
  'WEEKLY TIMESHEET': ['REGISTRO SEMANAL DE HORAS', 'REGISTRO SEMANAL DE HORAS'],
  'Weekly close enabled': ['Cierre semanal activado', 'Fechamento semanal ativado'],
  'Weekly close required': ['Cierre semanal obligatorio', 'Fechamento semanal obrigatório'],
  'Worker compensation': ['Remuneración del trabajador', 'Remuneração do trabalhador'],
  'Workspace activity': ['Actividad del espacio de trabajo', 'Atividade do espaço de trabalho'],
  'Delete Skill': ['Eliminar competencia', 'Excluir competência'],
  'open assignment': ['abrir asignación', 'abrir atribuição'],
  'workspace access': ['acceso al espacio de trabajo', 'acesso ao espaço de trabalho'],
  'Actual recorded': ['Horas reales registradas', 'Horas trabalhadas registradas'],
  'Customer period report': [
    'Informe del período para el cliente',
    'Relatório do período para o cliente',
  ],
  'Customer report': ['Informe del cliente', 'Relatório do cliente'],
  'Technical reference': ['Referencia técnica', 'Referência técnica'],
  'System reference': ['Referencia del sistema', 'Referência do sistema'],
  'Backup reference': ['Referencia de copia de seguridad', 'Referência de cópia de segurança'],
  'Approved customer document': ['Documento del cliente aprobado', 'Documento do cliente aprovado'],
  'Customer private': ['Privado del cliente', 'Privado do cliente'],
  Operational: ['Operativo', 'Operacional'],
  Private: ['Privado', 'Privado'],
  'Project closeout': ['Cierre del proyecto', 'Encerramento do projeto'],
  Required: ['Obligatorio', 'Obrigatório'],
  'Employee portal': ['Portal del trabajador', 'Portal do trabalhador'],
  'J&A Automation portal': ['Portal de J&A Automation', 'Portal da J&A Automation'],
  'first.last': ['nombre.apellido', 'nome.sobrenome'],
  'For example: BBS Mexico': ['Por ejemplo: BBS México', 'Por exemplo: BBS México'],
  'minor units': ['unidades menores', 'unidades menores'],
  'Delivery uncertain; check mail server before retrying': [
    'Entrega incierta; comprueba el servidor de correo antes de reintentar',
    'Entrega incerta; verifique o servidor de e-mail antes de tentar novamente',
  ],
  'action.billing.invoiceEmail.uncertain': [
    'Entrega incierta; comprueba el servidor de correo antes de reintentar. No hay reintento automático.',
    'Entrega incerta; verifique o servidor de e-mail antes de tentar novamente. Não haverá nova tentativa automática.',
  ],
  'Email sending': ['Enviando correo', 'Enviando e-mail'],
  'action.billing.invoiceEmail.sending': ['El envío está en curso.', 'O envio está em andamento.'],
  'Invoice recipient email': [
    'Correo del destinatario de la factura',
    'E-mail do destinatário da fatura',
  ],
  'Send by email': ['Enviar por correo', 'Enviar por e-mail'],
  'Send the issued PDF by email. Queued is not sent; SMTP acceptance does not confirm inbox delivery.':
    [
      'Envía el PDF emitido por correo. En cola no significa enviado; la aceptación SMTP no confirma la entrega en la bandeja de entrada.',
      'Envie o PDF emitido por e-mail. Na fila não significa enviado; a aceitação SMTP não confirma a entrega na caixa de entrada.',
    ],
  'Accepted by SMTP server': ['Aceptado por el servidor SMTP', 'Aceito pelo servidor SMTP'],
  'Email failed; administrator action required': [
    'Error de correo; requiere intervención del administrador',
    'Falha no e-mail; requer ação do administrador',
  ],
  'Email delivery error; automatic retry pending': [
    'Error de envío; reintento automático pendiente',
    'Erro no envio; nova tentativa automática pendente',
  ],
  'Email queued': ['Correo en cola', 'E-mail na fila'],
  'Mark sent records a manual delivery only. It does not send an email.': [
    'Marcar enviada registra únicamente una entrega manual. No envía ningún correo.',
    'Marcar enviada registra apenas uma entrega manual. Não envia nenhum e-mail.',
  ],
  'action.billing.invoiceEmail.queued': [
    'Correo en cola. Todavía no se ha enviado.',
    'E-mail na fila. Ainda não foi enviado.',
  ],
  'action.billing.invoiceEmail.accepted': [
    'El servidor SMTP aceptó el correo. No confirma entrega en la bandeja de entrada.',
    'O servidor SMTP aceitou o e-mail. Não confirma entrega na caixa de entrada.',
  ],
  'action.billing.invoiceEmail.failed': [
    'El envío falló y requiere intervención del administrador.',
    'O envio falhou e requer ação do administrador.',
  ],
  'action.billing.invoiceEmail.retrying': [
    'Error de envío. El sistema reintentará automáticamente.',
    'Erro no envio. O sistema tentará novamente automaticamente.',
  ],
  'Document access': ['Acceso al documento', 'Acesso ao documento'],
  'Project document': ['Documento del proyecto', 'Documento do projeto'],
  'Finance, Owner and Auditor only': [
    'Solo Finanzas, Propietario y Auditor',
    'Somente Financeiro, Proprietário e Auditor',
  ],
  'Access role': ['Rol de acceso', 'Função de acesso'],
  'Choose the email and role. The invited person sets their own name and password securely.': [
    'Elige el correo y el rol. La persona invitada configura su nombre y contraseña de forma segura.',
    'Escolha o e-mail e a função. A pessoa convidada configura o próprio nome e senha com segurança.',
  ],
  Copied: ['Copiado', 'Copiado'],
  'Copy activation link': ['Copiar enlace de activación', 'Copiar link de ativação'],
  'Copy this private activation link and send it to the invited person.': [
    'Copia este enlace privado de activación y envíaselo a la persona invitada.',
    'Copie este link privado de ativação e envie-o à pessoa convidada.',
  ],
  'Create invitation': ['Crear invitación', 'Criar convite'],
  'Create user': ['Crear usuario', 'Criar usuário'],
  'Create user access': ['Crear acceso de usuario', 'Criar acesso de usuário'],
  'Email / company alias': ['Correo / alias corporativo', 'E-mail / alias corporativo'],
  'Invitation expires': ['Caducidad de la invitación', 'Validade do convite'],
  'Invitation ready': ['Invitación preparada', 'Convite pronto'],
  'SECURE USER PROVISIONING': ['ALTA SEGURA DE USUARIOS', 'PROVISIONAMENTO SEGURO DE USUÁRIOS'],
  'Send the link to the invited person through a trusted channel.': [
    'Envía el enlace a la persona invitada mediante un canal de confianza.',
    'Envie o link à pessoa convidada por um canal confiável.',
  ],
  'The portal creates a single-use activation link.': [
    'El portal crea un enlace de activación de un solo uso.',
    'O portal cria um link de ativação de uso único.',
  ],
  'They choose their name and password before the account becomes active.': [
    'La persona elige su nombre y contraseña antes de que la cuenta se active.',
    'A pessoa escolhe o nome e a senha antes que a conta seja ativada.',
  ],
  'What happens next': ['Qué ocurre después', 'O que acontece depois'],
  day: ['día', 'dia'],
  days: ['días', 'dias'],
  'active projects': ['proyectos activos', 'projetos ativos'],
  Address: ['Dirección', 'Endereço'],
  'AUTHORIZED DIRECTORY': ['DIRECTORIO AUTORIZADO', 'DIRETÓRIO AUTORIZADO'],
  'Active specialists, availability and project assignments.': [
    'Especialistas activos, disponibilidad y asignaciones de proyectos.',
    'Especialistas ativos, disponibilidade e atribuições de projetos.',
  ],
  Assignment: ['Asignación', 'Atribuição'],
  Assignments: ['Asignaciones', 'Atribuições'],
  available: ['disponible', 'disponível'],
  'Authorized client contacts, sites and project context.': [
    'Contactos autorizados del cliente, plantas y contexto de proyecto.',
    'Contatos autorizados do cliente, locais e contexto do projeto.',
  ],
  'Authorized project': ['Proyecto autorizado', 'Projeto autorizado'],
  'Company, contact, phone or site': [
    'Empresa, contacto, teléfono o planta',
    'Empresa, contato, telefone ou local',
  ],
  'Commercial model & owners': [
    'Modelo comercial y responsables',
    'Modelo comercial e responsáveis',
  ],
  'COMMERCIAL OWNERSHIP': ['RESPONSABILIDAD COMERCIAL', 'RESPONSABILIDADE COMERCIAL'],
  Contacts: ['Contactos', 'Contatos'],
  'Project management actions': ['Acciones de gestión de proyectos', 'Ações de gestão de projetos'],
  'Choose one action. The portal will show only the fields needed for that task.': [
    'Elige una acción. El portal mostrará solo los campos necesarios para esa tarea.',
    'Escolha uma ação. O portal mostrará apenas os campos necessários para essa tarefa.',
  ],
  'Account status': ['Estado de la cuenta', 'Status da conta'],
  'Delete this contact?': ['¿Eliminar este contacto?', 'Excluir este contato?'],
  'Edit profile': ['Editar perfil', 'Editar perfil'],
  'Edit team member': ['Editar miembro del equipo', 'Editar membro da equipe'],
  'Remove access': ['Retirar acceso', 'Remover acesso'],
  'Restore access': ['Restaurar acceso', 'Restaurar acesso'],
  'This future assignment will be cancelled before it starts.': [
    'Esta asignación futura se cancelará antes de que comience.',
    'Esta alocação futura será cancelada antes de começar.',
  ],
  'Leave the end date blank to remove access today, or choose an earlier date within the assignment.':
    [
      'Deja la fecha de fin en blanco para retirar el acceso hoy, o elige una fecha anterior dentro de la asignación.',
      'Deixe a data de término em branco para remover o acesso hoje, ou escolha uma data anterior dentro da alocação.',
    ],
  'Restore this team member access?': [
    '¿Restaurar el acceso de este miembro del equipo?',
    'Restaurar o acesso deste membro da equipe?',
  ],
  'Remove this team member access?': [
    '¿Retirar el acceso de este miembro del equipo?',
    'Remover o acesso deste membro da equipe?',
  ],
  'Dismiss notification': ['Cerrar notificación', 'Fechar notificação'],
  'Filter by category': ['Filtrar por categoría', 'Filtrar por categoria'],
  Filter: ['Filtrar', 'Filtrar'],
  'Access profile': ['Perfil de acceso', 'Perfil de acesso'],
  'Publish a planned shift for an assigned worker. Planning does not create actual time entries; the worker records the work performed separately.':
    [
      'Publica un turno previsto para un trabajador asignado. La planificación no crea horas reales; el trabajador registra por separado el trabajo realizado.',
      'Publique um turno previsto para um trabalhador alocado. O planejamento não cria horas reais; o trabalhador registra separadamente o trabalho realizado.',
    ],
  'Filter clients': ['Filtrar clientes', 'Filtrar clientes'],
  'Identification & client': ['Identificación y cliente', 'Identificação e cliente'],
  'Include inactive specialists': [
    'Incluir especialistas inactivos',
    'Incluir especialistas inativos',
  ],
  'Keep the authorized client and project references clear and traceable.': [
    'Mantén claras y trazables las referencias autorizadas de cliente y proyecto.',
    'Mantenha claras e rastreáveis as referências autorizadas de cliente e projeto.',
  ],
  'LOCATION & PLANNING': ['UBICACIÓN Y PLANIFICACIÓN', 'LOCALIZAÇÃO E PLANEJAMENTO'],
  'Location & planning': ['Ubicación y planificación', 'Localização e planejamento'],
  'Name, role or project': ['Nombre, rol o proyecto', 'Nome, função ou projeto'],
  'No active specialists found.': [
    'No se encontraron especialistas activos.',
    'Nenhum especialista ativo encontrado.',
  ],
  'No issued invoices are available in this ledger for your access scope.': [
    'No hay facturas emitidas disponibles en este libro dentro de tu ámbito de acceso.',
    'Não há faturas emitidas disponíveis neste livro no seu âmbito de acesso.',
  ],
  'Issued invoices appear here with their costs and collection history.': [
    'Las facturas emitidas aparecen aquí con sus costes e historial de cobros.',
    'As faturas emitidas aparecem aqui com seus custos e histórico de recebimentos.',
  ],
  'No ledger rows match the current filters.': [
    'Ninguna fila del libro coincide con los filtros actuales.',
    'Nenhuma linha do livro corresponde aos filtros atuais.',
  ],
  'No specialists are available in your access scope.': [
    'No hay especialistas disponibles dentro de tu ámbito de acceso.',
    'Não há especialistas disponíveis no seu âmbito de acesso.',
  ],
  'No associated projects recorded.': [
    'No hay proyectos asociados registrados.',
    'Nenhum projeto associado registrado.',
  ],
  'No authorized clients found.': [
    'No se encontraron clientes autorizados.',
    'Nenhum cliente autorizado encontrado.',
  ],
  'No contacts recorded.': ['No hay contactos registrados.', 'Nenhum contato registrado.'],
  'No expenses match this category.': [
    'No hay gastos para esta categoría.',
    'Nenhuma despesa corresponde a esta categoria.',
  ],
  'No project assignments recorded.': [
    'No hay asignaciones de proyecto registradas.',
    'Nenhuma atribuição de projeto registrada.',
  ],
  'Not provided': ['No proporcionado', 'Não informado'],
  'OPERATIONAL DIRECTORY': ['DIRECTORIO OPERATIVO', 'DIRETÓRIO OPERACIONAL'],
  'Planned hours': ['Horas planificadas', 'Horas planejadas'],
  'Project assignments': ['Asignaciones de proyecto', 'Atribuições de projeto'],
  'PROJECT IDENTITY': ['IDENTIDAD DEL PROYECTO', 'IDENTIDADE DO PROJETO'],
  'Projects and sites': ['Proyectos y plantas', 'Projetos e locais'],
  'Review the commercial model, limits and accountable owner.': [
    'Revisa el modelo comercial, los límites y el responsable.',
    'Revise o modelo comercial, os limites e o responsável.',
  ],
  'Search clients': ['Buscar clientes', 'Pesquisar clientes'],
  'Search team': ['Buscar equipo', 'Pesquisar equipe'],
  'Sites / plants': ['Plantas / sitios', 'Locais / plantas'],
  Specialist: ['Especialista', 'Especialista'],
  'Status unavailable': ['Estado no disponible', 'Status indisponível'],
  'Unnamed contact': ['Contacto sin nombre', 'Contato sem nome'],
  'Unnamed specialist': ['Especialista sin nombre', 'Especialista sem nome'],
  'No email': ['Sin correo electrónico', 'Sem e-mail'],
  'Set the operating site, dates and planning assumptions.': [
    'Define la planta operativa, las fechas y las premisas de planificación.',
    'Defina o local operacional, as datas e as premissas de planejamento.',
  ],
  'Run every project with confidence.': [
    'Gestiona cada proyecto con confianza.',
    'Gerencie cada projeto com confiança.',
  ],
  Other: ['Otro', 'Outro'],
  Failed: ['Con errores', 'Com falha'],
  'Failed report': ['Informe con errores', 'Relatório com falha'],
  'Report failed': ['Informe con errores', 'Relatório com falha'],
  'No time economics are available for this project.': [
    'No hay datos económicos del tiempo disponibles para este proyecto.',
    'Não há dados econômicos do tempo disponíveis para este projeto.',
  ],
  'No time economics are available in this period.': [
    'No hay datos económicos del tiempo disponibles en este período.',
    'Não há dados econômicos do tempo disponíveis neste período.',
  ],
  'No time economics in this period.': [
    'No hay datos económicos del tiempo en este período.',
    'Não há dados econômicos do tempo neste período.',
  ],
  'Client user': ['Usuario del cliente', 'Usuário do cliente'],
  'Account Status': ['Estado de la cuenta', 'Status da conta'],
  'Account options': ['Opciones de la cuenta', 'Opções da conta'],
  'Accounting Pack': ['Paquete contable', 'Pacote contábil'],
  'Accounting Pack artifacts': ['Artefactos del paquete contable', 'Artefatos do pacote contábil'],
  'Accounting Pack register': ['Registro de paquetes contables', 'Registro de pacotes contábeis'],
  'Accounting Pack report language': [
    'Idioma del informe del paquete contable',
    'Idioma do relatório do pacote contábil',
  ],
  'Add skill': ['Añadir competencia', 'Adicionar competência'],
  'Add Skill': ['Añadir competencia', 'Adicionar competência'],
  'All assigned workers': ['Todos los trabajadores asignados', 'Todos os colaboradores atribuídos'],
  'All-in': ['Todo incluido', 'Tudo incluído'],
  'All-in and reimbursable combined': [
    'Todo incluido y reembolsable combinados',
    'Tudo incluído e reembolsável combinados',
  ],
  'Approved actual time': ['Horas reales aprobadas', 'Horas trabalhadas aprovadas'],
  'Approved estimate': ['Estimación aprobada', 'Estimativa aprovada'],
  'Approved hours': ['Horas aprobadas', 'Horas aprovadas'],
  'Approved unbilled WIP': [
    'Trabajo en curso aprobado no facturado',
    'Trabalho em andamento aprovado não faturado',
  ],
  'Assign skill': ['Asignar competencia', 'Atribuir competência'],
  'Assigned workforce': ['Personal asignado', 'Equipe atribuída'],
  Availability: ['Disponibilidad', 'Disponibilidade'],
  Available: ['Disponible', 'Disponível'],
  Basis: ['Base', 'Base'],
  Billable: ['Facturable', 'Faturável'],
  'Billable hours': ['Horas facturables', 'Horas faturáveis'],
  'Billing address': ['Dirección de facturación', 'Endereço de faturamento'],
  'Billing rules': ['Reglas de facturación', 'Regras de faturamento'],
  'Billing stream': ['Flujo de facturación', 'Fluxo de faturamento'],
  Blockers: ['Bloqueos', 'Bloqueios'],
  Break: ['Pausa', 'Intervalo'],
  'Build draft': ['Crear borrador', 'Criar rascunho'],
  'By category': ['Por categoría', 'Por categoria'],
  'By day': ['Por día', 'Por dia'],
  'By worker': ['Por trabajador', 'Por colaborador'],
  Cadence: ['Cadencia', 'Periodicidade'],
  Cancel: ['Cancelar', 'Cancelar'],
  Categories: ['Categorías', 'Categorias'],
  Category: ['Categoría', 'Categoria'],
  Change: ['Cambio', 'Alteração'],
  'Change history': ['Historial de cambios', 'Histórico de alterações'],
  'Change summary': ['Resumen del cambio', 'Resumo da alteração'],
  'Changed fields': ['Campos modificados', 'Campos alterados'],
  'Clear filter': ['Borrar filtro', 'Limpar filtro'],
  'Client / project': ['Cliente / proyecto', 'Cliente / projeto'],
  'Client contacts': ['Contactos del cliente', 'Contatos do cliente'],
  'Client decisions': ['Decisiones del cliente', 'Decisões do cliente'],
  'Client revenue': ['Ingresos del cliente', 'Receita do cliente'],
  'Commercial milestones': ['Hitos comerciales', 'Marcos comerciais'],
  'Commercial model': ['Modelo comercial', 'Modelo comercial'],
  Commissioning: ['Puesta en marcha', 'Comissionamento'],
  Complete: ['Completo', 'Concluído'],
  Configuration: ['Configuración', 'Configuração'],
  Contact: ['Contacto', 'Contato'],
  'Create adjustment': ['Crear ajuste', 'Criar ajuste'],
  'Create Invitation': ['Crear invitación', 'Criar convite'],
  'Create Milestone': ['Crear hito', 'Criar marco'],
  'Customer contact': ['Contacto del cliente', 'Contato do cliente'],
  Daily: ['Diario', 'Diário'],
  'Daily guarantee coverage': ['Cobertura de garantía diaria', 'Cobertura da garantia diária'],
  'Daily reports': ['Informes diarios', 'Relatórios diários'],
  'Daily report': ['Informe diario', 'Relatório diário'],
  'Related reports': ['Informes relacionados', 'Relatórios relacionados'],
  'No related reports yet.': [
    'Todavía no hay informes relacionados.',
    'Ainda não há relatórios relacionados.',
  ],
  'View project reports': ['Ver informes del proyecto', 'Ver relatórios do projeto'],
  'Technical report': ['Informe técnico', 'Relatório técnico'],
  Debit: ['Débito', 'Débito'],
  Delete: ['Eliminar', 'Excluir'],
  'Delete contact': ['Eliminar contacto', 'Excluir contato'],
  'Delete report': ['Eliminar informe', 'Excluir relatório'],
  'Delete skill': ['Eliminar competencia', 'Excluir competência'],
  Detail: ['Detalle', 'Detalhe'],
  'Device name': ['Nombre del dispositivo', 'Nome do dispositivo'],
  Difference: ['Diferencia', 'Diferença'],
  'Disable MFA': ['Desactivar MFA', 'Desativar MFA'],
  Document: ['Documento', 'Documento'],
  Download: ['Descargar', 'Baixar'],
  'Draft saved at': ['Borrador guardado a las', 'Rascunho salvo em'],
  'Due on': ['Vencimiento', 'Vencimento'],
  'Edit billing rule': ['Editar regla de facturación', 'Editar regra de faturamento'],
  'Edit contact': ['Editar contacto', 'Editar contato'],
  'Edit Profile': ['Editar perfil', 'Editar perfil'],
  'Enable MFA': ['Activar MFA', 'Ativar MFA'],
  Enabled: ['Activado', 'Ativado'],
  End: ['Fin', 'Fim'],
  Ends: ['Termina', 'Termina'],
  Equipment: ['Equipamiento', 'Equipamento'],
  'Estimate from approved and pending records': [
    'Estimación a partir de registros aprobados y pendientes',
    'Estimativa a partir de registros aprovados e pendentes',
  ],
  'Expected minutes': ['Minutos previstos', 'Minutos esperados'],
  'Expected Working Schedule': ['Horario de trabajo previsto', 'Horário de trabalho esperado'],
  'Expense economics': ['Datos económicos de gastos', 'Dados econômicos de despesas'],
  'Expense CSV': ['CSV de gastos', 'CSV de despesas'],
  'Expense treatment': ['Tratamiento del gasto', 'Tratamento da despesa'],
  'Expenses included': ['Gastos incluidos', 'Despesas incluídas'],
  'Field & PLC reports': ['Informes de campo y PLC', 'Relatórios de campo e PLC'],
  File: ['Archivo', 'Arquivo'],
  Finalize: ['Finalizar', 'Finalizar'],
  'Finalize compensation': ['Finalizar compensación', 'Finalizar remuneração'],
  'Finance approve': ['Aprobación financiera', 'Aprovação financeira'],
  From: ['Desde', 'De'],
  Fuel: ['Combustible', 'Combustível'],
  'Full name': ['Nombre completo', 'Nome completo'],
  Grouping: ['Agrupación', 'Agrupamento'],
  Hotel: ['Alojamiento (hotel)', 'Hospedagem (hotel)'],
  Hours: ['Horas', 'Horas'],
  'Inspect worker': ['Inspeccionar trabajador', 'Inspecionar colaborador'],
  'Invite new worker': ['Invitar a un trabajador', 'Convidar colaborador'],
  'Invoice numbering policy': [
    'Política de numeración de facturas',
    'Política de numeração de faturas',
  ],
  'Invoice CSV': ['CSV de facturas', 'CSV de faturas'],
  'Invoice report language': ['Idioma del informe de factura', 'Idioma do relatório da fatura'],
  'Invoice template': ['Plantilla de factura', 'Modelo de fatura'],
  'Joined At': ['Fecha de incorporación', 'Data de entrada'],
  'Keep current': ['Mantener actual', 'Manter atual'],
  'Loaded labor cost': ['Coste laboral cargado', 'Custo de mão de obra carregado'],
  'Manage worker': ['Gestionar trabajador', 'Gerenciar colaborador'],
  'Manage worker availability': [
    'Gestionar disponibilidad del trabajador',
    'Gerenciar disponibilidade do colaborador',
  ],
  'Manage worker profiles': [
    'Gestionar perfiles de trabajadores',
    'Gerenciar perfis de colaboradores',
  ],
  'Manage worker skills': [
    'Gestionar competencias de trabajadores',
    'Gerenciar competências de colaboradores',
  ],
  'Mark as read': ['Marcar como leído', 'Marcar como lido'],
  'Mark reimbursed': ['Marcar como reembolsado', 'Marcar como reembolsado'],
  'Mark sent': ['Marcar como enviado', 'Marcar como enviado'],
  Milestone: ['Hito', 'Marco'],
  'Milestones awaiting approval': ['Hitos pendientes de aprobación', 'Marcos aguardando aprovação'],
  'Minor-unit amount': ['Importe en unidades menores', 'Valor em unidades menores'],
  'Mobile navigation': ['Navegación móvil', 'Navegação móvel'],
  Monthly: ['Mensual', 'Mensal'],
  'New Invoice Numbering Policy': [
    'Nueva política de numeración de facturas',
    'Nova política de numeração de faturas',
  ],
  'New Legal Entity': ['Nueva entidad jurídica', 'Nova entidade legal'],
  'New Skill': ['Nueva competencia', 'Nova competência'],
  'New Tax Profile': ['Nuevo perfil fiscal', 'Novo perfil fiscal'],
  'Next steps': ['Próximos pasos', 'Próximos passos'],
  'No approved worker economics are available.': [
    'No hay datos económicos aprobados del trabajador.',
    'Não há dados econômicos aprovados do colaborador.',
  ],
  'No billing stream is configured for this project. Configure one in Billing before creating an invoice draft.':
    [
      'No hay ningún flujo de facturación configurado para este proyecto. Configura uno en Facturación antes de crear un borrador de factura.',
      'Nenhum fluxo de faturamento está configurado para este projeto. Configure um em Faturamento antes de criar um rascunho de fatura.',
    ],
  'No calculated commercial lines.': [
    'No hay líneas comerciales calculadas.',
    'Não há linhas comerciais calculadas.',
  ],
  'No daily reports in this period.': [
    'No hay informes diarios en este período.',
    'Não há relatórios diários neste período.',
  ],
  'No expenses in this period.': [
    'No hay gastos en este período.',
    'Não há despesas neste período.',
  ],
  'No finance projects are available.': [
    'No hay proyectos financieros disponibles.',
    'Não há projetos financeiros disponíveis.',
  ],
  'No invoice drafts.': ['No hay borradores de facturas.', 'Não há rascunhos de faturas.'],
  'No milestones configured.': ['No hay hitos configurados.', 'Nenhum marco está configurado.'],
  'No private documents are available in your access scope.': [
    'No hay documentos privados disponibles en tu ámbito de acceso.',
    'Não há documentos privados disponíveis no seu escopo de acesso.',
  ],
  'No technical records in this period.': [
    'No hay registros técnicos en este período.',
    'Não há registros técnicos neste período.',
  ],
  'No time entries in this period.': [
    'No hay registros de horas en este período.',
    'Não há registros de horas neste período.',
  ],
  'Not approved': ['No aprobado', 'Não aprovado'],
  'Not configured': ['No configurado', 'Não configurado'],
  'Not submitted': ['No enviado', 'Não enviado'],
  Notification: ['Notificación', 'Notificação'],
  Offboard: ['Dar de baja', 'Desativar acesso'],
  'One-time recovery codes': [
    'Códigos de recuperación de un solo uso',
    'Códigos de recuperação de uso único',
  ],
  Outstanding: ['Pendiente de cobro', 'Em aberto'],
  Overtime: ['Horas extra', 'Hora extra'],
  'Overtime method': ['Método de horas extra', 'Método de hora extra'],
  'Owner / Admin': ['Propietario / administrador', 'Proprietário / administrador'],
  'Owner / finance': ['Propietario / finanzas', 'Proprietário / finanças'],
  'Owner access': ['Acceso del propietario', 'Acesso do proprietário'],
  'Payment amount': ['Importe del pago', 'Valor do pagamento'],
  'Payment reference': ['Referencia del pago', 'Referência do pagamento'],
  Pending: ['Pendiente', 'Pendente'],
  'Pending actual time': ['Horas reales pendientes', 'Horas trabalhadas pendentes'],
  'Pending estimate': ['Estimación pendiente', 'Estimativa pendente'],
  'Pending pay:': ['Pago pendiente:', 'Pagamento pendente:'],
  'Percentage rule active': ['Regla porcentual activa', 'Regra percentual ativa'],
  Period: ['Período', 'Período'],
  'Period report': ['Informe de período', 'Relatório de período'],
  'Planning basis available': [
    'Base de planificación disponible',
    'Base de planejamento disponível',
  ],
  Planned: ['Planificado', 'Planejado'],
  'Planned end': ['Fin planificado', 'Fim planejado'],
  'Planning target only; it never creates time.': [
    'Solo es un objetivo de planificación; nunca crea tiempo.',
    'É apenas uma meta de planejamento; nunca cria tempo.',
  ],
  'Portfolio views': ['Vistas de cartera', 'Visões do portfólio'],
  Preview: ['Vista previa', 'Pré-visualização'],
  'Print preview': ['Vista previa de impresión', 'Pré-visualização de impressão'],
  'Private project documents': [
    'Documentos privados del proyecto',
    'Documentos privados do projeto',
  ],
  'Registered documents are retained as evidence. Upload a corrected file as a new document; the original stays available in the audit history.':
    [
      'Los documentos registrados se conservan como prueba. Sube el archivo corregido como documento nuevo; el original seguirá disponible en el historial de auditoría.',
      'Os documentos registrados são conservados como prova. Envie o arquivo corrigido como novo documento; o original continuará disponível no histórico de auditoria.',
    ],
  Processing: ['Procesando', 'Processando'],
  Proficiency: ['Competencia', 'Proficiência'],
  'Proficiency (1-5)': ['Competencia (1-5)', 'Proficiência (1-5)'],
  'Proficiency (1–5)': ['Competencia (1–5)', 'Proficiência (1–5)'],
  'Project manager': ['Responsable del proyecto', 'Gerente do projeto'],
  'Projects included': ['Proyectos incluidos', 'Projetos incluídos'],
  'Publish assignment': ['Publicar asignación', 'Publicar atribuição'],
  'Published schedule': ['Calendario publicado', 'Cronograma publicado'],
  Quantity: ['Cantidad', 'Quantidade'],
  'Rate review': ['Revisión de tarifa', 'Revisão de tarifa'],
  'Rate rule active': ['Regla de tarifa activa', 'Regra de tarifa ativa'],
  Ready: ['Listo', 'Pronto'],
  Receipt: ['Recibo', 'Recibo'],
  'Record date': ['Fecha del registro', 'Data do registro'],
  'Record payment': ['Registrar pago', 'Registrar pagamento'],
  'Records requiring review': ['Registros que requieren revisión', 'Registros que exigem revisão'],
  'Recover draft': ['Recuperar borrador', 'Recuperar rascunho'],
  'Register passkey': ['Registrar clave de acceso', 'Registrar chave de acesso'],
  'Remove assignment': ['Quitar asignación', 'Remover atribuição'],
  'Remove skill': ['Quitar competencia', 'Remover competência'],
  'Remove Worker Skill': [
    'Quitar competencia del trabajador',
    'Remover competência do colaborador',
  ],
  'Rental car': ['Coche de alquiler', 'Carro alugado'],
  'Report navigation': ['Navegación de informes', 'Navegação de relatórios'],
  'Report register': ['Registro de informes', 'Registro de relatórios'],
  'Report summary': ['Resumen del informe', 'Resumo do relatório'],
  'Required change': ['Cambio requerido', 'Alteração obrigatória'],
  'Required skill': ['Competencia requerida', 'Competência obrigatória'],
  Return: ['Volver', 'Voltar'],
  'Revenue attributed': ['Ingresos atribuidos', 'Receita atribuída'],
  'Revenue candidate': ['Candidato a ingresos', 'Candidato a receita'],
  'Review required': ['Revisión requerida', 'Revisão necessária'],
  'Safety impact': ['Impacto en la seguridad', 'Impacto na segurança'],
  'Safety-related': ['Relacionado con la seguridad', 'Relacionado à segurança'],
  'Save billing rule': ['Guardar regla de facturación', 'Salvar regra de faturamento'],
  'Save billing stream': ['Guardar flujo de facturación', 'Salvar fluxo de faturamento'],
  'Save contact': ['Guardar contacto', 'Salvar contato'],
  'Save legal entity': ['Guardar entidad jurídica', 'Salvar entidade legal'],
  'Save milestone': ['Guardar hito', 'Salvar marco'],
  'Save numbering policy': ['Guardar política de numeración', 'Salvar política de numeração'],
  'Save profile': ['Guardar perfil', 'Salvar perfil'],
  'Save schedule': ['Guardar calendario', 'Salvar cronograma'],
  'Save skill': ['Guardar competencia', 'Salvar competência'],
  'Save tax profile': ['Guardar perfil fiscal', 'Salvar perfil fiscal'],
  'Save worker availability': [
    'Guardar disponibilidad del trabajador',
    'Salvar disponibilidade do colaborador',
  ],
  'Select entity': ['Seleccionar entidad', 'Selecionar entidade'],
  'Select legal entity': ['Seleccionar entidad jurídica', 'Selecionar entidade legal'],
  'Select skill': ['Seleccionar competencia', 'Selecionar competência'],
  'Select tax profile': ['Seleccionar perfil fiscal', 'Selecionar perfil fiscal'],
  'Semi-monthly': ['Quincenal', 'Quinzenal'],
  'Semi-monthly rule': ['Regla quincenal', 'Regra quinzenal'],
  Sensitive: ['Sensible', 'Sensível'],
  Sensitivity: ['Sensibilidad', 'Sensibilidade'],
  'Separate billing treatment': [
    'Tratamiento de facturación separado',
    'Tratamento de faturamento separado',
  ],
  Shift: ['Turno', 'Turno'],
  'Shift window': ['Ventana del turno', 'Janela do turno'],
  Site: ['Sitio', 'Local'],
  Source: ['Origen', 'Origem'],
  Sources: ['Orígenes', 'Origens'],
  Spanish: ['Español', 'Espanhol'],
  'Standby / waiting': ['Guardia / espera', 'Plantão / espera'],
  'Standby reason': ['Motivo de la guardia / espera', 'Motivo do plantão / espera'],
  Starts: ['Comienza', 'Começa'],
  State: ['Estado', 'Estado'],
  Status: ['Estado', 'Status'],
  'Status for': ['Estado de', 'Status de'],
  Stream: ['Flujo', 'Fluxo'],
  Submitted: ['Enviado', 'Enviado'],
  Subtotal: ['Subtotal', 'Subtotal'],
  Suspend: ['Suspender', 'Suspender'],
  'Tax Profile': ['Perfil fiscal', 'Perfil fiscal'],
  'Time by category': ['Tiempo por categoría', 'Tempo por categoria'],
  'Time economics review': [
    'Revisión de datos económicos del tiempo',
    'Revisão dos dados econômicos do tempo',
  ],
  'Time entry': ['Registro de horas', 'Registro de horas'],
  'Time record(s) have no matching compensation rule and require Finance review.': [
    'Hay registros de horas sin regla de compensación coincidente que requieren revisión financiera.',
    'Há registros de horas sem regra de remuneração correspondente que exigem revisão financeira.',
  ],
  'Tools / consumables': ['Herramientas / consumibles', 'Ferramentas / consumíveis'],
  Total: ['Importe total', 'Total geral'],
  Treatment: ['Tratamiento', 'Tratamento'],
  'Travel cost': ['Coste de viaje', 'Custo de viagem'],
  Unassigned: ['Sin asignar', 'Não atribuído'],
  Unavailable: ['No disponible', 'Indisponível'],
  'Update contact': ['Actualizar contacto', 'Atualizar contato'],
  'Update legal entity': ['Actualizar entidad jurídica', 'Atualizar entidade legal'],
  'Update skill': ['Actualizar competencia', 'Atualizar competência'],
  'Update skill matrix': ['Actualizar matriz de competencias', 'Atualizar matriz de competências'],
  'Update status': ['Actualizar estado', 'Atualizar status'],
  'Upload and register hash': ['Cargar y registrar el hash', 'Enviar e registrar o hash'],
  'Use recipient email': ['Usar el correo del destinatario', 'Usar o e-mail do destinatário'],
  Validation: ['Validación', 'Validação'],
  'Verify for protected actions': [
    'Verificar para acciones protegidas',
    'Verificar para ações protegidas',
  ],
  'Verify MFA': ['Verificar MFA', 'Verificar MFA'],
  View: ['Ver', 'Ver'],
  'View worker profile': ['Ver perfil del trabajador', 'Ver perfil do colaborador'],
  'Visa / permit': ['Visado / permiso', 'Visto / autorização'],
  'Void reason': ['Motivo de anulación', 'Motivo do cancelamento'],
  Weekly: ['Semanal', 'Semanal'],
  Window: ['Ventana', 'Janela'],
  WIP: ['Trabajo en curso', 'Trabalho em andamento'],
  'Work laptop': ['Portátil de trabajo', 'Computador de trabalho'],
  'Worker reimbursement queue': [
    'Cola de reembolsos del trabajador',
    'Fila de reembolsos do colaborador',
  ],
  workers: ['trabajadores', 'colaboradores'],
  'Worker paid': ['Pagado por el trabajador', 'Pago pelo colaborador'],
};

const extraExact: Record<string, readonly [string, string]> = {
  'A quick check keeps your workspace secure.': [
    'Una comprobación rápida mantiene seguro tu espacio de trabajo.',
    'Uma verificação rápida mantém seu espaço de trabalho seguro.',
  ],
  'A workspace user': ['Usuario del espacio de trabajo', 'Usuário do espaço de trabalho'],
  'Actual minus expected for the day.': [
    'Real menos previsto para el día.',
    'Real menos esperado para o dia.',
  ],
  'Add this URI to your authenticator, then enter the current six-digit code to confirm the device. Recovery codes are shown once; store them securely.':
    [
      'Añade esta URI a tu autenticador e introduce el código actual de seis dígitos para confirmar el dispositivo. Los códigos de recuperación se muestran una sola vez; guárdalos de forma segura.',
      'Adicione esta URI ao autenticador e informe o código atual de seis dígitos para confirmar o dispositivo. Os códigos de recuperação são exibidos uma única vez; salve-os com segurança.',
    ],
  'Add this week’s layout': [
    'Añadir la estructura de esta semana',
    'Adicionar o layout desta semana',
  ],
  'Admin/Finance-only aggregates remain grouped by currency and drill back to the selected project economics.':
    [
      'Los agregados exclusivos de administración/finanzas permanecen agrupados por moneda y permiten volver a los datos económicos del proyecto seleccionado.',
      'Os agregados exclusivos de administração/finanças permanecem agrupados por moeda e permitem voltar aos dados econômicos do projeto selecionado.',
    ],
  'Approval queue clear.': [
    'La cola de aprobaciones está vacía.',
    'A fila de aprovações está vazia.',
  ],
  'Archiving a client hides it from active lists but retains historical financial and project data.':
    [
      'Archivar un cliente lo oculta de las listas activas, pero conserva sus datos financieros y de proyecto históricos.',
      'Arquivar um cliente o oculta das listas ativas, mas preserva seus dados financeiros e de projeto históricos.',
    ],
  'Are you sure you want to delete this document?': [
    '¿Seguro que quieres eliminar este documento?',
    'Tem certeza de que deseja excluir este documento?',
  ],
  'Capture problems, corrective action, customer decisions, and blockers.': [
    'Captura los problemas, las acciones correctivas, las decisiones del cliente y los bloqueos.',
    'Registre problemas, ações corretivas, decisões do cliente e bloqueios.',
  ],
  'Changes are versioned and notify the owner/admin review group.': [
    'Los cambios se versionan y notifican al grupo de revisión de propietarios/administradores.',
    'As alterações são versionadas e notificam o grupo de revisão de proprietários/administradores.',
  ],
  'Contribution margin is project revenue less approved project cost. It is not company net profit.':
    [
      'El margen de contribución es la diferencia entre los ingresos y el coste aprobado del proyecto. No es el beneficio neto de la empresa.',
      'A margem de contribuição é a diferença entre a receita e o custo aprovado do projeto. Não é o lucro líquido da empresa.',
    ],
  'Copies projects, categories and activity labels into zero-minute drafts. It never copies time values.':
    [
      'Copia proyectos, categorías y etiquetas de actividad en borradores de cero minutos. Nunca copia valores de tiempo.',
      'Copia projetos, categorias e rótulos de atividade para rascunhos de zero minutos. Nunca copia valores de tempo.',
    ],
  'Current projects, field records, and billing readiness in one view.': [
    'Proyectos actuales, registros de campo y preparación de facturación en una sola vista.',
    'Projetos atuais, registros de campo e preparação de faturamento em uma única visão.',
  ],
  'Deleting removes this draft source record and records the action in the audit trail. Finalized reports cannot be deleted.':
    [
      'Eliminar quita este registro de origen en borrador y registra la acción en la pista de auditoría. Los informes finalizados no se pueden eliminar.',
      'Excluir remove este registro de origem em rascunho e registra a ação na trilha de auditoria. Relatórios finalizados não podem ser excluídos.',
    ],
  'Expected availability is 10 hours Monday through Saturday; Sunday stays at zero.': [
    'La disponibilidad prevista es de 10 horas de lunes a sábado; el domingo permanece en cero.',
    'A disponibilidade esperada é de 10 horas de segunda a sábado; o domingo permanece em zero.',
  ],
  'Existing rules are historical records. Edit by superseding the selected record; deactivate only ends its future applicability.':
    [
      'Las reglas existentes son registros históricos. Edita sustituyendo el registro seleccionado; desactivar solo termina su aplicabilidad futura.',
      'As regras existentes são registros históricos. Edite substituindo o registro selecionado; desativar apenas encerra sua aplicabilidade futura.',
    ],
  'Files are private, hash-verified, and authorized on every download.': [
    'Los archivos son privados, se verifican mediante hash y se autorizan en cada descarga.',
    'Os arquivos são privados, têm o hash verificado e são autorizados a cada download.',
  ],
  'Forecasts use actual records first and only use configured planning data for the remaining work. They never create actual time or billing sources.':
    [
      'Las previsiones usan primero los registros reales y solo utilizan datos de planificación configurados para el trabajo restante. Nunca crean horas reales ni fuentes de facturación.',
      'As previsões usam primeiro os registros reais e só usam dados de planejamento configurados para o trabalho restante. Nunca criam horas trabalhadas nem fontes de faturamento.',
    ],
  'Identify the plant, line, station, and automation equipment involved.': [
    'Identifica la planta, la línea, la estación y el equipo de automatización implicados.',
    'Identifique a planta, linha, estação e equipamento de automação envolvidos.',
  ],
  'Internal loaded cost, worker compensation and margin remain restricted to Finance, Owner and Auditor roles.':
    [
      'El coste interno cargado, la compensación del trabajador y el margen siguen restringidos a los roles de Finanzas, Propietario y Auditor.',
      'O custo interno carregado, a remuneração do colaborador e a margem permanecem restritos aos papéis de Finanças, Proprietário e Auditor.',
    ],
  'Labor and expense streams are configured independently. Draft generation may be automatic; invoice issue and send remain manual.':
    [
      'Los flujos de trabajo y gastos se configuran de forma independiente. La generación de borradores puede ser automática; emitir y enviar facturas sigue siendo manual.',
      'Os fluxos de mão de obra e despesas são configurados de forma independente. A geração de rascunhos pode ser automática; emitir e enviar faturas continua manual.',
    ],
  'Labor and reimbursable expenses use independent streams and configured tax profiles. All-in project expenses remain in project cost and do not appear here.':
    [
      'El trabajo y los gastos reembolsables usan flujos independientes y perfiles fiscales configurados. Los gastos todo incluido del proyecto permanecen en el coste del proyecto y no aparecen aquí.',
      'A mão de obra e as despesas reembolsáveis usam fluxos independentes e perfis fiscais configurados. As despesas tudo incluído do projeto permanecem no custo do projeto e não aparecem aqui.',
    ],
  'Leave the handover context needed for the next shift and review.': [
    'Deja el contexto de entrega necesario para el siguiente turno y la revisión.',
    'Deixe o contexto de passagem necessário para o próximo turno e revisão.',
  ],
  'Only records in your access scope': [
    'Solo registros dentro de tu ámbito de acceso',
    'Somente registros no seu escopo de acesso',
  ],
  'Passkey sign-in was cancelled or is not available on this device.': [
    'El acceso con clave de acceso se canceló o no está disponible en este dispositivo.',
    'O login com chave de acesso foi cancelado ou não está disponível neste dispositivo.',
  ],
  'Passkey sign-in was cancelled or unavailable.': [
    'El acceso con clave de acceso se canceló o no está disponible.',
    'O login com chave de acesso foi cancelado ou está indisponível.',
  ],
  'Projects cannot be hard-deleted to preserve financial history and audit logs. Use Archived to remove a project from active operational views.':
    [
      'Los proyectos no se pueden eliminar físicamente para conservar el historial financiero y los registros de auditoría. Usa Archivado para quitar un proyecto de las vistas operativas activas.',
      'Projetos não podem ser excluídos permanentemente para preservar o histórico financeiro e os registros de auditoria. Use Arquivado para remover um projeto das visões operacionais ativas.',
    ],
  'Protected by secure sessions and rate limits. Optional MFA is available in your profile.': [
    'Protegido por sesiones seguras y límites de frecuencia. MFA opcional está disponible en tu perfil.',
    'Protegido por sessões seguras e limites de frequência. A MFA opcional está disponível no seu perfil.',
  ],
  'Rates are effective-dated and resolved by assignment, category, activity, and project scope.': [
    'Las tarifas tienen fecha de vigencia y se resuelven por asignación, categoría, actividad y ámbito del proyecto.',
    'As tarifas têm data de vigência e são resolvidas por atribuição, categoria, atividade e escopo do projeto.',
  ],
  'Rates are resolved by project, worker, category, and effective date.': [
    'Las tarifas se resuelven por proyecto, trabajador, categoría y fecha de vigencia.',
    'As tarifas são resolvidas por projeto, colaborador, categoria e data de vigência.',
  ],
  'Receipts, PLC backups and project reports are validated, hashed and kept outside the public site.':
    [
      'Los recibos, copias de seguridad PLC e informes de proyecto se validan, tienen hash y se mantienen fuera del sitio público.',
      'Os recibos, cópias de segurança do PLC e relatórios de projeto são validados, recebem hash e ficam fora da área pública.',
    ],
  'Register a device passkey for faster, phishing-resistant sign-in. A passkey never leaves your device.':
    [
      'Registra una clave de acceso del dispositivo para iniciar sesión más rápido y resistir el phishing. La clave nunca sale de tu dispositivo.',
      'Registre uma chave de acesso do dispositivo para login mais rápido e resistente a phishing. A chave nunca sai do seu dispositivo.',
    ],
  'Reimbursements are separate from customer expense billing status.': [
    'Los reembolsos son independientes del estado de facturación de gastos al cliente.',
    'Os reembolsos são separados do status de faturamento de despesas do cliente.',
  ],
  'Review access is limited to operational time.': [
    'El acceso de revisión se limita al tiempo operativo.',
    'O acesso de revisão é limitado ao tempo operacional.',
  ],
  'Review the local draft before continuing.': [
    'Revisa el borrador local antes de continuar.',
    'Revise o rascunho local antes de continuar.',
  ],
  'Runs queued PDF and Accounting Pack artifact jobs with idempotent output registration.': [
    'Ejecuta trabajos de artefactos PDF y paquetes contables en cola con registro de salidas idempotente.',
    'Executa trabalhos de artefatos PDF e pacotes contábeis na fila com registro idempotente das saídas.',
  ],
  'Set the field date and the shift context for this source record.': [
    'Establece la fecha de campo y el contexto del turno para este registro de origen.',
    'Defina a data de campo e o contexto do turno para este registro de origem.',
  ],
  'The code was not accepted.': ['El código no fue aceptado.', 'O código não foi aceito.'],
  'The secure sign-in service is unavailable. Try again shortly.': [
    'El servicio de acceso seguro no está disponible. Inténtalo de nuevo en breve.',
    'O serviço de login seguro está indisponível. Tente novamente em instantes.',
  ],
  'Too many sign-in attempts. Wait a few minutes before trying again.': [
    'Demasiados intentos de acceso. Espera unos minutos antes de intentarlo de nuevo.',
    'Muitas tentativas de login. Aguarde alguns minutos antes de tentar novamente.',
  ],
  'Too many sign-in attempts. Try again in {time}.': [
    'Demasiados intentos de inicio de sesión. Vuelve a intentarlo en {time}.',
    'Muitas tentativas de acesso. Tente novamente em {time}.',
  ],
  'Too many sign-in attempts. Try again in {minutes} min.': [
    'Demasiados intentos de inicio de sesión. Vuelve a intentarlo en {minutes} min.',
    'Muitas tentativas de acesso. Tente novamente em {minutes} min.',
  ],
  'This account no longer has access to the workspace. Contact your administrator.': [
    'Esta cuenta ya no tiene acceso al espacio de trabajo. Contacta con tu administrador.',
    'Esta conta não tem mais acesso ao espaço de trabalho. Entre em contato com o administrador.',
  ],
  'This creates a reviewable draft only. Approval, issue, sending and payment remain explicit finance actions and never happen from Print report.':
    [
      'Esto solo crea un borrador revisable. La aprobación, emisión, entrega y pago siguen siendo acciones financieras explícitas y nunca ocurren desde Imprimir informe.',
      'Isso cria apenas um rascunho revisável. Aprovação, emissão, envio e pagamento continuam sendo ações financeiras explícitas e nunca ocorrem a partir de Imprimir relatório.',
    ],
  'This is planning context; actual time remains independently recorded.': [
    'Este es un contexto de planificación; las horas reales siguen registrándose de forma independiente.',
    'Este é um contexto de planejamento; as horas trabalhadas continuam sendo registradas de forma independente.',
  ],
  'This report must be a draft or need changes before it can autosave': [
    'Este informe debe estar en borrador o necesitar cambios antes de poder guardarse automáticamente',
    'Este relatório deve ser um rascunho ou exigir alterações antes de poder ser salvo automaticamente',
  ],
  'This report needs changes before it can be approved.': [
    'Este informe necesita cambios antes de poder aprobarse.',
    'Este relatório precisa de alterações antes de poder ser aprovado.',
  ],
  'This view contains only your own time, reimbursement, and compensation estimate. Client rates, internal cost, margin, and other workers remain restricted.':
    [
      'Esta vista solo contiene tu tiempo, reembolso y estimación de compensación. Las tarifas del cliente, el coste interno, el margen y otros trabajadores siguen restringidos.',
      'Esta visão contém apenas seu tempo, reembolso e estimativa de remuneração. Tarifas do cliente, custo interno, margem e outros colaboradores permanecem restritos.',
    ],
  'Use a password of at least 12 characters. This invitation can be used once.': [
    'Usa una contraseña de al menos 12 caracteres. Esta invitación solo se puede usar una vez.',
    'Use uma senha de pelo menos 12 caracteres. Este convite pode ser usado uma vez.',
  ],
  'Values are recalculated from approved source records, effective client rates, internal cost rules, compensation rules, daily minimums, milestones and expense treatments. Refresh after changing source data.':
    [
      'Los valores se recalculan a partir de registros de origen aprobados, tarifas efectivas del cliente, reglas de coste interno, reglas de compensación, mínimos diarios, hitos y tratamientos de gastos. Actualiza después de cambiar los datos de origen.',
      'Os valores são recalculados a partir de registros de origem aprovados, tarifas efetivas do cliente, regras de custo interno, regras de remuneração, mínimos diários, marcos e tratamentos de despesas. Atualize depois de alterar os dados de origem.',
    ],
  'Your organization requires an authenticator code for this sign-in.': [
    'Tu organización requiere un código de autenticador para este acceso.',
    'Sua organização exige um código autenticador para este login.',
  ],
  'Activating…': ['Activando…', 'Ativando…'],
  'Allowance / per diem': ['Dietas / asignación diaria', 'Ajuda de custo / diária'],
  'Anchor date': ['Fecha ancla', 'Data de referência'],
  Archive: ['Archivar', 'Arquivar'],
  'Archive legal entity': ['Archivar entidad jurídica', 'Arquivar entidade legal'],
  Assign: ['Asignar', 'Atribuir'],
  'BILLABLE VALUE': ['VALOR FACTURABLE', 'VALOR FATURÁVEL'],
  'Base rate multiplier': ['Multiplicador de tarifa base', 'Multiplicador da tarifa base'],
  'COMMERCIAL MODEL': ['MODELO COMERCIAL', 'MODELO COMERCIAL'],
  'Calculation basis': ['Base de cálculo', 'Base de cálculo'],
  'Capped T&M': ['T&M con límite', 'T&M limitado'],
  Captured: ['Capturado', 'Capturado'],
  Changed: ['Modificado', 'Alterado'],
  'Changed:': ['Modificado:', 'Alterado:'],
  Collected: ['Cobrado', 'Recebido'],
  Combined: ['Combinado', 'Combinado'],
  Component: ['Componente', 'Componente'],
  'Connected to J&A': ['Conectado a J&A', 'Conectado à J&A'],
  'Contract number': ['Número de contrato', 'Número do contrato'],
  Controller: ['Controlador', 'Controlador'],
  'Copy previous week layout': [
    'Copiar estructura de la semana anterior',
    'Copiar layout da semana anterior',
  ],
  Correction: ['Corrección', 'Correção'],
  'Corrective actions': ['Acciones correctivas', 'Ações corretivas'],
  Country: ['País', 'País'],
  Credit: ['Crédito', 'Crédito'],
  Custom: ['Personalizado', 'Personalizado'],
  DAILY: ['DIARIO', 'DIÁRIO'],
  Deactivate: ['Desactivar', 'Desativar'],
  Digits: ['Dígitos', 'Dígitos'],
  'Display name': ['Nombre visible', 'Nome de exibição'],
  'Edit / supersede': ['Editar / sustituir', 'Editar / substituir'],
  'Effective from': ['Vigente desde', 'Vigente desde'],
  Email: ['Correo electrónico', 'E-mail'],
  'Ends on': ['Termina el', 'Termina em'],
  English: ['Inglés', 'Inglês'],
  'Estimate only': ['Solo estimación', 'Apenas estimativa'],
  'Every 14 days': ['Cada 14 días', 'A cada 14 dias'],
  'Exact minor units': ['Unidades menores exactas', 'Unidades menores exatas'],
  FROM: ['DESDE', 'DE'],
  'FX rate (basis points)': ['Tipo de cambio (puntos básicos)', 'Taxa de câmbio (pontos-base)'],
  'Fixed addition per hour': ['Suplemento fijo por hora', 'Adicional fixo por hora'],
  'Fixed price': ['Precio fijo', 'Preço fixo'],
  'Fixed price · minor units': ['Precio fijo · unidades menores', 'Preço fixo · unidades menores'],
  'Fixed rate': ['Tarifa fija', 'Tarifa fixa'],
  'Generate pack': ['Generar paquete', 'Gerar pacote'],
  'Generate settlement snapshot': [
    'Generar instantánea de liquidación',
    'Gerar instantâneo da liquidação',
  ],
  Gross: ['Bruto', 'Bruto'],
  'HMI / SCADA': ['HMI / SCADA', 'HMI / SCADA'],
  Hotel: ['Alojamiento (hotel)', 'Hospedagem (hotel)'],
  Hourly: ['Por hora', 'Por hora'],
  'Hourly rate (minor units)': [
    'Tarifa por hora (unidades menores)',
    'Tarifa horária (unidades menores)',
  ],
  'INDUSTRIAL AUTOMATION · FIELD SERVICES': [
    'AUTOMATIZACIÓN INDUSTRIAL · SERVICIOS DE CAMPO',
    'AUTOMAÇÃO INDUSTRIAL · SERVIÇOS DE CAMPO',
  ],
  'Informational only': ['Solo informativo', 'Apenas informativo'],
  'Invitation could not be activated.': [
    'No se pudo activar la invitación.',
    'Não foi possível ativar o convite.',
  ],
  'J&A / INVITATION': ['J&A / INVITACIÓN', 'J&A / CONVITE'],
  'Log out': ['Cerrar sesión', 'Sair'],
  'Markup (basis points)': ['Recargo (puntos básicos)', 'Acréscimo (pontos-base)'],
  'Missing rate rules': ['Faltan reglas de tarifas', 'Regras de tarifas ausentes'],
  'My documents': ['Mis documentos', 'Meus documentos'],
  'My pay': ['Mi pago', 'Meu pagamento'],
  Name: ['Nombre', 'Nome'],
  'No audit history recorded.': [
    'No hay historial de auditoría registrado.',
    'Nenhum histórico de auditoria registrado.',
  ],
  'No description was recorded.': [
    'No se registró ninguna descripción.',
    'Nenhuma descrição foi registrada.',
  ],
  'Non-billable': ['No facturable', 'Não faturável'],
  None: ['Ninguno', 'Nenhum'],
  Note: ['Nota', 'Observação'],
  'ONE MORE STEP': ['UN PASO MÁS', 'MAIS UM PASSO'],
  'Operational value': ['Valor operativo', 'Valor operacional'],
  'Overtime multiplier (bps)': [
    'Multiplicador de horas extra (puntos básicos)',
    'Multiplicador de hora extra (pontos-base)',
  ],
  'Owner controls': ['Controles del propietario', 'Controles do proprietário'],
  'PLC platform': ['Plataforma PLC', 'Plataforma PLC'],
  'PO cap (minor)': [
    'Límite de orden de compra (unidades menores)',
    'Limite do pedido de compra (unidades menores)',
  ],
  'PO cap · minor units': [
    'Límite de orden de compra · unidades menores',
    'Limite do pedido de compra · unidades menores',
  ],
  PREVIEW: ['VISTA PREVIA', 'PRÉ-VISUALIZAÇÃO'],
  Passkeys: ['Claves de acceso', 'Chaves de acesso'],
  'Per diem': ['Dieta', 'Diária'],
  Perdiem: ['Dieta', 'Diária'],
  'Vendor (optional)': ['Proveedor (opcional)', 'Fornecedor (opcional)'],
  Portuguese: ['Portugués', 'Português'],
  QTY: ['CANT.', 'QTD.'],
  'REIMB.': ['REEMB.', 'REEMBOLSO'],
  Rate: ['Tarifa', 'Taxa'],
  'Rate (basis points)': ['Tarifa (puntos básicos)', 'Taxa (pontos-base)'],
  'Rate (minor units)': ['Tarifa (unidades menores)', 'Taxa (unidades menores)'],
  'Rate basis': ['Base de tarifa', 'Base da taxa'],
  Reason: ['Motivo', 'Motivo'],
  'Recalculate snapshot': ['Recalcular instantánea', 'Recalcular instantâneo'],
  Receivable: ['Por cobrar', 'A receber'],
  'Received on': ['Recibido el', 'Recebido em'],
  'Recent entries': ['Registros recientes', 'Registros recentes'],
  'Recent expenses': ['Gastos recientes', 'Despesas recentes'],
  'Recipient email': ['Correo del destinatario', 'E-mail do destinatário'],
  Reimbursable: ['Reembolsable', 'Reembolsável'],
  'Reimbursable + markup': ['Reembolsable + recargo', 'Reembolsável + acréscimo'],
  'Rejection reason': ['Motivo del rechazo', 'Motivo da rejeição'],
  Remaining: ['Restante', 'Restante'],
  'Remote support': ['Asistencia remota', 'Suporte remoto'],
  Revoke: ['Revocar', 'Revogar'],
  Role: ['Rol', 'Função'],
  'Rollback plan': ['Plan de reversión', 'Plano de reversão'],
  'Run due jobs': ['Ejecutar trabajos pendientes', 'Executar trabalhos vencidos'],
  SECONDARY: ['SECUNDARIO', 'SECUNDÁRIO'],
  'Settlement status': ['Estado de liquidación', 'Status da liquidação'],
  'Settlement trigger': ['Activador de liquidación', 'Gatilho da liquidação'],
  'Settlement trigger:': ['Activador de liquidación:', 'Gatilho da liquidação:'],
  'Shift summary': ['Resumen del turno', 'Resumo do turno'],
  Shipping: ['Envío', 'Envio'],
  'Site / shift': ['Sitio / turno', 'Local / turno'],
  'Site timezone': ['Zona horaria del sitio', 'Fuso horário do local'],
  'Skip to main content': ['Saltar al contenido principal', 'Ir para o conteúdo principal'],
  'Software version': ['Versión del software', 'Versão do software'],
  'Starts on': ['Comienza el', 'Começa em'],
  Subtotal: ['Subtotal', 'Subtotal'],
  'T&M · daily minimum': ['T&M · mínimo diario', 'T&M · mínimo diário'],
  'Tasks completed': ['Tareas completadas', 'Tarefas concluídas'],
  Tentative: ['Provisional', 'Provisório'],
  Timezone: ['Zona horaria', 'Fuso horário'],
  Tolls: ['Peajes', 'Pedágios'],
  Total: ['Importe total', 'Total geral'],
  'UNAPPROVED WIP': ['WIP NO APROBADO', 'WIP NÃO APROVADO'],
  VERSION: ['VERSIÓN', 'VERSÃO'],
  Verified: ['Verificado', 'Verificado'],
  Void: ['Anular', 'Cancelar'],
  'Week of': ['Semana del', 'Semana de'],
  'Weekend / holiday': ['Fin de semana / festivo', 'Fim de semana / feriado'],
  'Who paid': ['Quién pagó', 'Quem pagou'],
  'Working offline': ['Trabajando sin conexión', 'Trabalhando sem conexão'],
  'e.g. 5500 = 55%': ['p. ej., 5500 = 55%', 'ex.: 5500 = 55%'],
  'e.g. 9200': ['p. ej., 9200', 'ex.: 9200'],
  'h plan': ['h planificadas', 'h planejadas'],
  'minor units': ['unidades menores', 'unidades menores'],
  'no email': ['sin correo electrónico', 'sem e-mail'],
  'reimbursements.': ['reembolsos.', 'reembolsos.'],
  'self-reported': ['autodeclarado', 'autodeclarado'],
  'Finance Admin': ['Administrador financiero', 'Administrador de finanças'],
  Auditor: ['Auditor', 'Auditor'],
  Locked: ['Bloqueado', 'Bloqueado'],
  Suspended: ['Suspendido', 'Suspenso'],
  Offboarded: ['Baja', 'Desactivado'],
  Paused: ['En pausa', 'Em pausa'],
  Closing: ['En cierre', 'Em encerramento'],
  Restore: ['Restaurar', 'Restaurar'],
  'Partially paid': ['Parcialmente pagada', 'Parcialmente paga'],
  Scheduled: ['Programado', 'Agendado'],
  Reviewed: ['Revisado', 'Revisado'],
  Credited: ['Abonado', 'Creditado'],
  Quarantined: ['En cuarentena', 'Em quarentena'],
  Clean: ['Limpio', 'Limpo'],
  'Technical change': ['Cambio técnico', 'Alteração técnica'],
  'Invoice adjustment': ['Ajuste de factura', 'Ajuste de fatura'],
  Settlement: ['Liquidación', 'Liquidação'],
  Reimbursement: ['Reembolso', 'Reembolso'],
  Labor: ['Trabajo', 'Mão de obra'],
  Expense: ['Gasto', 'Despesa'],
  'Issues / decisions': ['Problemas / decisiones', 'Problemas / decisões'],
  Prefix: ['Prefijo', 'Prefixo'],
  'Privacy boundary': ['Límite de privacidad', 'Limite de privacidade'],
  'Problems found': ['Problemas encontrados', 'Problemas encontrados'],
  'Production impact': ['Impacto en producción', 'Impacto em produção'],
  'Needs changes': ['Requiere cambios', 'Precisa de ajustes'],
  Final: ['Finalizado', 'Finalizado'],
  Archived: ['Archivado', 'Arquivado'],
  Voided: ['Anulado', 'Cancelado'],
  Closed: ['Cerrado', 'Fechado'],
  Sent: ['Enviado', 'Enviado'],
  Reimbursed: ['Reembolsado', 'Reembolsado'],
  Internal: ['Interno', 'Interno'],
  Parking: ['Aparcamiento', 'Estacionamento'],
  'Rental car': ['Coche de alquiler', 'Carro alugado'],
  'Train / bus / taxi / rideshare': [
    'Tren / autobús / taxi / transporte con app',
    'Trem / ônibus / táxi / transporte por aplicativo',
  ],
  'Phone / data': ['Teléfono / datos', 'Telefone / dados'],
  'Client treatment': ['Tratamiento para cliente', 'Tratamento do cliente'],
  Daily: ['Diario', 'Diário'],
  'Settlements are immutable financial snapshots. Correct a period by creating a new effective rule or reconciliation record; finalized settlements are never deleted.':
    [
      'Las liquidaciones son instantáneas financieras inmutables. Corrige un período creando una nueva regla con fecha de vigencia o un registro de conciliación; las liquidaciones finalizadas nunca se eliminan.',
      'As liquidações são instantâneos financeiros imutáveis. Corrija um período criando uma nova regra com vigência ou um registro de reconciliação; liquidações finalizadas nunca são excluídas.',
    ],
  'Add Client Contact': ['Añadir contacto del cliente', 'Adicionar contato do cliente'],
  'Archive Client': ['Archivar cliente', 'Arquivar cliente'],
  'Archive Legal Entity': ['Archivar entidad jurídica', 'Arquivar entidade legal'],
  'Archive tax profile': ['Archivar perfil fiscal', 'Arquivar perfil fiscal'],
  'Assign Worker': ['Asignar trabajador', 'Atribuir colaborador'],
  'Configure billing stream': [
    'Configurar flujo de facturación',
    'Configurar fluxo de faturamento',
  ],
  'Expected Working Schedule': ['Horario de trabajo previsto', 'Horário de trabalho esperado'],
  'Legal entity': ['Entidad jurídica', 'Entidade legal'],
  'Owner Admin': ['Propietario administrador', 'Administrador proprietário'],
  'Project Manager': ['Responsable del proyecto', 'Gerente do projeto'],
  'Remove Assignment': ['Eliminar asignación', 'Excluir atribuição'],
  'Remove skill': ['Eliminar competencia', 'Excluir competência'],
  'Remove worker skill': [
    'Eliminar competencia del trabajador',
    'Excluir competência do colaborador',
  ],
  'Tax Profile': ['Perfil fiscal', 'Perfil fiscal'],
  Through: ['Hasta', 'Até'],
  'Update Assignment': ['Actualizar asignación', 'Atualizar atribuição'],
  'Update Legal Entity': ['Actualizar entidad jurídica', 'Atualizar entidade legal'],
  'Update Skill': ['Actualizar competencia', 'Atualizar competência'],
  'Update client': ['Actualizar cliente', 'Atualizar cliente'],
  'Update tax profile': ['Actualizar perfil fiscal', 'Atualizar perfil fiscal'],
  billing: ['facturación', 'faturamento'],
  joined: ['incorporación', 'entrada'],
  minutes: ['minutos', 'minutos'],
  packs: ['paquetes', 'pacotes'],
  verified: ['verificado', 'verificado'],
  DESCRIPTION: ['DESCRIPCIÓN', 'DESCRIÇÃO'],
  INVOICE: ['FACTURA', 'FATURA'],
  PROJECT: ['PROYECTO', 'PROJETO'],
  RATE: ['TARIFA', 'TAXA'],
  SOURCE: ['ORIGEN', 'ORIGEM'],
  STREAM: ['FLUJO', 'FLUXO'],
  CATEGORY: ['CATEGORÍA', 'CATEGORIA'],
  'ACTUAL END': ['FIN REAL', 'FIM REAL'],
  'ACTUAL HOURS': ['HORAS REALES', 'HORAS REAIS'],
  'APPROVED UNBILLED WIP': [
    'TRABAJO EN CURSO APROBADO NO FACTURADO',
    'TRABALHO EM ANDAMENTO APROVADO NÃO FATURADO',
  ],
  'Commercial model': ['Modelo comercial', 'Modelo comercial'],
  'PO / REFERENCE': ['OC / REFERENCIA', 'OC / REFERÊNCIA'],
  SAFETY: ['SEGURIDAD', 'SEGURANÇA'],
  TIMEZONE: ['ZONA HORARIA', 'FUSO HORÁRIO'],
  'TRAVEL / EXPENSE': ['VIAJE / GASTO', 'VIAGEM / DESPESA'],
  'Contribution margin': ['Margen de contribución', 'Margem de contribuição'],
  version: ['versión', 'versão'],
  SITE: ['SITIO', 'LOCAL'],
  advanced: ['avanzado', 'avançado'],
  capable: ['capacitado', 'capaz'],
  committed: ['comprometido', 'comprometido'],
  developing: ['en desarrollo', 'em desenvolvimento'],
  event: ['evento', 'evento'],
  events: ['eventos', 'eventos'],
  entry: ['registro', 'entrada'],
  'source record': ['registro fuente', 'registro de origem'],
  expert: ['experto', 'especialista'],
  exposure: ['exposición', 'exposição'],
  file: ['archivo', 'arquivo'],
  files: ['archivos', 'arquivos'],
  invoices: ['facturas', 'faturas'],
  matches: ['coincidencias', 'correspondências'],
  new: ['nuevo', 'novo'],
  through: ['hasta', 'até'],
  to: ['hasta', 'até'],
};

/*
 * Translation coverage is data-driven by explicitCoverageLiterals. The
 * former lexical word maps were intentionally removed so a new literal
 * cannot silently render as mixed-language copy.
 */
const invariantKeys = new Set([
  'Subtotal',
  'Auditor',
  '0.00',
  'en',
  'en-US',
  'es',
  'es-ES',
  'pt',
  'pt-BR',
  'PDF',
  'XLSX',
  'CSV',
  'JSON',
  'MFA',
  'min',
  'SHA-256',
  'TOTP',
  'PLC',
  'HMI',
  'SCADA',
  'FAT',
  'SAT',
  'Rockwell Automation',
  'Europe/Madrid',
  'ControlLogix 5580',
  // Language names and combined technical acronyms are intentional display invariants.
  'Español',
  'Português',
  'Português (BR)',
  'HMI / SCADA',
  'base64url',
  'cache-control',
  'content-length',
  'content-security-policy',
  'cross-origin-opener-policy',
  'ja_offline_identity',
  'permissions-policy',
  'referrer-policy',
  'strict-transport-security',
  'x-content-type-options',
  'x-correlation-id',
  'x-frame-options',
  'you@company.com',
]);

export function isCoverageInvariantKey(key: string): boolean {
  return invariantKeys.has(key);
}

/**
 * Action messages are intentionally semantic. The old implementation split
 * camel-case keys and replaced individual English words, which produced text
 * such as “proyectos proyecto actualizado”. These entries use complete phrases
 * and the validation renderer below supplies the small, stable family of
 * validation messages without exposing an English fallback to users.
 */
const actionExact: Record<string, readonly [string, string]> = {
  'action.expense.draftAlreadySaved': [
    'El borrador de gasto ya se guardó. No se creó un duplicado.',
    'O rascunho de despesa já foi salvo. Nenhuma duplicata foi criada.',
  ],
  'action.expense.weekDraftsAlreadySaved': [
    'Estos gastos ya estaban guardados. No se duplicó nada.',
    'Estas despesas já estavam salvas. Nada foi duplicado.',
  ],
  'action.planning.assignmentAlreadyPublished': [
    'La asignación ya se publicó. No se crearon duplicados.',
    'A atribuição já foi publicada. Nenhuma duplicata foi criada.',
  ],
  'action.time.draftAlreadySaved': [
    'El borrador de horas ya se guardó. No se creó un duplicado.',
    'O rascunho de horas já foi salvo. Nenhuma duplicata foi criada.',
  ],
  'action.linkedDraft.withdrawn': [
    'Se retiraron juntos los borradores de horas y comida.',
    'Os rascunhos de horas e refeição foram retirados juntos.',
  ],
  'action.expense.weekSubmitted': [
    '{submitted} gastos enviados a revisión.',
    '{submitted} despesas enviadas para revisão.',
  ],
  'action.expense.weekDraftsSaved': [
    '{created} gastos guardados como borrador. Envíalos a aprobación cuando quieras.',
    '{created} despesas salvas como rascunho. Envie-as para aprovação quando quiser.',
  ],
  'action.expense.weekDraftsSavedOne': [
    '1 gasto guardado como borrador. Envíalo a aprobación cuando quieras.',
    '1 despesa salva como rascunho. Envie-a para aprovação quando quiser.',
  ],
  'action.management.changed': [
    'Este registro cambió. Tus datos siguen en este formulario. Compáralos con el registro actual antes de volver a aplicar tus cambios.',
    'Este registro mudou. Seus dados continuam neste formulário. Compare-os com o registro atual antes de aplicar suas alterações novamente.',
  ],
  'action.management.planningOverlap': [
    'Esta franja coincide con otra asignación. Revisa la planificación del trabajador y elige otra franja.',
    'Este horário coincide com outra atribuição. Revise o planejamento do colaborador e escolha outro horário.',
  ],
  'action.management.workerUnavailable': [
    'El trabajador no está disponible en esta franja. Elige otra franja o revisa su disponibilidad.',
    'O colaborador está indisponível neste horário. Escolha outro horário ou revise a disponibilidade dele.',
  ],
  'action.management.linkedMilestoneInvoice': [
    'Este hito está vinculado a una factura. Abre la factura y revisa sus opciones de corrección antes de cambiar el hito.',
    'Este marco está vinculado a uma fatura. Abra a fatura e revise as opções de correção antes de alterar o marco.',
  ],
  'action.management.finalReport': [
    'Este cambio pertenece a un informe finalizado. Abre el informe y utiliza una corrección versionada.',
    'Esta alteração pertence a um relatório finalizado. Abra o relatório e use uma correção versionada.',
  ],
  'action.management.billingLinked': [
    'Este registro está vinculado a facturación. Gestiona la factura antes de cambiar sus registros de origen.',
    'Este registro está vinculado ao faturamento. Gerencie a fatura antes de alterar os registros de origem.',
  ],
  'action.management.invoiceSource': [
    'Este registro es el origen de una factura. Gestiona primero la factura.',
    'Este registro é a origem de uma fatura. Gerencie a fatura primeiro.',
  ],
  'action.management.correctionHistory': [
    'Este registro pertenece a un historial de correcciones. Utiliza el flujo de corrección.',
    'Este registro pertence a um histórico de correções. Use o fluxo de correção.',
  ],
  'action.management.financialHistory': [
    'Este registro tiene historial financiero. Utiliza una corrección financiera.',
    'Este registro tem histórico financeiro. Use uma correção financeira.',
  ],
  'action.management.periodReport': [
    'Este registro está incluido en un informe de periodo. Gestiona el informe antes de cambiar sus registros de origen.',
    'Este registro está incluído em um relatório de período. Gerencie o relatório antes de alterar os registros de origem.',
  ],
  'action.management.reimbursement': [
    'Este gasto tiene un reembolso. Revierte o ajusta primero el pago.',
    'Esta despesa tem um reembolso. Estorne ou ajuste o pagamento primeiro.',
  ],
  'action.management.classificationHistory': [
    'Este gasto tiene historial de clasificación financiera. Utiliza una corrección financiera.',
    'Esta despesa tem histórico de classificação financeira. Use uma correção financeira.',
  ],
  'action.management.settlement': [
    'Estas horas están incluidas en una liquidación. Ajusta primero la liquidación.',
    'Estas horas estão incluídas em um acerto. Ajuste o acerto primeiro.',
  ],
  'action.management.technicalChanges': [
    'Este informe tiene cambios técnicos. Gestiona primero esos cambios.',
    'Este relatório tem alterações técnicas. Gerencie essas alterações primeiro.',
  ],
  'action.management.committedAttachments': [
    'Este informe tiene adjuntos consolidados. Abre el informe y utiliza una corrección versionada.',
    'Este relatório tem anexos consolidados. Abra o relatório e use uma correção versionada.',
  ],
  'action.management.alreadyDraft': [
    'Este registro ya es un borrador. Abre el registro para editarlo directamente.',
    'Este registro já é um rascunho. Abra o registro para editá-lo diretamente.',
  ],
  'action.management.reason': [
    'El motivo es opcional. Puedes usar hasta 2000 caracteres.',
    'O motivo é opcional. Use até 2000 caracteres.',
  ],
  'action.management.windowOrder': [
    'El final debe ser posterior al inicio. Cambia la fecha y hora de inicio o fin.',
    'O término deve ser posterior ao início. Altere a data e hora de início ou término.',
  ],
  'action.management.activeWorker': [
    'Selecciona un trabajador o responsable de proyecto activo.',
    'Selecione um colaborador ou gerente de projeto ativo.',
  ],
  'action.management.assignmentWindow': [
    'La asignación al proyecto no cubre esta franja. Elige fechas dentro de la asignación o actualiza primero la asignación.',
    'A atribuição ao projeto não cobre este horário. Escolha datas dentro da atribuição ou atualize a atribuição primeiro.',
  ],
  'action.management.reportProject': [
    'Selecciona un informe técnico del proyecto elegido o cambia el proyecto.',
    'Selecione um relatório técnico do projeto escolhido ou altere o projeto.',
  ],
  'action.management.safetyEvidence': [
    'Este cambio afecta a la seguridad. Completa la validación y la información de reversión antes de guardar.',
    'Esta alteração afeta a segurança. Preencha a validação e as informações de reversão antes de salvar.',
  ],
  'action.management.amount': [
    'Introduce un importe positivo con un máximo de dos decimales.',
    'Informe um valor positivo com no máximo duas casas decimais.',
  ],
  'action.management.plannedMinutes': [
    'Introduce horas planificadas mayores que 0 y no superiores a 168.',
    'Informe horas planejadas maiores que 0 e não superiores a 168.',
  ],
  'action.management.projectNotFound': [
    'El proyecto ya no está disponible. Selecciona un proyecto actual.',
    'O projeto não está mais disponível. Selecione um projeto atual.',
  ],
  'action.management.recordNotFound': [
    'El registro ya no está disponible. Vuelve a la lista y selecciona un registro existente.',
    'O registro não está mais disponível. Volte à lista e selecione um registro existente.',
  ],
  'action.management.invalidField': [
    'Revisa {fieldLabel}: completa el campo con un valor válido.',
    'Revise {fieldLabel}: preencha o campo com um valor válido.',
  ],
  'action.access.localAccount.withMailbox': [
    'Acceso a la aplicación y buzón vinculado creados.',
    'Acesso ao aplicativo e caixa de correio vinculada criados.',
  ],
  'action.access.localAccount.provisioned': [
    'Acceso local al portal creado.',
    'Acesso local ao portal criado.',
  ],
  'action.access.denied': [
    'No tienes permiso para realizar esta acción.',
    'Você não tem permissão para realizar esta ação.',
  ],
  'action.access.mailbox.aliasExists': [
    'Ese alias de correo ya existe en Stalwart.',
    'Esse alias de e-mail já existe no Stalwart.',
  ],
  'action.access.mailbox.created': ['Buzón creado.', 'Caixa de correio criada.'],
  'action.access.mailbox.createdLinkPending': [
    'El buzón se creó en Stalwart, pero falta vincularlo al portal. Repite la misma creación para completar el vínculo; no se creará otro buzón.',
    'A caixa de correio foi criada no Stalwart, mas falta vinculá-la ao portal. Repita a mesma criação para concluir o vínculo; outra caixa não será criada.',
  ],
  'action.access.mailbox.destroyed': ['Buzón eliminado.', 'Caixa de correio excluída.'],
  'action.access.mailbox.identityCollision': [
    'Este buzón entra en conflicto con una identidad existente del portal y no se vinculó.',
    'Esta caixa de correio entra em conflito com uma identidade existente do portal e não foi vinculada.',
  ],
  'action.access.mailbox.invalidAlias': [
    'Usa un alias de 2 a 64 letras minúsculas, números, puntos, guiones bajos o guiones.',
    'Use um alias de 2 a 64 letras minúsculas, números, pontos, sublinhados ou hífens.',
  ],
  'action.access.mailbox.invalidPassword': [
    'Usa una contraseña de 12 a 128 caracteres sin saltos de línea.',
    'Use uma senha de 12 a 128 caracteres sem quebras de linha.',
  ],
  'action.access.mailbox.invalidQuota': [
    'Introduce una cuota de buzón válida.',
    'Informe uma cota de caixa de correio válida.',
  ],
  'action.access.mailbox.passwordUpdated': [
    'Contraseña de Webmail actualizada.',
    'Senha do Webmail atualizada.',
  ],
  'action.access.password.reset': [
    'Contraseña nueva guardada para el portal y el Webmail. Se cerró la sesión de la persona en todas partes.',
    'Nova senha salva para o portal e o Webmail. A sessão da pessoa foi encerrada em todos os lugares.',
  ],
  'action.access.password.initial': [
    'Primera contraseña guardada. La persona ya puede entrar con su correo electrónico.',
    'Primeira senha salva. A pessoa já pode entrar com o seu e-mail.',
  ],
  'action.access.password.resetPortal': [
    'Contraseña nueva del portal guardada. Se cerró la sesión de la persona en todas partes.',
    'Nova senha do portal salva. A sessão da pessoa foi encerrada em todos os lugares.',
  ],
  'action.access.password.changed': [
    'Contraseña cambiada. Usa la nueva contraseña para el portal y el Webmail.',
    'Senha alterada. Use a nova senha para o portal e o Webmail.',
  ],
  'action.access.password.changedPortal': [
    'Contraseña cambiada. Usa la nueva contraseña la próxima vez que inicies sesión.',
    'Senha alterada. Use a nova senha na próxima vez que entrar.',
  ],
  'action.access.mailbox.passwordRejected': [
    'Stalwart rechazó la contraseña. Usa una contraseña única y fuerte de al menos 16 caracteres.',
    'O Stalwart rejeitou a senha. Use uma senha exclusiva e forte com pelo menos 16 caracteres.',
  ],
  'action.access.mailbox.permissionDenied': [
    'La clave de servicio del portal no puede crear esta cuenta de Stalwart o conceder sus permisos de buzón.',
    'A chave de serviço do portal não pode criar esta conta do Stalwart ou conceder suas permissões de caixa de correio.',
  ],
  'action.access.mailbox.rejected': [
    'Stalwart rechazó la creación de la cuenta.',
    'O Stalwart rejeitou a criação da conta.',
  ],
  'action.access.mailbox.relinkRequired': [
    'Este correo estaba vinculado a otra cuenta de Stalwart. Se necesita una revinculación explícita.',
    'Este e-mail estava vinculado a outra conta do Stalwart. É necessária uma revinculação explícita.',
  ],
  'action.access.mailbox.userInactive': [
    'Ya existe un usuario archivado con este correo. Restáuralo explícitamente antes de vincular el buzón.',
    'Já existe um usuário arquivado com este e-mail. Restaure-o explicitamente antes de vincular a caixa.',
  ],
  'action.access.mailboxes.provisioned': [
    'Buzones incorporados al portal.',
    'Caixas de correio provisionadas no portal.',
  ],
  'action.validation.localProvision': [
    'Revisa los datos de acceso local y el proveedor seleccionado.',
    'Revise os dados de acesso local e o fornecedor selecionado.',
  ],
  'action.access.accountStatus.updated': [
    'Estado de la cuenta actualizado.',
    'Status da conta atualizado.',
  ],
  'action.access.invitation.created': ['Invitación creada.', 'Convite criado.'],
  'action.access.invitation.revoked': [
    'Invitación para {email} revocada. El enlace ya no funciona.',
    'Convite para {email} revogado. O link não funciona mais.',
  ],
  'action.access.workerProfile.updated': [
    'Perfil del trabajador actualizado.',
    'Perfil do colaborador atualizado.',
  ],
  'action.approval.decisionRecorded': [
    'Decisión de aprobación registrada.',
    'Decisão de aprovação registrada.',
  ],
  'action.approval.financeReviewRecorded': [
    'Revisión financiera registrada.',
    'Revisão financeira registrada.',
  ],
  'action.approval.expenseClassificationRequired': [
    'Clasifica este gasto en Finanzas antes de registrar la revisión financiera.',
    'Classifique esta despesa em Finanças antes de registrar a revisão financeira.',
  ],
  'action.finance.projectIssuingAuthorityRequired': [
    'Configura una entidad emisora del proyecto válida en la fecha de este gasto antes de clasificarlo.',
    'Configure uma entidade emissora do projeto válida na data desta despesa antes de classificá-la.',
  ],
  'action.approvals.milestoneReviewRecorded': [
    'Revisión del hito registrada.',
    'Revisão do marco registrada.',
  ],
  'action.approvals.reportReviewRecorded': [
    'Revisión del informe registrada.',
    'Revisão do relatório registrada.',
  ],
  'action.approvals.technicalChangeReviewRecorded': [
    'Revisión del cambio técnico registrada.',
    'Revisão da alteração técnica registrada.',
  ],
  'action.error.invalid': ['Los datos no son válidos.', 'Os dados são inválidos.'],
  'action.error.forbidden': [
    'No tienes permiso para realizar esta acción.',
    'Você não tem permissão para realizar esta ação.',
  ],
  'action.error.unauthenticated': [
    'Vuelve a iniciar sesión para continuar.',
    'Entre novamente para continuar.',
  ],
  'action.error.conflict': [
    'La acción entra en conflicto con el estado actual del registro.',
    'A ação entra em conflito com o estado atual do registro.',
  ],
  'action.error.unavailable': [
    'La acción no se pudo completar. Inténtalo de nuevo.',
    'Não foi possível concluir a ação. Tente novamente.',
  ],
  'action.error.financeRoleRequired': [
    'Se requiere el rol de Finanzas.',
    'É necessária a função de Finanças.',
  ],
  'action.error.reportEditAccess': [
    'Se requiere acceso de edición del informe.',
    'É necessário acesso para editar o relatório.',
  ],
  'action.billing.accountingPackFinalized': [
    'Paquete contable finalizado.',
    'Pacote contábil finalizado.',
  ],
  'action.billing.invoiceAdjustmentCreated': [
    'Borrador de ajuste de factura creado.',
    'Rascunho de ajuste da fatura criado.',
  ],
  'action.billing.invoiceAlreadySent': [
    'La factura ya está marcada como enviada.',
    'A fatura já está marcada como enviada.',
  ],
  'action.billing.invoiceApproved': ['Factura aprobada.', 'Fatura aprovada.'],
  'action.billing.invoiceRecalculated': [
    'Factura recalculada como borrador. Revísala y apruébala de nuevo.',
    'Fatura recalculada como rascunho. Revise-a e aprove-a novamente.',
  ],
  'action.billing.invoiceDeleted': ['Factura eliminada.', 'Fatura excluída.'],
  'action.billing.invoiceDraftCreated': [
    'Borrador de factura creado.',
    'Rascunho de fatura criado.',
  ],
  'action.billing.invoiceDraftCreatedForPeriod': [
    'Borrador de factura creado para {periodStart} → {periodEnd}, el último período completo con trabajo facturable aprobado.',
    'Rascunho de fatura criado para {periodStart} → {periodEnd}, o último período completo com trabalho faturável aprovado.',
  ],
  'action.billing.invoiceDraftExisting': [
    'Ya existe un borrador de factura.',
    'Já existe um rascunho de fatura.',
  ],
  'action.billing.invoiceAlreadyExists': [
    'Ya existe una factura para este flujo y periodo. Ábrela para revisar su estado.',
    'Já existe uma fatura para este fluxo e período. Abra-a para revisar seu estado.',
  ],
  'action.billing.creditNoteStateRestored': [
    'Estado de emisión de la nota de crédito restaurado.',
    'Estado de emissão da nota de crédito restaurado.',
  ],
  'action.billing.invoiceDraftExistingForPeriod': [
    'Se devolvió el borrador existente para {periodStart} → {periodEnd}.',
    'O rascunho existente foi devolvido para {periodStart} → {periodEnd}.',
  ],
  'action.billing.invoiceIssued': ['Factura emitida.', 'Fatura emitida.'],
  'action.billing.invoiceNumberPolicySaved': [
    'Política de numeración de facturas guardada.',
    'Política de numeração de faturas salva.',
  ],
  'action.billing.invoiceSent': [
    'Factura marcada como enviada manualmente.',
    'Fatura marcada como enviada manualmente.',
  ],
  'action.billing.invoiceUpdated': ['Factura actualizada.', 'Fatura atualizada.'],
  'action.billing.invoiceVoided': [
    'Factura anulada y registrada en la auditoría.',
    'Fatura anulada e registrada na auditoria.',
  ],
  'action.billing.jobsProcessed': [
    'Trabajos de facturación procesados.',
    'Tarefas de faturamento processadas.',
  ],
  'action.billing.legalEntityArchived': [
    'Entidad jurídica archivada.',
    'Entidade legal arquivada.',
  ],
  'action.billing.legalEntitySaved': ['Entidad jurídica guardada.', 'Entidade legal salva.'],
  'action.billing.issuerReady': [
    'Esta empresa ya puede facturar en {currency}.',
    'Esta empresa já pode faturar em {currency}.',
  ],
  'action.billing.streamSavedIssuerReady': [
    'Flujo de facturación guardado. Esta empresa ya puede facturar en {currency}.',
    'Fluxo de faturamento salvo. Esta empresa já pode faturar em {currency}.',
  ],
  'action.billing.setupSaved': ['Guardado.', 'Salvo.'],
  'action.billing.ratesSavedInvoicePending': [
    'Tarifas guardadas. Para facturar falta una empresa en {currency}.',
    'Tarifas salvas. Para faturar falta uma empresa em {currency}.',
  ],
  'action.billing.legalEntityUpdated': [
    'Entidad jurídica actualizada.',
    'Entidade legal atualizada.',
  ],
  'action.billing.paymentRecorded': ['Pago registrado.', 'Pagamento registrado.'],
  'action.billing.paymentReversed': [
    'Reversión del pago registrada.',
    'Estorno do pagamento registrado.',
  ],
  'action.billing.periodClosed': [
    'Período de facturación cerrado.',
    'Período de faturamento fechado.',
  ],
  'action.billing.ruleArchived': [
    'Regla de facturación archivada.',
    'Regra de faturamento arquivada.',
  ],
  'action.billing.ruleUpdated': [
    'Regla de facturación actualizada.',
    'Regra de faturamento atualizada.',
  ],
  'action.billing.streamSaved': ['Flujo de facturación guardado.', 'Fluxo de faturamento salvo.'],
  'action.billing.taxProfileArchived': ['Perfil fiscal archivado.', 'Perfil fiscal arquivado.'],
  'action.billing.taxProfileSaved': ['Perfil fiscal guardado.', 'Perfil fiscal salvo.'],
  'action.billing.taxProfileUpdated': ['Perfil fiscal actualizado.', 'Perfil fiscal atualizado.'],
  'action.billing.readiness.noBillableSources': [
    'El período seleccionado no tiene horas ni gastos facturables aprobados. Revisa sus registros pendientes o elige otro período explícitamente; la aplicación no cambiará las fechas por ti.',
    'O período selecionado não tem horas nem despesas faturáveis aprovadas. Revise os registros pendentes ou escolha outro período explicitamente; o aplicativo não mudará as datas por você.',
  ],
  'action.billing.readiness.periodCutoffMismatch': [
    'Las fechas no coinciden con la cadencia de este flujo (por ejemplo, semanal es lunes a domingo). Elige el período correcto; la aplicación no lo sustituirá automáticamente.',
    'As datas não coincidem com a cadência deste fluxo (por exemplo, semanal é segunda a domingo). Escolha o período correto; o aplicativo não o substituirá automaticamente.',
  ],
  'action.billing.readiness.pendingTimeSubmission': [
    'Hay horas en borrador o devueltas para cambios en este período. Revísalas y envíalas desde Horas; después completa la aprobación antes de crear la factura.',
    'Há horas em rascunho ou devolvidas para alterações neste período. Revise e envie em Horas; depois conclua a aprovação antes de criar a fatura.',
  ],
  'action.billing.readiness.pendingTimeApproval': [
    'Hay registros de horas de este período pendientes de aprobación. Apruébalos o recházalos en Aprobaciones y vuelve a crear el borrador.',
    'Há registros de horas deste período pendentes de aprovação. Aprove ou rejeite-os em Aprovações e crie o rascunho novamente.',
  ],
  'action.billing.readiness.pendingExpenseSubmission': [
    'Hay gastos en borrador o devueltos para cambios en este período. Quien los registró debe enviarlos desde Gastos; después completa la aprobación antes de crear la factura.',
    'Há despesas em rascunho ou devolvidas para alterações neste período. Quem as registrou deve enviá-las em Despesas; depois conclua a aprovação antes de criar a fatura.',
  ],
  'action.billing.readiness.pendingExpenseApproval': [
    'Hay gastos de este período pendientes de aprobación operativa o revisión financiera. Complétalas en Aprobaciones → Revisión financiera y vuelve a crear el borrador.',
    'Há despesas deste período pendentes de aprovação operacional ou revisão financeira. Conclua as etapas em Aprovações → Revisão financeira e crie o rascunho novamente.',
  ],
  'action.billing.readiness.missingTaxProfile': [
    'Este flujo de facturación no tiene perfil fiscal. Añádelo en Configuración financiera y vuelve a crear el borrador.',
    'Este fluxo de faturamento não tem perfil fiscal. Adicione-o em Configuração financeira e crie o rascunho novamente.',
  ],
  'action.billing.readiness.inactiveTaxProfile': [
    'El perfil fiscal de este flujo no está activo. Actívalo o asígnale uno activo en Configuración financiera.',
    'O perfil fiscal deste fluxo não está ativo. Ative-o ou atribua um ativo em Configuração financeira.',
  ],
  'action.billing.readiness.missingLegalEntity': [
    'Este flujo de facturación no tiene entidad jurídica. Asígnale una en Configuración financiera.',
    'Este fluxo de faturamento não tem entidade legal. Atribua uma em Configuração financeira.',
  ],
  'action.billing.readiness.archivedLegalEntity': [
    'La entidad jurídica de este flujo está archivada. Restaúrala o asígnale una activa en Configuración financiera.',
    'A entidade legal deste fluxo está arquivada. Restaure-a ou atribua uma ativa em Configuração financeira.',
  ],
  'action.billing.readiness.billingPeriodCurrencyClosed': [
    'Estas fechas son anteriores al cambio de moneda del proyecto y están cerradas.',
    'Estas datas são anteriores à mudança de moeda do projeto e estão fechadas.',
  ],
  'action.billing.readiness.legalEntityCurrencyMismatch': [
    'La moneda de la entidad jurídica no coincide con la del flujo. Corrígela en Configuración financiera.',
    'A moeda da entidade legal não coincide com a do fluxo. Corrija em Configuração financeira.',
  ],
  'action.billing.readiness.taxProfileCurrencyMismatch': [
    'La moneda del perfil fiscal no coincide con la del flujo. Corrígela en Configuración financiera.',
    'A moeda do perfil fiscal não coincide com a do fluxo. Corrija em Configuração financeira.',
  ],
  'action.billing.readiness.taxProfileLegalEntityMismatch': [
    'El perfil fiscal no pertenece a la entidad jurídica de este flujo. Reasígnalo en Configuración financiera.',
    'O perfil fiscal não pertence à entidade legal deste fluxo. Reatribua em Configuração financeira.',
  ],
  'action.billing.readiness.invalidPeriod': [
    'La fecha de fin es anterior a la de inicio. Elige un período válido.',
    'A data final é anterior à de início. Escolha um período válido.',
  ],
  'action.billing.readiness.invalidPeriodConfiguration': [
    'La cadencia de este flujo no puede calcular el período. Revisa la fecha de ancla o el día de corte en el flujo de facturación.',
    'A cadência deste fluxo não consegue calcular o período. Revise a data âncora ou o dia de corte no fluxo de faturamento.',
  ],
  'action.billing.readiness.missingFixedPrice': [
    'Este flujo de mano de obra con todo incluido no tiene precio fijo. Configúralo en el proyecto o en el flujo de facturación.',
    'Este fluxo de mão de obra com tudo incluído não tem preço fixo. Configure-o no projeto ou no fluxo de faturamento.',
  ],
  'action.billing.readiness.capExhausted': [
    'El tope de pedido de este proyecto ya se consumió. Ajusta el tope o factura otro flujo.',
    'O teto do pedido deste projeto já foi consumido. Ajuste o teto ou fatura outro fluxo.',
  ],
  'action.billing.readiness.missingClientRate': [
    'Hay horas aprobadas sin tarifa de cliente. Añade la tarifa laboral del cliente en Finanzas y vuelve a crear el borrador.',
    'Há horas aprovadas sem tarifa do cliente. Adicione a tarifa de mão de obra do cliente em Finanças e crie o rascunho novamente.',
  ],
  'action.billing.readiness.missingExpenseCurrencyConversion': [
    'Los gastos en otra moneda necesitan importes verificados en la moneda de facturación. Actualmente no se puede introducir una conversión aquí. Revisa la clasificación del gasto y del reembolso en Finanzas.',
    'Despesas em outra moeda precisam de valores verificados na moeda de faturamento. Atualmente não é possível informar uma conversão aqui. Revise a classificação da despesa e do reembolso em Finanças.',
  ],
  'action.billing.readiness.missingExpenseFinanceProjection': [
    'Hay gastos clasificados sin proyección financiera. Completa la clasificación comercial en Finanzas.',
    'Há despesas classificadas sem projeção financeira. Conclua a classificação comercial em Finanças.',
  ],
  'action.billing.readiness.customerSignoffRequired': [
    'Falta la conformidad del cliente para este período. Captúrala en el informe periódico del proyecto y vuelve a emitir.',
    'Falta a conformidade do cliente para este período. Capture-a no relatório periódico do projeto e emita novamente.',
  ],
  'action.billing.readiness.canonicalLegalEntityRevisionRequired': [
    'Este proyecto no tiene una revisión de entidad jurídica revisada para emitir. Asígnela en Configuración financiera.',
    'Este projeto não tem uma revisão de entidade legal revisada para emitir. Atribua-a em Configuração financeira.',
  ],
  'action.billing.readiness.missingInvoiceNumberPolicy': [
    'Falta la política de numeración de facturas aprobada. Configúrala en Facturación antes de emitir.',
    'Falta a política de numeração de faturas aprovada. Configure-a em Faturamento antes de emitir.',
  ],
  'action.billing.readiness.inactiveBillingConfiguration': [
    'El flujo de facturación o su configuración legal/fiscal no está activo. Revísalo en Configuración financiera.',
    'O fluxo de faturamento ou a configuração legal/fiscal não está ativo. Revise em Configuração financeira.',
  ],
  'action.billing.readiness.staleBillingConfiguration': [
    'La configuración de facturación o los registros de origen cambiaron. Revisa las condiciones vigentes; si la factura ya está aprobada, usa «Recalcular y revisar borrador» y vuelve a aprobarla.',
    'A configuração de faturamento ou os registros de origem mudaram. Revise as condições atuais; se a fatura já foi aprovada, use «Recalcular e revisar rascunho» e aprove-a novamente.',
  ],
  'action.conflict.billingPeriodIncomplete': [
    'Este período de facturación no está listo para un borrador. Revisa las causas abajo y corrígelas en Aprobaciones o Configuración financiera.',
    'Este período de faturamento não está pronto para um rascunho. Revise as causas abaixo e corrija-as em Aprovações ou Configuração financeira.',
  ],
  'action.conflict.reportNotEditable': [
    'El informe no se puede editar.',
    'O relatório não pode ser editado.',
  ],
  'action.documents.deleted': ['Documento eliminado.', 'Documento excluído.'],
  'action.documents.replaced': ['Versión corregida registrada.', 'Versão corrigida registrada.'],
  'action.documents.reclassified': ['Tipo de documento guardado.', 'Tipo de documento salvo.'],
  'action.documents.archived': ['Documento archivado.', 'Documento arquivado.'],
  'action.documents.restored': ['Documento restaurado.', 'Documento restaurado.'],
  'action.documents.email.queued': [
    'Correo con los archivos en cola. Todavía no se ha enviado.',
    'E-mail com os arquivos na fila. Ainda não foi enviado.',
  ],
  'action.documents.email.accepted': [
    'El servidor de correo ya aceptó este correo. No se envió otra vez.',
    'O servidor de e-mail já aceitou este e-mail. Não foi enviado de novo.',
  ],
  'action.documents.email.sending': [
    'El correo con los archivos se está enviando.',
    'O e-mail com os arquivos está sendo enviado.',
  ],
  'action.documents.email.retrying': [
    'Error de envío. El sistema reintentará automáticamente.',
    'Erro no envio. O sistema tentará novamente automaticamente.',
  ],
  'action.documents.email.failed': [
    'El envío falló y requiere intervención del administrador.',
    'O envio falhou e requer ação do administrador.',
  ],
  'action.validation.documentArchive': [
    'El motivo es opcional. Puedes usar hasta 500 caracteres.',
    'O motivo é opcional. Use até 500 caracteres.',
  ],
  'action.documents.uploaded': ['Documento cargado.', 'Documento enviado.'],
  'action.expense.draftSaved': ['Borrador de gasto guardado.', 'Rascunho de despesa salvo.'],
  'action.expense.removedOrVoided': [
    'Registro de gasto eliminado o anulado.',
    'Registro de despesa excluído ou anulado.',
  ],
  'action.expense.crewDraftWithdrawn': [
    'Borrador de gasto de cuadrilla retirado.',
    'Rascunho de despesa da equipe retirado.',
  ],
  'action.expense.submitted': ['Gasto enviado.', 'Despesa enviada.'],
  'action.finance.assignmentRateOverrideSaved': [
    'Excepción de tarifa de asignación guardada.',
    'Substituição da tarifa da atribuição salva.',
  ],
  'action.finance.clientLaborRateDeactivated': [
    'Tarifa laboral del cliente desactivada.',
    'Taxa de mão de obra do cliente desativada.',
  ],
  'action.finance.clientLaborRateSaved': [
    'Tarifa laboral del cliente guardada.',
    'Taxa de mão de obra do cliente salva.',
  ],
  'action.finance.clientLaborRateSuperseded': [
    'Tarifa laboral del cliente sustituida.',
    'Taxa de mão de obra do cliente substituída.',
  ],
  'action.finance.compensationRuleDeactivated': [
    'Regla de compensación desactivada.',
    'Regra de remuneração desativada.',
  ],
  'action.finance.compensationRuleSaved': [
    'Regla de compensación guardada.',
    'Regra de remuneração salva.',
  ],
  'action.finance.payIntervalSaved': [
    'Frecuencia de pago guardada.',
    'Frequência de pagamento salva.',
  ],
  'action.finance.payCurrencySaved': ['Moneda de pago guardada.', 'Moeda de pagamento salva.'],
  'action.finance.billingIntervalSaved': [
    'Frecuencia de facturación guardada.',
    'Frequência de faturamento salva.',
  ],
  'action.finance.compensationRuleSuperseded': [
    'Regla de compensación sustituida.',
    'Regra de remuneração substituída.',
  ],
  'action.finance.compensationSettled': ['Compensación liquidada.', 'Remuneração liquidada.'],
  'action.finance.internalCostRuleDeactivated': [
    'Regla de coste interno desactivada.',
    'Regra de custo interno desativada.',
  ],
  'action.finance.internalCostRuleSaved': [
    'Regla de coste interno guardada.',
    'Regra de custo interno salva.',
  ],
  'action.finance.internalCostRuleSuperseded': [
    'Regla de coste interno sustituida.',
    'Regra de custo interno substituída.',
  ],
  'action.finance.projectLegalEntityAssigned': [
    'Autoridad emisora del proyecto guardada.',
    'Autoridade emissora do projeto salva.',
  ],
  'action.validation.projectLegalEntityAssignment': [
    'La asignación de la autoridad emisora del proyecto no es válida.',
    'A atribuição da autoridade emissora do projeto é inválida.',
  ],
  'action.validation.invalid': ['Revisa los datos enviados.', 'Revise os dados enviados.'],
  'action.validation.invalidForm': [
    'Revisa los campos del formulario.',
    'Revise os campos do formulário.',
  ],
  'action.validation.invoiceIdRequired': [
    'Se requiere el identificador de la factura.',
    'O identificador da fatura é obrigatório.',
  ],
  'action.validation.missingEmails': [
    'Añade al menos una dirección de correo.',
    'Adicione pelo menos um endereço de e-mail.',
  ],
  'action.validation.missingUsername': ['Añade un alias de cuenta.', 'Adicione um alias de conta.'],
  'action.finance.reimbursementRecorded': ['Reembolso registrado.', 'Reembolso registrado.'],
  'action.navigation.wrongSection': ['Sección incorrecta.', 'Seção incorreta.'],
  'action.notifications.markedAllRead': [
    'Todas las notificaciones se marcaron como leídas.',
    'Todas as notificações foram marcadas como lidas.',
  ],
  'action.notifications.markedRead': [
    'Notificación marcada como leída.',
    'Notificação marcada como lida.',
  ],
  'action.planning.assignmentPublished': ['Asignación publicada.', 'Atribuição publicada.'],
  'action.planning.assignmentUpdated': ['Asignación actualizada.', 'Atribuição atualizada.'],
  'action.planning.assignmentCancelled': ['Asignación cancelada.', 'Atribuição cancelada.'],
  'action.planning.workerNotAssigned': [
    'El trabajador no está asignado a este proyecto durante todo el turno. Revisa las fechas o asígnalo al proyecto.',
    'O trabalhador não está atribuído a este projeto durante todo o turno. Revise as datas ou atribua-o ao projeto.',
  ],
  'action.planning.workerOverlap': [
    'El trabajador ya tiene otro turno que se solapa con este horario.',
    'O trabalhador já tem outro turno que se sobrepõe a este horário.',
  ],
  'action.planning.workerUnavailable': [
    'El trabajador figura como no disponible durante este turno.',
    'O trabalhador está indisponível durante este turno.',
  ],
  'action.planning.invalidWindow': [
    'La fecha y hora de fin deben ser posteriores al inicio.',
    'A data e hora de fim devem ser posteriores ao início.',
  ],
  'action.planning.invalidMinutes': [
    'Introduce horas planificadas entre 0 y 168.',
    'Informe horas planejadas entre 0 e 168.',
  ],
  'action.planning.changed': [
    'Esta asignación cambió mientras la editabas. Recarga y vuelve a revisar sus datos.',
    'Esta atribuição mudou enquanto você a editava. Recarregue e revise os dados.',
  ],
  'action.planning.alreadyCancelled': [
    'Esta asignación ya está cancelada.',
    'Esta atribuição já foi cancelada.',
  ],
  'action.planning.assignmentNotFound': [
    'No se encontró la asignación en tu ámbito de acceso.',
    'A atribuição não foi encontrada no seu escopo de acesso.',
  ],
  'action.planning.projectUnavailable': [
    'Este proyecto no admite nuevos turnos en su estado actual.',
    'Este projeto não aceita novos turnos em seu estado atual.',
  ],
  'action.planning.availabilitySaved': ['Disponibilidad guardada.', 'Disponibilidade salva.'],
  'action.planning.skillDeleted': ['Especialidad eliminada.', 'Especialidade excluída.'],
  'action.planning.skillSaved': ['Especialidad guardada.', 'Especialidade salva.'],
  'action.planning.skillUpdated': ['Especialidad actualizada.', 'Especialidade atualizada.'],
  'action.planning.workerSkillDeleted': [
    'Especialidad del trabajador eliminada.',
    'Especialidade do trabalhador excluída.',
  ],
  'action.planning.workerSkillUpdated': [
    'Especialidad del trabajador actualizada.',
    'Especialidade do trabalhador atualizada.',
  ],
  'action.projects.assignmentCreated': ['Asignación creada.', 'Atribuição criada.'],
  'action.projects.assignmentCreatedWithFinance': [
    'Asignación creada con el coste interno y la remuneración del trabajador para este proyecto.',
    'Atribuição criada com o custo interno e a remuneração do trabalhador para este projeto.',
  ],
  'action.projects.assignmentDeleted': ['Asignación eliminada.', 'Atribuição excluída.'],
  'action.projects.assignmentUpdated': ['Asignación actualizada.', 'Atribuição atualizada.'],
  'action.projects.clientArchived': ['Cliente archivado.', 'Cliente arquivado.'],
  'action.projects.clientContactArchived': ['Contacto archivado.', 'Contato arquivado.'],
  'action.projects.clientContactDeleted': [
    'Contacto del cliente eliminado.',
    'Contato do cliente excluído.',
  ],
  'action.projects.clientContactRestored': ['Contacto restaurado.', 'Contato restaurado.'],
  'action.projects.clientContactSaved': [
    'Contacto del cliente guardado.',
    'Contato do cliente salvo.',
  ],
  'action.projects.clientContactUpdated': [
    'Contacto del cliente actualizado.',
    'Contato do cliente atualizado.',
  ],
  'action.projects.clientCreated': ['Cliente creado.', 'Cliente criado.'],
  'action.projects.clientUpdated': ['Cliente actualizado.', 'Cliente atualizado.'],
  'action.projects.milestoneDraftSaved': ['Borrador de hito guardado.', 'Rascunho de marco salvo.'],
  'action.projects.milestoneSubmitted': ['Hito enviado.', 'Marco enviado.'],
  'action.projects.projectCreated': ['Proyecto creado.', 'Projeto criado.'],
  'action.projects.clientDeleted': ['Cliente eliminado.', 'Cliente excluído.'],
  'action.projects.projectDeleted': ['Proyecto eliminado.', 'Projeto excluído.'],
  'action.projects.projectUpdated': ['Proyecto actualizado.', 'Projeto atualizado.'],
  'action.projects.scheduleSaved': ['Calendario guardado.', 'Cronograma salvo.'],
  'action.reports.autosaved': [
    'Informe guardado automáticamente.',
    'Relatório salvo automaticamente.',
  ],
  'action.reports.correctionDraftCreated': [
    'Borrador de corrección creado.',
    'Rascunho de correção criado.',
  ],
  'action.reports.correctionDraftWithdrawn': [
    'Borrador de corrección retirado. Ya puedes crear uno nuevo.',
    'Rascunho de correção retirado. Já pode criar um novo.',
  ],
  'action.reports.changesSaved': [
    'Cambios guardados. Envía el informe para revisión cuando esté listo.',
    'Alterações salvas. Envie o relatório para revisão quando estiver pronto.',
  ],
  'action.validation.correctionDraft': [
    'Revisa los campos corregidos y cambia al menos un dato operativo.',
    'Revise os campos corrigidos e altere pelo menos um dado operacional.',
  ],
  'action.reports.dailyDraftSaved': [
    'Borrador de informe diario guardado.',
    'Rascunho de relatório diário salvo.',
  ],
  'action.reports.draftDeleted': [
    'Borrador de informe eliminado.',
    'Rascunho de relatório excluído.',
  ],
  'action.reports.periodReportAlreadyApproved': [
    'El informe del período ya está aprobado.',
    'O relatório do período já está aprovado.',
  ],
  'action.reports.periodReportApproved': [
    'Informe del período aprobado.',
    'Relatório do período aprovado.',
  ],
  'action.reports.periodReportsRefreshed': [
    'Informes del período actualizados.',
    'Relatórios do período atualizados.',
  ],
  'action.reports.customerSignoffInvalidated': [
    'Conformidad del cliente invalidada.',
    'Conformidade do cliente invalidada.',
  ],
  'action.reports.customerSignoffRecorded': [
    'Conformidad del cliente registrada.',
    'Conformidade do cliente registrada.',
  ],
  'action.reports.customerSignoffEvidenceAttached': [
    'Evidencia de copia firmada adjuntada a la conformidad histórica.',
    'Evidência de cópia assinada anexada à conformidade histórica.',
  ],
  'action.validation.periodReportApproval': [
    'Se requiere una vinculación válida con la instantánea del informe del período.',
    'É necessário um vínculo válido com o instantâneo do relatório do período.',
  ],
  'action.validation.customerSignoff': [
    'Completa los datos de conformidad del cliente.',
    'Preencha os dados de conformidade do cliente.',
  ],
  'action.validation.customerSignoffInvalidation': [
    'Indica la conformidad y el motivo de invalidación.',
    'Informe a conformidade e o motivo da invalidação.',
  ],
  'action.reports.submitted': ['Informe enviado para revisión.', 'Relatório enviado para revisão.'],
  'action.reports.technicalChangeDraftSaved': [
    'Borrador de cambio técnico guardado.',
    'Rascunho de alteração técnica salvo.',
  ],
  'action.reports.technicalChangeSubmitted': [
    'Cambio técnico enviado para revisión.',
    'Alteração técnica enviada para revisão.',
  ],
  'action.reports.technicalDraftSaved': [
    'Borrador de informe PLC guardado.',
    'Rascunho de relatório PLC salvo.',
  ],
  'action.time.draftSaved': ['Borrador de horas guardado.', 'Rascunho de horas salvo.'],
  'action.time.batchDraftsSaved': [
    'Horas guardadas. Aún no se enviaron a aprobación.',
    'Horas salvas. Ainda não foram enviadas para aprovação.',
  ],
  'action.time.expenseDraftsSaved': [
    'Borradores de horas y gasto guardados.',
    'Rascunhos de horas e despesa salvos.',
  ],
  'action.time.draftUpdated': ['Borrador de horas actualizado.', 'Rascunho de horas atualizado.'],
  'action.time.layoutCopied': [
    '{created} borradores de estructura con cero horas añadidos para la semana del {targetWeekStart}.',
    '{created} rascunhos de estrutura com zero horas adicionados para a semana de {targetWeekStart}.',
  ],
  'action.time.layoutNothingAdded': [
    'No se copiaron registros aptos de la semana del {sourceWeekStart} a la del {targetWeekStart}. Revisa las asignaciones y los borradores existentes.',
    'Nenhum registro elegível da semana de {sourceWeekStart} foi copiado para a semana de {targetWeekStart}. Confira as atribuições e os rascunhos existentes.',
  ],
  'action.time.removedOrVoided': [
    'Registro de horas eliminado o anulado.',
    'Registro de horas excluído ou anulado.',
  ],
  'action.time.hoursDeleted': ['Horas eliminadas.', 'Horas excluídas.'],
  'action.time.submitted': ['Registro de horas enviado.', 'Registro de horas enviado.'],
  'action.time.sheetAttached': [
    'Hoja firmada adjuntada a la semana.',
    'Folha assinada anexada à semana.',
  ],
  'action.time.sheetRemoved': [
    'Hoja firmada quitada de la semana.',
    'Folha assinada removida da semana.',
  ],
  'action.time.savedAndApproved': [
    '{count} registros de horas guardados y aprobados ({hours} h).',
    '{count} registros de horas salvos e aprovados ({hours} h).',
  ],
  'action.time.weekSubmitted': [
    'Semana enviada a aprobación: {timeSubmitted} registros de horas y {mealsSubmitted} gastos de comida.',
    'Semana enviada para aprovação: {timeSubmitted} registros de horas e {mealsSubmitted} despesas de refeição.',
  ],
  'action.time.weekSent': [
    'Semana enviada: {days} días, {hours} h.',
    'Semana enviada: {days} dias, {hours} h.',
  ],
  'action.time.weekSentOneDay': [
    'Semana enviada: 1 día, {hours} h.',
    'Semana enviada: 1 dia, {hours} h.',
  ],
  'action.time.weekSentPlain': ['Semana enviada a aprobación.', 'Semana enviada para aprovação.'],
  'action.expense.weekSubmittedOne': [
    '1 gasto enviado a revisión.',
    '1 despesa enviada para revisão.',
  ],
};

const validationEntities: Record<string, readonly [string, string]> = {
  accountStatus: ['el estado de la cuenta', 'o status da conta'],
  accountingPeriod: ['el período contable', 'o período contábil'],
  approvalDecision: ['la decisión de aprobación', 'a decisão de aprovação'],
  assignmentFields: ['la asignación', 'a atribuição'],
  assignmentIdRequired: ['la asignación', 'a atribuição'],
  assignmentOverride: ['la excepción de tarifa', 'a substituição da tarifa'],
  availabilityFields: ['la disponibilidad', 'a disponibilidade'],
  billingPeriod: ['el período de facturación', 'o período de faturamento'],
  billingRuleIdRequired: ['la regla de facturación', 'a regra de faturamento'],
  billingStream: ['el flujo de facturación', 'o fluxo de faturamento'],
  clientFields: ['el cliente', 'o cliente'],
  clientIdRequired: ['el cliente', 'o cliente'],
  clientLaborRate: ['la tarifa laboral del cliente', 'a taxa de mão de obra do cliente'],
  clientLaborRateId: ['la tarifa laboral del cliente', 'a taxa de mão de obra do cliente'],
  compensationRule: ['la regla de compensación', 'a regra de remuneração'],
  compensationRuleId: ['la regla de compensación', 'a regra de remuneração'],
  contactFields: ['el contacto', 'o contato'],
  contactIdRequired: ['el contacto', 'o contato'],
  correctionDraft: ['el borrador de corrección', 'o rascunho de correção'],
  dailyReportFields: ['el informe diario', 'o relatório diário'],
  documentContent: ['el documento', 'o documento'],
  documentIdRequired: ['el documento', 'o documento'],
  documentMetadata: ['los metadatos del documento', 'os metadados do documento'],
  documentPath: ['el documento', 'o documento'],
  documentRequired: ['el documento', 'o documento'],
  documentSensitivity: ['la sensibilidad del documento', 'a sensibilidade do documento'],
  documentTypeOrSize: ['el documento', 'o documento'],
  draftDelete: ['la eliminación del borrador', 'a exclusão do rascunho'],
  expenseFields: ['el gasto', 'a despesa'],
  expenseRecord: ['el registro de gasto', 'o registro de despesa'],
  financeDecision: ['la decisión financiera', 'a decisão financeira'],
  fixedAmount: ['el importe fijo', 'o valor fixo'],
  internalCostRule: ['la regla de coste interno', 'a regra de custo interno'],
  internalCostRuleId: ['la regla de coste interno', 'a regra de custo interno'],
  invitation: ['la invitación', 'o convite'],
  invoice: ['la factura', 'a fatura'],
  invoiceAdjustment: ['el ajuste de factura', 'o ajuste da fatura'],
  invoiceNumberPolicyFields: ['la política de numeración', 'a política de numeração'],
  invoiceSend: ['el envío de la factura', 'o envio da fatura'],
  invoiceVoid: ['la anulación de la factura', 'a anulação da fatura'],
  legalEntityFields: ['la entidad jurídica', 'a entidade legal'],
  legalEntityIdRequired: ['la entidad jurídica', 'a entidade legal'],
  lifecycleFields: ['el cambio de estado', 'a mudança de estado'],
  milestoneDecision: ['la decisión del hito', 'a decisão do marco'],
  milestoneDecisionType: ['el tipo de decisión', 'o tipo de decisão'],
  milestoneFields: ['el hito', 'o marco'],
  milestoneRecord: ['el registro del hito', 'o registro do marco'],
  notificationIdRequired: ['la notificación', 'a notificação'],
  payment: ['el pago', 'o pagamento'],
  planningFields: ['la planificación', 'o planejamento'],
  projectFields: ['el proyecto', 'o projeto'],
  projectIdRequired: ['el proyecto', 'o projeto'],
  projectReportingPeriod: [
    'el período de informes del proyecto',
    'o período de relatórios do projeto',
  ],
  receiptContent: ['el recibo', 'o recibo'],
  receiptPath: ['el recibo', 'o recibo'],
  receiptTypeOrSize: ['el recibo', 'o recibo'],
  reimbursement: ['el reembolso', 'o reembolso'],
  replacementClientLaborRate: ['la tarifa laboral sustituta', 'a taxa de mão de obra substituta'],
  replacementCompensationRule: [
    'la regla de compensación sustituta',
    'a regra de remuneração substituta',
  ],
  replacementInternalCostRule: [
    'la regla de coste interno sustituta',
    'a regra de custo interno substituta',
  ],
  report: ['el informe', 'o relatório'],
  reportAutosaveRequest: [
    'la solicitud de guardado automático',
    'a solicitação de salvamento automático',
  ],
  reportDecision: ['la decisión del informe', 'a decisão do relatório'],
  scheduleFields: ['el calendario', 'o cronograma'],
  settlementPeriod: ['el período de liquidación', 'o período de liquidação'],
  skillFields: ['la especialidad', 'a especialidade'],
  skillIdRequired: ['la especialidad', 'a especialidade'],
  taxProfileFields: ['el perfil fiscal', 'o perfil fiscal'],
  taxProfileIdRequired: ['el perfil fiscal', 'o perfil fiscal'],
  technicalChange: ['el cambio técnico', 'a alteração técnica'],
  technicalChangeDecision: ['la decisión del cambio técnico', 'a decisão da alteração técnica'],
  technicalChangeFields: ['el cambio técnico', 'a alteração técnica'],
  technicalReportFields: ['el informe técnico', 'o relatório técnico'],
  timeFields: ['el registro de horas', 'o registro de horas'],
  timeRecord: ['el registro de horas', 'o registro de horas'],
  timeSourceWeekDifferent: ['la semana del registro de horas', 'a semana do registro de horas'],
  workerProfile: ['el perfil del trabajador', 'o perfil do colaborador'],
  workerSkillFields: ['la especialidad del trabajador', 'a especialidade do colaborador'],
  workerSkillIdsRequired: ['el trabajador y la especialidad', 'o trabalhador e a especialidade'],
};

function validationMessage(locale: 'es' | 'pt', suffix: string): string {
  const entity = validationEntities[suffix];
  if (!entity) {
    return locale === 'es'
      ? 'No se pudo validar la solicitud.'
      : 'Não foi possível validar a solicitação.';
  }
  const label = entity[locale === 'es' ? 0 : 1];
  const withPreposition =
    locale === 'es'
      ? label
          .replace(/^el /, 'del ')
          .replace(/^la /, 'de la ')
          .replace(/^los /, 'de los ')
          .replace(/^las /, 'de las ')
      : label
          .replace(/^o /, 'do ')
          .replace(/^a /, 'da ')
          .replace(/^os /, 'dos ')
          .replace(/^as /, 'das ');
  if (suffix.endsWith('IdRequired')) {
    return locale === 'es'
      ? `Se requiere el identificador ${withPreposition}.`
      : `O identificador ${withPreposition} é obrigatório.`;
  }
  if (suffix.endsWith('Fields')) {
    return locale === 'es'
      ? `Completa los campos ${withPreposition}.`
      : `Preencha os campos ${withPreposition}.`;
  }
  if (suffix.endsWith('TypeOrSize')) {
    return locale === 'es'
      ? `El tipo o tamaño ${withPreposition} no es válido.`
      : `O tipo ou tamanho ${withPreposition} não é válido.`;
  }
  if (suffix.endsWith('Content')) {
    return locale === 'es'
      ? `El contenido ${withPreposition} no es válido.`
      : `O conteúdo ${withPreposition} não é válido.`;
  }
  if (suffix.endsWith('Path')) {
    return locale === 'es'
      ? `La ruta ${withPreposition} no es válida.`
      : `O caminho ${withPreposition} não é válido.`;
  }
  if (suffix === 'accountingPeriod') {
    return locale === 'es'
      ? 'Indica una fecha de inicio igual o anterior a la de fin. Si dejas las fechas vacías, se usa el mes completo anterior.'
      : 'Informe uma data inicial igual ou anterior à final. Se deixar as datas vazias, usa-se o mês completo anterior.';
  }
  if (suffix === 'timeSourceWeekDifferent') {
    return locale === 'es'
      ? 'La semana del registro de horas debe coincidir con la semana seleccionada.'
      : 'A semana do registro de horas deve coincidir com a semana selecionada.';
  }
  if (suffix === 'milestoneDecisionType') {
    return locale === 'es'
      ? 'Selecciona el tipo de decisión del hito.'
      : 'Selecione o tipo de decisão do marco.';
  }
  return locale === 'es'
    ? `Revisa los datos ${withPreposition}.`
    : `Revise os dados ${withPreposition}.`;
}

function actionMessage(locale: 'es' | 'pt', key: string): string {
  const direct = actionExact[key]?.[locale === 'es' ? 0 : 1];
  if (direct) return direct;
  const suffix = key.slice('action.'.length);
  if (suffix.startsWith('billing.accountingPack.')) {
    const state = suffix.split('.').at(-1) ?? 'queued';
    const stateText =
      locale === 'es'
        ? ({ failed: 'con errores', processing: 'procesando', queued: 'en cola', ready: 'listo' }[
            state
          ] ?? 'en cola')
        : ({ failed: 'com falha', processing: 'processando', queued: 'na fila', ready: 'pronto' }[
            state
          ] ?? 'na fila');
    return locale === 'es'
      ? `Paquete contable {packId} ${stateText}.`
      : `Pacote contábil {packId} ${stateText}.`;
  }
  if (suffix.startsWith('validation.'))
    return validationMessage(locale, suffix.slice('validation.'.length));
  return locale === 'es' ? 'La acción no se pudo completar.' : 'Não foi possível concluir a ação.';
}

function englishActionMessage(key: string): string {
  const emailMessages: Record<string, string> = {
    'action.billing.invoiceEmail.uncertain':
      'Delivery uncertain; check mail server before retrying. No automatic retry.',
    'action.billing.invoiceEmail.declined': 'Email not sent',
    'action.billing.invoiceEmail.sending': 'Email delivery is in progress.',
    'action.billing.invoiceEmail.queued': 'Invoice email queued. It has not been sent yet.',
    'action.billing.invoiceEmail.accepted':
      'SMTP server accepted the email. Inbox delivery is not confirmed.',
    'action.billing.invoiceEmail.failed': 'Email failed; administrator action required.',
    'action.billing.invoiceEmail.retrying': 'Email delivery error; automatic retry pending.',
    'action.billing.invoiceSent': 'Invoice marked as sent manually.',
    'action.billing.invoiceAlreadySent': 'Invoice already marked as sent.',
  };
  if (emailMessages[key]) return emailMessages[key];
  const suffix = key.slice('action.'.length);
  const exactEnglish: Record<string, string> = {
    'action.management.changed':
      'This record changed. Your entries remain in this form. Compare them with the current record before applying your changes again.',
    'action.management.planningOverlap':
      'This time window overlaps another assignment. Review the worker’s schedule and choose another time window.',
    'action.management.workerUnavailable':
      'The worker is unavailable during this time window. Choose another time window or review the worker’s availability.',
    'action.management.linkedMilestoneInvoice':
      'This milestone is linked to an invoice. Open the linked invoice and review its correction options before changing the milestone.',
    'action.management.finalReport':
      'This change belongs to a finalized report. Open the report and use a versioned correction.',
    'action.management.billingLinked':
      'This record is linked to billing. Manage the invoice before changing its sources.',
    'action.management.invoiceSource':
      'This record is an invoice source. Manage the invoice first.',
    'action.management.correctionHistory':
      'This record belongs to a correction history. Use the correction workflow.',
    'action.management.financialHistory':
      'This record has financial history. Use a financial correction.',
    'action.management.periodReport':
      'This record is included in a period report. Manage the report before changing its sources.',
    'action.management.reimbursement':
      'This expense has a reimbursement. Reverse or adjust the payment first.',
    'action.management.classificationHistory':
      'This expense has a financial classification history. Use a financial correction.',
    'action.management.settlement':
      'This time is included in a settlement. Adjust the settlement first.',
    'action.management.technicalChanges':
      'This report has technical changes. Manage those changes first.',
    'action.management.committedAttachments':
      'This report has committed attachments. Open the report and use a versioned correction.',
    'action.management.alreadyDraft':
      'This record is already a draft. Open the record to edit it directly.',
    'action.management.reason': 'The reason is optional. Use up to 2,000 characters.',
    'action.management.windowOrder':
      'The end must be after the start. Change the start or end date and time.',
    'action.management.activeWorker': 'Select an active worker or project manager.',
    'action.management.assignmentWindow':
      'The project assignment does not cover this time window. Choose dates within the assignment or update the assignment first.',
    'action.management.reportProject':
      'Select a technical report from the chosen project, or change the project.',
    'action.management.safetyEvidence':
      'This change affects safety. Complete the validation and rollback information before saving.',
    'action.management.amount': 'Enter a positive amount with no more than two decimal places.',
    'action.management.plannedMinutes': 'Enter planned hours greater than 0 and no more than 168.',
    'action.management.projectNotFound':
      'The project is no longer available. Select a current project.',
    'action.management.recordNotFound':
      'The record is no longer available. Return to the record list and select an existing record.',
    'action.management.invalidField': 'Check {fieldLabel}: complete it with a valid value.',
    'action.success': 'Changes saved.',
    'action.error.unauthenticated': 'Sign in again to continue.',
    'action.error.forbidden': 'You do not have permission to perform this action.',
    'action.navigation.wrongSection': 'This action is not available in this section.',
    'action.validation.invitation': 'Invalid invitation.',
    'action.validation.accountStatus': 'Invalid account status change.',
    'action.validation.workerProfile': 'Invalid worker profile data.',
    'action.error.conflict': 'This action conflicts with the current record state.',
    'action.billing.invoiceAlreadyIssued': 'Invoice {invoiceNumber} was already issued',
    'action.billing.paymentAlreadyRecorded': 'This payment was already recorded',
    'action.access.workerProfile.updated': 'Worker profile updated.',
    'action.validation.invalidForm': 'Invalid form.',
    'action.validation.missingEmails': 'No email accounts selected.',
    'action.validation.invalid': 'Check the submitted values.',
    'action.validation.missingUsername': 'Username is required.',
    'action.access.localAccount.withMailbox': 'Portal access and linked mailbox created.',
    'action.access.localAccount.provisioned': 'Local portal access created.',
    'action.access.denied': 'You do not have permission to perform this action.',
    'action.validation.localProvision': 'Check local access and supplier fields.',
    'action.access.mailbox.createdLinkPending':
      'The mailbox was created in Stalwart, but its portal link is pending. Retry the same creation to finish linking it; a second mailbox will not be created.',
    'action.access.mailboxes.provisioned': 'Mailbox directory synchronized.',
    'action.access.accountStatus.updated': 'Account status updated.',
    'action.access.mailbox.passwordUpdated': 'Mailbox password updated.',
    'action.access.password.reset':
      'New password saved for the portal and Webmail. The person was signed out everywhere.',
    'action.access.password.initial':
      'First password saved. The person can now sign in with their email address.',
    'action.access.password.resetPortal':
      'New portal password saved. The person was signed out everywhere.',
    'action.access.password.changed':
      'Password changed. Use the new password for both the portal and Webmail.',
    'action.access.password.changedPortal':
      'Password changed. Use the new password next time you sign in.',
    'action.access.mailbox.destroyed': 'Mailbox deleted; portal account preserved.',
    'action.validation.approvalDecision': 'Invalid approval decision.',
    'action.approval.decisionRecorded': 'Decision recorded.',
    'action.validation.financeDecision': 'Invalid finance decision.',
    'action.approval.financeReviewRecorded': 'Finance review recorded.',
    'action.approval.expenseClassificationRequired':
      'Classify this expense in Finance before recording Finance review.',
    'action.finance.projectIssuingAuthorityRequired':
      'Set a project issuing authority effective on this expense date before classifying it.',
    'action.validation.billingStream': 'Invalid billing stream.',
    'action.billing.streamSaved': 'Billing stream saved.',
    'action.validation.legalEntityFields': 'Check legal entity fields.',
    'action.billing.legalEntitySaved': 'Legal entity saved.',
    'action.billing.issuerReady': 'This company can now invoice in {currency}.',
    'action.billing.streamSavedIssuerReady':
      'Billing stream saved. This company can now invoice in {currency}.',
    'action.billing.setupSaved': 'Saved.',
    'action.billing.ratesSavedInvoicePending':
      'Rates are saved. Invoices need a company in {currency}.',
    'action.validation.invoiceNumberPolicyFields': 'Check invoice-number policy fields.',
    'action.billing.invoiceNumberPolicySaved': 'Invoice-number policy saved.',
    'action.validation.taxProfileFields': 'Check tax profile fields.',
    'action.billing.taxProfileSaved': 'Tax profile saved.',
    'action.validation.billingRuleIdRequired': 'Billing Rule ID required.',
    'action.validation.fixedAmount': 'Fixed amount must be a non-negative exact amount.',
    'action.billing.ruleUpdated': 'Billing rule updated.',
    'action.billing.ruleArchived': 'Billing rule archived.',
    'action.validation.legalEntityIdRequired': 'Legal Entity ID required.',
    'action.billing.legalEntityUpdated': 'Legal entity updated.',
    'action.billing.legalEntityArchived': 'Legal entity archived.',
    'action.validation.taxProfileIdRequired': 'Tax Profile ID required.',
    'action.billing.taxProfileUpdated': 'Tax profile updated.',
    'action.billing.taxProfileArchived': 'Tax profile archived.',
    'action.validation.billingPeriod': 'Invalid billing period.',
    'action.validation.invoiceAdjustment': 'Invalid invoice adjustment.',
    'action.billing.invoiceAdjustmentCreated': 'Adjustment draft created.',
    'action.validation.invoice': 'Invalid invoice.',
    'action.billing.invoiceApproved': 'Invoice approved.',
    'action.billing.invoiceDeleted': 'Invoice deleted.',
    'action.validation.payment': 'Invalid payment.',
    'action.billing.paymentRecorded': 'Payment recorded.',
    'action.billing.periodClosed': 'Billing period closed and sources locked.',
    'action.validation.invoiceVoid': 'Invalid void request.',
    'action.billing.invoiceVoided': 'Invoice voided with audit trail.',
    'action.validation.invoiceSend': 'Invalid send request.',
    'action.billing.accountingPackFinalized': 'Accounting Pack marked final.',
    'action.validation.invoiceIdRequired': 'Invoice ID required.',
    'action.billing.invoiceUpdated': 'Invoice draft details updated.',
    'action.validation.documentSensitivity': 'Document classification is invalid.',
    'action.validation.documentRequired': 'Choose a private document to upload.',
    'action.validation.documentMetadata': 'Project, artifact type and description are required.',
    'action.validation.documentTypeOrSize': 'Unsupported document type or size over 50 MB.',
    'action.validation.documentContent':
      'Document filename or content does not match its declared type.',
    'action.error.financeRoleRequired': 'Finance document access required.',
    'action.validation.documentPath': 'Invalid private document path.',
    'action.documents.uploaded': 'Private document uploaded and hash-registered.',
    'action.validation.documentIdRequired': 'Document ID required.',
    'action.documents.deleted': 'Document deleted.',
    'action.documents.replaced': 'Corrected version registered.',
    'action.documents.reclassified': 'Document type saved.',
    'action.documents.archived': 'Document archived.',
    'action.documents.restored': 'Document restored.',
    'action.documents.email.queued': 'Email with the files queued. It has not been sent yet.',
    'action.documents.email.accepted': 'The mail server already accepted this email. It was not sent again.',
    'action.documents.email.sending': 'The email with the files is being sent.',
    'action.documents.email.retrying': 'Email delivery error; automatic retry pending.',
    'action.documents.email.failed': 'Email failed; administrator action required.',
    'action.validation.documentArchive': 'The reason is optional. Use up to 500 characters.',
    'action.validation.expenseFields': 'Check expense fields.',
    'action.validation.receiptTypeOrSize': 'Receipt must be JPG, PNG or PDF under 10 MB.',
    'action.validation.receiptContent':
      'Receipt filename or content does not match its declared file type.',
    'action.validation.receiptPath': 'Invalid receipt path.',
    'action.expense.weekSubmitted': '{submitted} expenses sent for review.',
    'action.expense.weekSubmittedOne': '1 expense sent for review.',
    'action.expense.weekDraftsSaved':
      '{created} expenses saved as drafts. Send them for approval when ready.',
    'action.expense.weekDraftsSavedOne':
      '1 expense saved as a draft. Send it for approval when ready.',
    'action.validation.unusedIssuerReplacement': 'Review the replacement issuing authority fields.',
    'action.expense.draftSaved': 'Expense draft saved.',
    'action.expense.draftAlreadySaved': 'Expense draft already saved. No duplicate was created.',
    'action.expense.weekDraftsAlreadySaved':
      'These expenses were already saved. Nothing was duplicated.',
    'action.validation.expenseRecord': 'Invalid expense record.',
    'action.expense.submitted': 'Expense submitted.',
    'action.reports.draftDeleted': 'Draft deleted.',
    'action.validation.compensationRule': 'Invalid compensation rule.',
    'action.finance.compensationRuleSaved': 'Worker compensation rule saved.',
    'action.finance.payIntervalSaved': 'Pay interval saved.',
    'action.finance.payCurrencySaved': 'Pay currency saved.',
    'action.finance.billingIntervalSaved': 'Invoice interval saved.',
    'action.validation.compensationRuleId': 'Compensation rule ID is invalid.',
    'action.validation.replacementCompensationRule': 'Invalid replacement compensation rule.',
    'action.finance.compensationRuleSuperseded': 'Compensation rule superseded.',
    'action.finance.compensationRuleDeactivated': 'Compensation rule deactivated.',
    'action.validation.settlementPeriod': 'Invalid settlement period.',
    'action.validation.reimbursement': 'Invalid reimbursement.',
    'action.validation.clientLaborRate': 'Invalid client rate.',
    'action.finance.clientLaborRateSaved': 'Client labor rate saved.',
    'action.validation.clientLaborRateId': 'Client labor rate ID is invalid.',
    'action.validation.replacementClientLaborRate': 'Invalid replacement client rate.',
    'action.finance.clientLaborRateSuperseded': 'Client labor rate superseded.',
    'action.finance.clientLaborRateDeactivated': 'Client labor rate deactivated.',
    'action.validation.internalCostRule': 'Invalid internal cost rule.',
    'action.finance.internalCostRuleSaved': 'Internal cost rule saved.',
    'action.validation.internalCostRuleId': 'Internal cost rule ID is invalid.',
    'action.validation.replacementInternalCostRule': 'Invalid replacement internal cost rule.',
    'action.finance.internalCostRuleSuperseded': 'Internal cost rule superseded.',
    'action.finance.internalCostRuleDeactivated': 'Internal cost rule deactivated.',
    'action.finance.assignmentCommercialFallbackSaved': 'Assignment rule preference saved.',
    'action.finance.assignmentCommercialReferencesSaved': 'Assignment commercial rules saved.',
    'action.finance.assignmentExpensePolicyCreated': 'Assignment expense policy saved.',
    'action.finance.projectReimbursementSaved': 'Project reimbursement default saved.',
    'action.finance.workerReimbursementSaved': 'Worker reimbursement override saved.',
    'action.finance.canonicalLegalEntityRevisionCreated': 'Issuing authority revision saved.',
    'action.validation.assignmentCommercialFallback': 'Check assignment rule preference.',
    'action.validation.assignmentCommercialReferences': 'Check assignment commercial rules.',
    'action.validation.assignmentExpensePolicy': 'Check assignment expense policy.',
    'action.validation.projectReimbursement': 'Check project reimbursement fields.',
    'action.validation.workerReimbursement': 'Check worker reimbursement fields.',
    'action.validation.canonicalLegalEntityRevision': 'Check issuing authority revision.',
    'action.validation.assignmentOverride': 'Invalid assignment override.',
    'action.finance.assignmentRateOverrideSaved': 'Assignment rate override saved.',
    'action.validation.notificationIdRequired': 'Notification is required.',
    'action.notifications.markedRead': 'Notification marked as read.',
    'action.notifications.markedAllRead': 'All notifications marked as read.',
    'action.validation.reportAutosaveRequest': 'Invalid report autosave request.',
    'action.error.reportEditAccess': 'Report edit access required.',
    'action.conflict.reportNotEditable':
      'Autosave is available only for draft reports or reports needing changes.',
    'action.reports.autosaved': 'Report draft autosaved.',
    'action.validation.draftDelete': 'Invalid draft deletion.',
    'action.validation.correctionDraft':
      'Check revised fields and change at least one operational value.',
    'action.reports.correctionDraftCreated': 'Correction draft created.',
    'action.reports.correctionDraftWithdrawn':
      'Correction draft withdrawn. You can create a new one.',
    'action.reports.changesSaved': 'Changes saved. Submit the report for review when ready.',
    'action.validation.projectReportingPeriod': 'Check project and reporting period.',
    'action.validation.dailyReportFields': 'Check the daily report fields.',
    'action.validation.technicalReportFields': 'Check the PLC report fields.',
    'action.reports.technicalDraftSaved': 'PLC report draft saved.',
    'action.validation.technicalChangeFields': 'Check technical change fields.',
    'action.reports.technicalChangeDraftSaved': 'Technical change draft saved.',
    'action.validation.report': 'Invalid report.',
    'action.reports.submitted': 'Report submitted for review.',
    'action.validation.technicalChange': 'Invalid technical change.',
    'action.reports.technicalChangeSubmitted': 'Technical change submitted for review.',
    'action.validation.planningFields': 'Check planning fields.',
    'action.planning.assignmentPublished': 'Assignment published.',
    'action.planning.assignmentAlreadyPublished':
      'Assignment already published. No duplicates were created.',
    'action.planning.assignmentUpdated': 'Assignment updated.',
    'action.planning.assignmentCancelled': 'Assignment cancelled.',
    'action.planning.workerNotAssigned':
      'The worker is not assigned to this project for the full shift. Check the dates or assign the worker.',
    'action.planning.workerOverlap': 'The worker already has an overlapping shift.',
    'action.planning.workerUnavailable': 'The worker is unavailable during this shift.',
    'action.planning.invalidWindow': 'The shift end must be after its start.',
    'action.planning.invalidMinutes': 'Enter planned hours between 0 and 168.',
    'action.planning.changed':
      'This assignment changed while you edited it. Reload and review it again.',
    'action.planning.alreadyCancelled': 'This assignment is already cancelled.',
    'action.planning.assignmentNotFound': 'The assignment was not found in your access scope.',
    'action.planning.projectUnavailable':
      'This project does not accept new shifts in its current state.',
    'action.validation.skillFields': 'Check expertise fields.',
    'action.planning.skillSaved': 'Expertise saved.',
    'action.validation.workerSkillFields': 'Check worker expertise fields.',
    'action.planning.workerSkillUpdated': 'Worker expertise updated.',
    'action.validation.skillIdRequired': 'Expertise is required.',
    'action.planning.skillUpdated': 'Expertise updated.',
    'action.planning.skillDeleted': 'Expertise deleted.',
    'action.validation.workerSkillIdsRequired': 'Worker and expertise are required.',
    'action.planning.workerSkillDeleted': 'Worker expertise deleted.',
    'action.validation.availabilityFields': 'Check availability fields.',
    'action.planning.availabilitySaved': 'Availability saved.',
    'action.validation.reportDecision': 'Invalid report decision.',
    'action.approvals.reportReviewRecorded': 'Report review recorded.',
    'action.validation.technicalChangeDecision': 'Invalid technical change decision.',
    'action.approvals.technicalChangeReviewRecorded': 'Technical change review recorded.',
    'action.validation.milestoneDecision': 'Invalid milestone decision.',
    'action.validation.milestoneDecisionType': 'Milestones must be approved or rejected.',
    'action.approvals.milestoneReviewRecorded': 'Milestone review recorded.',
    'action.validation.clientFields': 'Check client fields.',
    'action.validation.contactFields': 'Check contact fields.',
    'action.projects.clientContactSaved': 'Client contact saved.',
    'action.validation.projectIdRequired': 'Project ID required.',
    'action.validation.lifecycleFields': 'Project version is required.',
    'action.projects.projectUpdated': 'Project updated.',
    'action.validation.projectFields': 'Check project fields.',
    'action.validation.milestoneFields': 'Check milestone fields.',
    'action.projects.milestoneDraftSaved': 'Milestone draft saved.',
    'action.validation.milestoneRecord': 'Invalid milestone record.',
    'action.projects.milestoneSubmitted': 'Milestone submitted for review.',
    'action.validation.scheduleFields': 'Check schedule fields.',
    'action.projects.scheduleSaved': 'Expected schedule saved.',
    'action.validation.assignmentFields': 'Check assignment fields.',
    'action.projects.assignmentCreated': 'Assignment created.',
    'action.projects.assignmentCreatedWithFinance':
      'Assignment created with project-specific internal cost and worker compensation.',
    'action.projects.clientUpdated': 'Client updated.',
    'action.projects.clientArchived': 'Client archived.',
    'action.validation.clientIdRequired': 'Client ID required.',
    'action.projects.clientDeleted': 'Client deleted.',
    'action.projects.projectDeleted': 'Project deleted.',
    'action.validation.contactIdRequired': 'Contact ID required.',
    'action.projects.clientContactUpdated': 'Client contact updated.',
    'action.projects.clientContactDeleted': 'Client contact deleted.',
    'action.projects.clientContactArchived': 'Contact archived.',
    'action.projects.clientContactRestored': 'Contact restored.',
    'action.validation.assignmentIdRequired': 'Assignment ID required.',
    'action.projects.assignmentUpdated': 'Assignment updated.',
    'action.projects.assignmentDeleted': 'Assignment removed.',
    'action.validation.timeFields': 'Check time fields.',
    'action.time.draftAlreadySaved': 'Time draft already saved. No duplicate was created.',
    'action.linkedDraft.withdrawn': 'Linked time and meal drafts withdrawn.',
    'action.time.draftSaved': 'Time draft saved.',
    'action.time.batchDraftsSaved': 'Hours saved. Not sent for approval yet.',
    'action.time.expenseDraftsSaved': 'Time and expense drafts saved.',
    'action.validation.timeSourceWeekDifferent': 'Choose a different source week.',
    'action.time.draftUpdated': 'Time draft updated.',
    'action.validation.timeRecord': 'Invalid time record.',
    'action.time.submitted': 'Time submitted.',
    'action.time.sheetAttached': 'Signed sheet attached to the week.',
    'action.time.sheetRemoved': 'Signed sheet removed from the week.',
    'action.time.savedAndApproved': '{count} time entries saved and approved ({hours} h).',
    'action.time.weekSubmitted':
      'Week sent for approval: {timeSubmitted} hour entries and {mealsSubmitted} meal expenses.',
    'action.time.weekSent': 'Week sent: {days} days, {hours} h.',
    'action.time.weekSentOneDay': 'Week sent: 1 day, {hours} h.',
    'action.time.weekSentPlain': 'Week sent for approval.',
    'action.time.removedOrVoided': 'Time entry removed/voided.',
    'action.time.hoursDeleted': 'Hours deleted.',
    'action.error.invalid': 'Check the submitted values and try again.',
    'action.reports.periodFollowupRecorded': 'Period follow-up recorded.',
    'action.closeout.draftPrepared': 'Closeout draft prepared.',
    'action.closeout.draftRefreshed':
      'Closeout draft refreshed; review and confirm the new client snapshot.',
    'action.closeout.clientSnapshotConfirmed': 'Exact client snapshot confirmed.',
    'action.closeout.packagesFinalized': 'Closeout packages finalized.',
    'action.closeout.reopened': 'Closeout reopened.',
    'action.access.invitation.created': 'Invitation created.',
    'action.access.invitation.revoked': 'Invitation for {email} revoked. The link no longer works.',
    'action.billing.invoiceDraftCreated': 'Invoice draft created.',
    'action.billing.invoiceRecalculated':
      'Invoice recalculated as a draft. Review and approve it again.',
    'action.billing.invoiceDraftExisting': 'Existing invoice draft returned.',
    'action.billing.invoiceAlreadyExists':
      'An invoice already exists for this stream and period. Open it to review its current state.',
    'action.billing.creditNoteStateRestored': 'Credit note issued status restored.',
    'action.billing.invoiceIssued': 'Invoice issued.',
    'action.billing.jobsProcessed': 'Background jobs processed.',
    'action.expense.removedOrVoided': 'Expense removed or voided.',
    'action.expense.crewDraftWithdrawn': 'Crew expense draft withdrawn.',
    'action.finance.compensationSettled': 'Worker compensation settlement recorded.',
    'action.finance.reimbursementRecorded': 'Expense reimbursement recorded.',
    'action.projects.clientCreated': 'Client created.',
    'action.projects.projectCreated': 'Project created.',
    'action.reports.periodReportsRefreshed': 'Period reports refreshed.',
    'action.time.layoutCopied':
      '{created} zero-hour layout drafts added for the week of {targetWeekStart}.',
    'action.time.layoutNothingAdded':
      'No eligible entries from the week of {sourceWeekStart} were copied into the week of {targetWeekStart}. Check assignments and existing drafts.',
    'action.access.mailbox.created': 'Mailbox created.',
    'action.access.mailbox.aliasExists': 'This mailbox alias already exists.',
    'action.access.mailbox.identityCollision':
      'This mailbox conflicts with an existing portal identity.',
    'action.access.mailbox.invalidAlias':
      'Use an alias of 2–64 lowercase letters, numbers, dots, underscores or hyphens.',
    'action.access.mailbox.invalidPassword':
      'Use a password of 12–128 characters without line breaks.',
    'action.access.mailbox.invalidQuota': 'The mailbox quota is invalid.',
    'action.access.mailbox.passwordRejected': 'The mail server rejected the password.',
    'action.access.mailbox.permissionDenied': 'The mail server did not authorize this operation.',
    'action.access.mailbox.rejected': 'The mail server rejected this operation.',
    'action.access.mailbox.relinkRequired':
      'This mailbox requires an explicit portal account relink.',
    'action.access.mailbox.userInactive':
      'Restore this archived portal user before linking the mailbox.',
    'action.billing.invoicePlanningDatesSaved': 'Invoice planning dates saved.',
    'action.finance.compensationExpectedPaymentSaved': 'Expected worker payment date saved.',
    'action.finance.compensationPaymentRecorded': 'Actual compensation payment recorded.',
    'action.finance.compensationPaymentReversed':
      'Compensation payment reversed with an audit event.',
    'action.finance.compensationPaymentReversalAlreadyRecorded':
      'This worker payment reversal was already recorded. Review worker payments to confirm it.',
    'action.finance.expenseClassified': 'Expense commercial classification saved.',
    'action.finance.expensePlanningDatesSaved': 'Expense planning dates saved.',
    'action.finance.projectCommercialPolicySaved': 'Project commercial policy saved.',
    'action.validation.compensationSettlementPlanning': 'Check the expected worker payment date.',
    'action.validation.compensationPayment': 'Check the actual payment fields.',
    'action.validation.compensationPaymentReversal': 'Check the payment reversal fields.',
    'action.validation.expenseCommercialClassification':
      'Check the expense commercial classification fields.',
    'action.validation.expensePlanningDates': 'Check the expense planning dates.',
    'action.validation.invoicePlanningDates': 'Check the invoice planning dates.',
    'action.validation.paymentReversal': 'Check the payment reversal details and reason.',
    'action.validation.projectCommercialPolicy': 'Check the project commercial policy fields.',
    'action.billing.paymentReversed': 'Payment reversal recorded.',
    'action.billing.invoiceDraftCreatedForPeriod':
      'Invoice draft created for {periodStart} → {periodEnd}, the last complete period with approved billable work.',
    'action.billing.invoiceDraftExistingForPeriod':
      'Existing invoice draft returned for {periodStart} → {periodEnd}.',
    'action.conflict.billingPeriodIncomplete':
      'This billing period is not ready for a draft. Review the causes below and fix them in Approvals or Finance configuration.',
    'action.billing.readiness.noBillableSources':
      'The selected period has no approved billable hours or expenses. Review its pending records or explicitly choose another period; the app will not change the dates for you.',
    'action.billing.readiness.periodCutoffMismatch':
      'These dates do not match this billing stream’s cadence (for example a weekly stream needs a Monday–Sunday week). Choose the correct period; the app will not replace it automatically.',
    'action.billing.readiness.pendingTimeSubmission':
      'Time entries in this period are drafts or need changes. Review and submit them in Time, then complete approval before creating the invoice draft.',
    'action.billing.readiness.pendingTimeApproval':
      'Time entries in this period are still waiting for approval. Approve or reject them in Approvals, then create the draft again.',
    'action.billing.readiness.pendingTimeFinanceReview':
      'Approved time still needs Finance review. In Approvals → Finance review, choose Billable or Non-billable for each entry.',
    'action.billing.readiness.pendingExpenseSubmission':
      'Expenses in this period are drafts or need changes. Whoever recorded them must send them in Expenses, then complete approval before creating the invoice draft.',
    'action.billing.readiness.pendingExpenseApproval':
      'Expenses in this period still need operational approval or Finance review. Complete both stages in Approvals → Finance review, then create the draft again.',
    'action.billing.readiness.missingTaxProfile':
      'This billing stream has no tax profile. Add one in Finance configuration, then create the draft again.',
    'action.billing.readiness.inactiveTaxProfile':
      'This stream’s tax profile is not active. Activate it or assign an active profile in Finance configuration.',
    'action.billing.readiness.missingLegalEntity':
      'This billing stream has no legal entity. Assign one in Finance configuration.',
    'action.billing.readiness.archivedLegalEntity':
      'This stream’s legal entity is archived. Restore it or assign an active entity in Finance configuration.',
    'action.billing.readiness.billingPeriodCurrencyClosed':
      'These dates are before the project’s currency change and are closed.',
    'action.billing.readiness.legalEntityCurrencyMismatch':
      'The legal entity currency does not match this billing stream. Correct it in Finance configuration.',
    'action.billing.readiness.taxProfileCurrencyMismatch':
      'The tax profile currency does not match this billing stream. Correct it in Finance configuration.',
    'action.billing.readiness.taxProfileLegalEntityMismatch':
      'The tax profile does not belong to this stream’s legal entity. Reassign it in Finance configuration.',
    'action.billing.readiness.invalidPeriod':
      'The period end is before the start date. Choose a valid period.',
    'action.billing.readiness.invalidPeriodConfiguration':
      'This stream’s cadence cannot calculate the period. Check the anchor date or monthly cutoff on the billing stream.',
    'action.billing.readiness.missingFixedPrice':
      'This all-in labor stream has no fixed price. Configure it on the project or billing stream.',
    'action.billing.readiness.capExhausted':
      'This project’s purchase-order cap is already consumed. Increase the cap or invoice another stream.',
    'action.billing.readiness.missingClientRate':
      'Approved hours are missing a client labor rate. Add the client rate in Finance, then create the draft again.',
    'action.billing.readiness.missingExpenseCurrencyConversion':
      'Expenses in another currency need verified amounts in the billing currency. Currency conversion cannot currently be entered here. Review their expense and reimbursement classification in Finance.',
    'action.billing.readiness.missingExpenseFinanceProjection':
      'Classified expenses are missing a finance projection. Complete commercial classification in Finance.',
    'action.billing.readiness.customerSignoffRequired':
      'Customer conformity is still required for this period. Capture it on the project period report, then issue again.',
    'action.billing.readiness.canonicalLegalEntityRevisionRequired':
      'This project has no reviewed legal-entity revision for issuing. Assign it in Finance configuration.',
    'action.billing.readiness.missingInvoiceNumberPolicy':
      'The approved invoice numbering policy is missing. Configure it in Billing before issuing.',
    'action.billing.readiness.inactiveBillingConfiguration':
      'This billing stream or its legal/tax configuration is not active. Review it in Finance configuration.',
    'action.billing.readiness.staleBillingConfiguration':
      'Billing configuration or source records changed. Review the current terms; if the invoice is already approved, use Recalculate and review draft, then approve it again.',
    'action.reports.dailyDraftSaved': 'Daily report draft saved.',
    'action.reports.periodReportApproved': 'Period report approved.',
    'action.reports.periodReportAlreadyApproved': 'Period report was already approved.',
    'action.reports.customerSignoffRecorded': 'Customer conformity recorded.',
    'action.reports.customerSignoffEvidenceAttached':
      'Signed-copy evidence attached to the historical conformity.',
    'action.reports.customerSignoffInvalidated': 'Customer conformity invalidated.',
    'action.validation.periodReportApproval': 'A valid period report snapshot binding is required.',
    'action.validation.customerSignoff': 'Customer conformity details are required.',
    'action.validation.customerSignoffInvalidation':
      'Conformity and invalidation reason are required.',
    'action.validation.projectLegalEntityAssignment':
      'The project issuing-authority assignment is invalid.',
    'action.finance.projectLegalEntityAssigned': 'Project issuing authority saved.',
    'action.validation.accountingPeriod':
      'Choose a start date on or before the end date. Empty dates use the previous complete month.',
  };
  if (exactEnglish[key]) return exactEnglish[key];
  if (suffix === 'error.invalid') return 'The submitted values are invalid.';
  if (suffix === 'error.forbidden') return 'You do not have permission to perform this action.';
  if (suffix === 'error.unauthenticated') return 'Sign in again to continue.';
  if (suffix === 'error.conflict') return 'This action conflicts with the current record state.';
  if (suffix === 'error.unavailable')
    return 'The action could not be completed. Try again shortly.';
  if (suffix.startsWith('billing.accountingPack.')) {
    const state = suffix.split('.').at(-1) ?? 'queued';
    const stateText =
      { failed: 'failed', processing: 'processing', queued: 'queued', ready: 'ready' }[state] ??
      state;
    return `Accounting pack {packId} ${stateText}.`;
  }
  return 'The action could not be completed.';
}

const problemEnglish: Record<string, string> = {
  ...crewReviewProblemEnglish,
  'problem.access.localMailboxExists':
    'This mailbox already exists. Link it from Mail accounts or uncheck the option to create portal access only.',
  'problem.access.localMailboxUnavailable':
    'The mail server could not be checked. Portal access has not been created. Retry or uncheck the option to create portal access only.',
  'problem.access.localMailboxPending':
    'Portal access for {email} has been created, but mailbox creation and linking have not been confirmed. Do not create the user again. Review the mailbox form and retry with the same initial password.',
  'problem.access.localMailboxEmail':
    'To create a mailbox, use a valid @j-aautomation.com address with a 2–64 character alias. For external email, uncheck the mailbox option.',
  'problem.correction.recordLocked':
    'This record cannot be changed here. Contact the project owner or designated administrator.',
  'problem.time.saveRequestInvalid':
    'The time save request ID is missing or invalid. Reopen the form and review the details before saving.',
  'problem.time.saveRetryChanged':
    'This save request already created time with different details. Review the saved entry before starting a new time form.',
  'problem.invoice.pdfNetworkUnavailable':
    'The invoice PDF could not be reached. No invoice was changed. Check your connection and try again.',
  'problem.invoice.pdfInvalidResponse':
    'The invoice PDF response could not be verified. No invoice was changed. Review the current invoice before trying again.',
  'problem.invoice.pdfPopupBlocked':
    'Your browser blocked the invoice PDF preview. Allow pop-ups for this site or use Download PDF.',
  'problem.invoice.pdfPreviewFallback':
    'The verified invoice PDF may open in this browser or download instead. If the viewer stays blank, use Download PDF below. This link expires in one hour; reopen the PDF from the invoice to get another.',
  'problem.invoice.pdfSignInRequired':
    'Your session ended. Sign in again, then return to the invoice to open its PDF.',
  'problem.invoice.pdfUnavailable':
    'This invoice PDF is unavailable for this record or your current access. Review the invoice and ask Finance if you still need it.',
  'problem.invoice.pdfNotReady':
    'This invoice PDF is still being prepared. Review the current invoice status, then try again when it is ready.',
  'problem.invoice.pdfIntegrityBlocked':
    'This invoice PDF could not be verified, so its download was blocked. Ask Finance to review the invoice record before trying again.',
  'problem.invoice.pdfServiceUnavailable':
    'We could not prepare this invoice PDF. The invoice was not changed; try again later. Reference: {correlationId}.',
  'problem.report.pdfSignInRequired':
    'Your session ended. Sign in again, then return to the report to open its PDF.',
  'problem.report.pdfNetworkUnavailable':
    'The report PDF could not be reached. No report was changed. Check your connection and try again.',
  'problem.report.pdfInvalidResponse':
    'The report PDF response could not be verified. No report was changed. Review the current report before trying again.',
  'problem.report.pdfPopupBlocked':
    'Your browser blocked the report PDF preview. Allow pop-ups for this site or use Download PDF.',
  'problem.report.pdfPreviewFallback':
    'The verified report PDF may open in this browser or download instead. If the viewer stays blank, use Download PDF below. This link expires in one hour; reopen the PDF from the report to get another.',
  'problem.report.pdfUnavailable':
    'This report PDF is unavailable for this record or your current access. Review the reports you can access or contact the project owner if you still need it.',
  'problem.report.pdfNotReady':
    'This report PDF is still being prepared. Review the current report status, then try again when it is ready.',
  'problem.report.pdfIntegrityBlocked':
    'This report PDF could not be verified, so its download was blocked. Ask Finance to review the report record before trying again.',
  'problem.report.pdfServiceUnavailable':
    'We could not prepare this report PDF. The report was not changed; try again later. Reference: {correlationId}.',
  'problem.expenseReceipt.previewReady': 'Verified receipt ready',
  'problem.expenseReceipt.previewFallback':
    'If the preview does not open in this browser, use the download link below.',
  'problem.expenseReceipt.downloadVerified': 'Download verified receipt',
  'problem.warning.billingInvoiceNeedsSelectedStream':
    'An invoice draft needs an active billing stream for the selected project. Set up a stream below, then choose Create invoice again.',
  'problem.warning.billingInvoiceNeedsStream':
    'An invoice draft needs an active billing stream. Set up a stream for a project below, then choose Create invoice again.',
  'problem.warning.billingStreamNoTaxProfile':
    'No tax profile is selected. Drafts from this stream will add no tax. Review the correct tax treatment before saving.',
  'problem.warning.collectionsLedgerExportNoRows':
    'There are no issued invoices in this view to export. Review Billing to check invoice readiness.',
  'problem.warning.collectionsLedgerExportFilteredEmpty':
    'No issued invoices match the current filters, so there is nothing to export. Clear filters or review Billing.',
  'problem.warning.collectionsLedgerExportMissingIssueDates':
    'The visible invoices have no issue dates, so the export cannot determine a period. Review those invoices in Billing before retrying.',
  'problem.remedy.createTaxProfile': 'Create a tax profile',
  'problem.remedy.clearLedgerFilters': 'Clear ledger filters',
  'problem.remedy.reviewBilling': 'Review Billing',
  'problem.warning.expenseTimeLinkReview':
    'This expense will be linked to the selected time entry in its review history. Check that the entry and expense date describe the same work before saving.',
  'problem.remedy.reviewSelectedTimeEntry': 'Review the selected time entry and expense date.',
  'problem.warning.expenseDraftReceiptMissing':
    'Receipt evidence may be needed before this expense can be approved. If you have a receipt, attach an image or PDF before saving. You can save this draft without one.',
  'problem.remedy.attachReceiptOrSaveDraft': 'Attach a receipt before saving if available.',
  'problem.crew.dayProjectUnavailableOwner':
    'This project is no longer available for crew work. Choose an available project or review its current status.',
  'problem.crew.dayProjectUnavailableChief':
    'Your crew access to this project changed, or the project is no longer available for crew work. Choose an available project or contact the project owner.',
  'problem.crew.dayProjectRequiredOwner':
    'No project is available for crew work. Review project status and assignments before assigning a crew chief.',
  'problem.crew.dayProjectRequiredChief':
    'No active crew delegation is available. Contact the project owner to review your access.',
  'problem.crew.dayProjectSelectionRequired': 'Choose an available project to view crew work.',
  'problem.crew.dayDateInvalid': 'Enter a real work date in YYYY-MM-DD format to view crew time.',
  'problem.crew.dayOutsideAssignment':
    'You are not assigned to this project on the selected work date. Choose a date within your assignment, or ask the project owner to review it.',
  'problem.crew.dayProjectDuplicate':
    'The project filter was supplied more than once. Keep one project selection.',
  'problem.crew.dayDateDuplicate': 'The work date was supplied more than once. Keep one date.',
  'problem.crew.dayFilterNotApplied':
    'No crew entries or allocations were loaded for these filters. Correct the fields and try again.',
  'problem.crew.dayProjectUnavailableOption': 'Previously selected project (unavailable)',
  'problem.invoiceDraftPreview.signInRequired':
    'Sign in again before downloading this invoice preview.',
  'problem.invoiceDraftPreview.sessionExpired':
    'Your session ended. Sign in again, then retry the preview.',
  'problem.invoiceDraftPreview.accountDisabled':
    'Your account is no longer active. Contact the owner for access.',
  'problem.invoiceDraftPreview.accessDenied':
    'This role cannot download invoice previews. Ask the owner to review your access.',
  'problem.invoiceDraftPreview.invoiceUnavailable':
    'This invoice is unavailable. Return to Billing and choose an invoice you can access.',
  'problem.invoiceDraftPreview.stateUnavailable':
    'This invoice is now {status}. Draft previews are available only while an invoice is Draft or Approved.',
  'problem.invoiceDraftPreview.linesMissing':
    'This draft has no lines to preview. Review the invoice lines before downloading.',
  'problem.invoiceDraftPreview.amountInvalid':
    'An invoice amount is invalid. Review the invoice amounts before downloading.',
  'problem.invoiceDraftPreview.subtotalMismatch':
    'The invoice lines no longer match its subtotal. Review the latest draft totals before downloading.',
  'problem.invoiceDraftPreview.issuerMissing':
    'This draft has no canonical issuing legal entity for its period. Ask an owner to review the legal entity assignment.',
  'problem.invoiceDraftPreview.issuerNotEffective':
    'The issuing legal entity is not effective for this project and period. Ask an owner to review the assignment dates.',
  'problem.invoiceDraftPreview.currencyMismatch':
    'The issuing legal entity currency differs from this invoice. Ask an owner to review the billing setup.',
  'problem.invoiceDraftPreview.unavailable':
    'We could not prepare the draft preview. Nothing was changed; retry. Reference: {correlationId}.',
  'problem.invoiceDraftPreview.networkUnavailable':
    'The preview download could not be confirmed. Nothing was changed; retry the download.',
  'problem.invoiceDraftPreview.reviewInvoice': 'Review invoice details',
  'problem.invoiceDraftPreview.reviewBilling': 'Review Billing',
  'problem.invoiceDraftPreview.reviewLegalEntity': 'Review legal entities',
  'problem.invoiceDraftPreview.retryPreview': 'Retry preview',
  'problem.collectionsLedgerExport.signInRequired':
    'Sign in before downloading the collection ledger.',
  'problem.collectionsLedgerExport.sessionExpired':
    'Your session ended. Sign in again, then retry the download.',
  'problem.collectionsLedgerExport.accountDisabled':
    'Your account is no longer active. Contact the owner for access.',
  'problem.collectionsLedgerExport.accessDenied':
    'Only an owner or Finance administrator can download this ledger. Contact an owner to review access.',
  'problem.collectionsLedgerExport.formatInvalid': 'Choose CSV or Excel for the ledger download.',
  'problem.collectionsLedgerExport.periodIncomplete':
    'Enter both a start date and an end date for the ledger period.',
  'problem.collectionsLedgerExport.periodDateInvalid':
    'Enter real calendar dates for the ledger period.',
  'problem.collectionsLedgerExport.periodRangeReversed':
    'The end date is before the start. Choose an end date on or after the start.',
  'problem.collectionsLedgerExport.filterDuplicate':
    'A ledger filter was supplied more than once. Keep one value per filter.',
  'problem.collectionsLedgerExport.filterTooLong':
    'A ledger filter is too long. Shorten the highlighted field and retry.',
  'problem.collectionsLedgerExport.reportInvalid': 'Choose a listed collection report.',
  'problem.collectionsLedgerExport.reportCsvOnly':
    'This collection report is available only as CSV. Choose CSV and retry.',
  'problem.collectionsLedgerExport.currencyInvalid':
    'Choose USD, EUR, or BRL for the currency filter.',
  'problem.collectionsLedgerExport.agingInvalid': 'Choose a listed aging bucket.',
  'problem.collectionsLedgerExport.unavailable':
    'We could not prepare the ledger download. No ledger record was changed; retry. Reference: {correlationId}.',
  'problem.collectionsLedgerExport.networkUnavailable':
    'The ledger download connection was interrupted. No ledger record was changed. Check your connection and retry.',
  'problem.collectionsLedgerExport.reviewFilters': 'Review ledger filters',
  'problem.collectionsLedgerExport.retryDownload': 'Retry download',
  'problem.projectFinanceExport.signInRequired':
    "Sign in again before downloading this project's finance export.",
  'problem.projectFinanceExport.sessionExpired':
    'Your session ended. Sign in again, then retry the download.',
  'problem.projectFinanceExport.accountDisabled':
    'Your account is no longer active. Contact the owner for access.',
  'problem.projectFinanceExport.financeRoleRequired':
    "Only an owner, Finance administrator or auditor can download this project's finance export.",
  'problem.projectFinanceExport.projectAccessChanged':
    'You can no longer download finance data for this project. Ask the owner to review your access.',
  'problem.projectFinanceExport.periodDateDuplicate':
    'A finance period date appears more than once. Keep one start date and one end date.',
  'problem.projectFinanceExport.periodDateIncomplete':
    'Enter both a start date and an end date for this finance export.',
  'problem.projectFinanceExport.periodDateInvalid':
    'Enter real calendar dates for this finance export.',
  'problem.projectFinanceExport.periodRangeReversed':
    'The finance export end date is before the start date. Choose a later end date.',
  'problem.projectFinanceExport.unavailable':
    'We could not prepare the finance export. Nothing was saved; retry the download. Reference: {correlationId}.',
  'problem.projectFinanceExport.networkUnavailable':
    'The download could not be confirmed. Check your connection, then retry the finance export.',
  'problem.projectFinanceExport.reviewPeriod': 'Review finance period',
  'problem.projectFinanceExport.retry': 'Retry finance export',
  'problem.projectCalculation.periodDateInvalid':
    "Enter valid start and end dates for this project's calculation period.",
  'problem.projectCalculation.periodRangeReversed':
    'The period end is before the start. Choose an end date on or after the start date.',
  'problem.projectCalculation.periodDateDuplicate':
    'A calculation period date was supplied more than once. Keep one start date and one end date.',
  'problem.projectCalculation.periodNotApplied':
    'The calculation is unavailable until you correct these dates.',
  'problem.projectCalculation.periodFilter': 'Calculation period',
  'problem.projectCalculation.reviewPeriod': 'Review calculation period',
  'problem.reports.reviewPeriodDateInvalid':
    'Enter real start and end dates for the review period.',
  'problem.reports.reviewPeriodDateDuplicate':
    'A review period date was supplied more than once. Keep one start and one end date.',
  'problem.reports.reviewPeriodRangeReversed':
    'The end date is before the start. Choose an end date on or after the start date.',
  'problem.reports.reviewProjectUnavailable':
    'The selected project is no longer available for review. Choose one from the current list.',
  'problem.reports.reviewProjectDuplicate':
    'The project filter was supplied more than once. Keep one project selection, then review the period.',
  'problem.reports.reviewProjectRequired':
    'Select a project from the current list before loading its review period.',
  'problem.reports.reviewFilterNotApplied':
    'The report queue has not been loaded until you correct these filters.',
  'problem.expenseExport.signInRequired': 'Sign in again before downloading expenses.',
  'problem.expenseExport.sessionExpired':
    'Your session ended. Sign in again, then retry the download.',
  'problem.expenseExport.accountDisabled':
    'Your account is no longer active. Contact the owner for access.',
  'problem.expenseExport.workerScopeDenied':
    'You can export only your own expenses. Choose your own records and retry.',
  'problem.expenseExport.accessDenied':
    'You cannot download these expenses. Review your access with the owner.',
  'problem.expenseExport.reimbursementScopeDenied':
    'This role cannot filter expenses by reimbursement status. Remove that filter and retry.',
  'problem.expenseExport.dateInvalid':
    'Enter real start and end dates before downloading expenses.',
  'problem.expenseExport.dateOrderInvalid':
    'The end date is before the start date. Choose an end date on or after the start.',
  'problem.expenseExport.formatInvalid': 'Choose PDF, Excel, or CSV for this download.',
  'problem.expenseExport.receiptInvalid': 'Choose a listed receipt evidence filter.',
  'problem.expenseExport.filterTooLong': 'A filter exceeds 500 characters. Shorten it and retry.',
  'problem.expenseExport.filterDuplicate':
    'A download filter was supplied more than once. Keep one value per filter and retry.',
  'problem.expenseExport.currencyInvalid': 'Choose USD, EUR, or BRL for the currency filter.',
  'problem.expenseExport.statusInvalid': 'Choose a listed expense status.',
  'problem.expenseExport.reimbursementInvalid': 'Choose a supported reimbursement status.',
  'problem.expenseExport.unavailable':
    'We could not prepare the export. Nothing was saved; retry the download. Reference: {correlationId}.',
  'problem.expenseExport.networkUnavailable':
    'The download connection was interrupted. No expense record was changed. Check your connection and retry the download.',
  'problem.expenseExport.retryDownload': 'Retry download',
  'problem.expenseExport.reviewFilters': 'Review export filters',
  'problem.expenseExport.reviewOwnExpenses': 'Review your own expenses',
  'problem.reportAttachment.signInRequired':
    'Your session ended. Sign in again and review current attachments before continuing.',
  'problem.remedy.contactAccessOwner': 'Contact an owner to review access',
  'problem.document.duplicateContent':
    'A file with the same content is already stored. No new document was saved. Review the documents you can access before choosing another file.',
  'problem.expense.receiptAlreadyAttached':
    'This receipt is already attached to your expense of {spentOn} ({expense}). No new expense was saved. Open that expense instead, or choose another photo.',
  'problem.expense.receiptDuplicateContent':
    'This receipt file matches existing private content. No new expense was saved. Review expenses you can access or contact the project owner.',
  'problem.expenseLookup.signInRequired':
    'Your session ended. Sign in again to load expense choices.',
  'problem.expenseLookup.accountDisabled':
    'Your account is no longer active. Contact an owner before using expense choices.',
  'problem.expenseLookup.descriptionFiltersInvalid':
    'Choose a valid project, worker, and date to load the suggested description.',
  'problem.expenseLookup.timeFiltersInvalid':
    'Choose a valid project and date to load related time entries.',
  'problem.expenseLookup.crewFiltersInvalid': 'Choose a valid project and date to load the crew.',
  'problem.expenseLookup.descriptionScopeDenied':
    'The selected worker has no active assignment or permitted access for this project and date. Review the selection or contact an owner.',
  'problem.expenseLookup.timeScopeDenied':
    'Related time entries are unavailable for this project, date, or your current access. Review the selection or contact an owner.',
  'problem.expenseLookup.crewScopeDenied':
    'The crew is unavailable for this project, date, or your current access. Review the selection or contact an owner.',
  'problem.expenseLookup.unavailable':
    'We could not load expense choices. Try again; if this continues, provide the reference ID to support.',
  'problem.expenseLookup.reviewExpenseForm': 'Review expense form',
  'problem.expenseLookup.retryOptions': 'Retry loading choices',
  'problem.expenseLookup.enterDescriptionManually':
    'The suggested description could not be loaded. Enter one manually before saving.',
  'problem.expenseLookup.selectedCrewUnverified':
    'Selected crew member (availability not verified)',
  'problem.expenseLookup.selectedTimeUnverified':
    'Selected linked hours (availability not verified)',
  'problem.expenseLookup.originalTimeDateMismatch':
    'The linked hours belong to the previous date. Choose hours from the new date or remove the link before saving.',
  'problem.mfa.signInRequired':
    'Your session ended. Sign in again and review MFA status before changing it.',
  'problem.mfa.actionInvalid': 'Choose a valid MFA action from account security.',
  'problem.mfa.codeInvalid': 'Enter the six-digit code from your authenticator app.',
  'problem.mfa.alreadyEnrolled':
    'MFA is already set up for this account. Review its status before starting setup again.',
  'problem.mfa.auditUnavailable':
    'The MFA change could not be confirmed in the security audit. Review current status before trying again.',
  'problem.mfa.changeStateUncertain':
    'The MFA change may have taken effect, and the previous state could not be verified. Review current status and contact an owner before trying again.',
  'problem.mfa.verificationRejected':
    'The authenticator code was not accepted. Check the current code and try again.',
  'problem.mfa.requestRejected':
    'The MFA request was not accepted. Review your account settings before trying again.',
  'problem.mfa.changeConflict':
    'MFA settings changed while you were working. Review the current status before trying again.',
  'problem.mfa.changeNotPermitted':
    'This account cannot make that MFA change. Contact an owner for help.',
  'problem.mfa.changeUnavailable':
    'The MFA change could not be confirmed. Review current status before trying again.',
  'problem.mfa.networkOutcomeUnknown':
    'The MFA request did not return a reliable result. Review the current MFA status before trying again; if it is unclear, contact an owner.',
  'problem.time.accountInactive':
    'Your account is no longer active. Contact an owner to review access before saving time.',
  'problem.time.readOnlyRole':
    'Your read-only role cannot change time entries. Contact the project owner to review access.',
  'problem.report.readOnlyRole':
    'Your read-only role cannot change reports. Contact the project owner to review access.',
  'problem.report.recordReviewHistoryLocked':
    'This record has review history and cannot be deleted. Request an audited correction.',
  'problem.time.recordUnavailable':
    'This time entry is no longer available. Review the current time entries.',
  'problem.time.ownerEntryRequired':
    'Only an active owner can record time for another worker. Contact the project owner.',
  'problem.time.sessionEnded':
    'Your session ended. Sign in again, then review the time entry before saving.',
  'problem.time.othersOwnDraft':
    'These are hours the person saved themselves. Only they (or the owner) can change, delete or send them.',
  'problem.time.ownershipRequired':
    'You cannot record time for this worker. Contact the project owner to review access.',
  'problem.time.correctionDraftImmutable':
    'This time correction draft is part of the audit history and cannot be deleted. Review its current record.',
  'problem.report.recordUnavailable':
    'This record is no longer available. Review the current list before trying again.',
  'problem.report.creatorAccessRequired':
    'Only the draft creator or an owner can delete this record. Contact the project owner.',
  'problem.report.financiallyLinked':
    'This record is locked. Send its reference and requested correction to your designated administrator. Do not create a duplicate.',
  'problem.report.correctionDraftImmutable':
    'This correction draft is part of the audit history and cannot be deleted. Review its current record.',
  'problem.report.technicalChangesLinked':
    'This technical report has linked changes. Review those changes before deleting the draft.',
  'problem.report.linkedTimeRecord':
    'This time entry is linked to another record. Review its links and request a documented correction.',
  'problem.report.accessRequired':
    'You cannot open this report. Contact the project owner to review access.',
  'problem.report.submissionAccessRequired':
    'You cannot submit this report. Contact the project owner to review access.',
  'problem.reportAttachment.recordUnavailable':
    'The report or attachment is no longer available. Review the current report before continuing.',
  'problem.reportAttachment.downloadNotFound':
    'This report attachment could not be found or opened. Review the attachments you can access on the current report.',
  'problem.reportAttachment.downloadNotReady':
    'This attachment is not ready to download. It may still be processing or may no longer be attached. Review its current status on the report.',
  'problem.reportAttachment.downloadUnavailable':
    'The attachment could not be verified for download. Review the report and contact its owner if you still need the file.',
  'problem.reportAttachment.downloadUnexpected':
    'We could not confirm this download. Review the report before trying again. Reference: {correlationId}.',
  'problem.reportAttachment.downloadNetworkUnavailable':
    'The attachment could not be reached. The report was not changed. Check your connection and try the download again.',
  'problem.reportAttachment.downloadInvalidResponse':
    'The attachment response could not be verified. The report was not changed. Review current attachments before trying again.',
  'problem.reportAttachment.accessRequired':
    'You can no longer change this report’s attachments. Contact the report owner.',
  'problem.reportAttachment.fileInvalid':
    'Choose a PDF, ZIP, image, or text file up to 50 MB whose name and content match its file type.',
  'problem.reportAttachment.fieldsInvalid':
    'Review the attachment type and other fields before uploading the file.',
  'problem.reportAttachment.dailyKindRequired':
    'Daily reports accept daily attachments only. Choose Daily attachment.',
  'problem.reportAttachment.technicalKindInvalid':
    'Choose a valid technical attachment kind: Technical attachment, PLC backup before, or PLC backup after.',
  'problem.reportAttachment.staleVersion':
    'The report changed while the file was uploading. Review the current version and choose the attachment again if needed.',
  'problem.reportAttachment.reportLocked':
    'This report is approved or finalized. Open an audited correction draft before adding attachments.',
  'problem.reportAttachment.predecessorChanged':
    'The attachment selected for replacement changed or already has a successor. Review current attachments and choose an available one.',
  'problem.reportAttachment.duplicateContent':
    'A file with the same content already exists. No new attachment was saved. Review attachments you can access or ask the report owner.',
  'problem.reportAttachment.immutable':
    'This attachment is part of report history and cannot be cancelled. Use a correction draft to replace it.',
  'problem.reportAttachment.changed':
    'The attachment changed during this action. Review the current list before continuing.',
  'problem.reportAttachment.unexpected':
    'We could not confirm whether the attachment action completed. Review current attachments before trying again.',
  'problem.reportAttachment.uploadUncertain':
    'The upload response was lost. Check current attachments in another tab before sending the file again.',
  'problem.reportAttachment.cancelUncertain':
    'The cancellation response was lost. Check whether the attachment is still present before cancelling again.',
  'problem.reportAttachment.reviewCurrent': 'Review current attachments in another tab',
  'problem.reportAttachment.referenceLabel': 'Reference:',
  'problem.billing.expensesRequireLaborStream':
    'Expenses can be included only in a labor billing stream. Turn off Include expenses or choose a labor stream before saving.',
  'problem.billing.expenseBillingModeOverlap':
    'Combined labor and separate expense billing cannot overlap for this project. Review the existing stream and its effective dates before choosing one billing mode.',
  'problem.billing.automaticIssuanceDisabled':
    'Automatic invoice issue and sending are disabled. Turn off Auto issue and Auto send, then review each draft before issuing or sending it manually.',
  'problem.billing.streamApprovedInvoiceBlocksArchive':
    'This billing stream has an approved invoice. Review that invoice and issue or recalculate it before archiving the stream.',
  'problem.billing.activeStreamUnavailable':
    'This billing stream is already archived or no longer available. Review the current billing setup and stream list before another change.',
  'problem.billing.invoiceNotFound':
    'This invoice is no longer available. Review the invoice register before continuing.',
  'problem.billing.packNotFound':
    'This accounting pack is no longer available. Refresh the pack list before continuing.',
  'problem.billing.periodInvalid':
    'The billing period is reversed or does not match the stream cadence. Review the selected dates and stream.',
  'problem.billing.milestoneCurrencyMismatch':
    'A milestone uses a different currency from its billing stream. Ask Finance to review the milestone and stream setup.',
  'problem.billing.sourceAlreadyReserved':
    'A selected source is already reserved for another invoice. Review the current invoice and source allocation.',
  'problem.billing.clientRateChanged':
    'The client rate changed while this invoice was being prepared. Ask Finance to review the current rate before creating a new draft.',
  'problem.billing.issueEvidenceIncomplete':
    'The invoice source evidence is incomplete or no longer matches its snapshot. Review the invoice before issuing.',
  'problem.billing.recalculationNotApplied':
    'The recalculation could not preserve every approved source. The prior approval remains intact; review it before another attempt.',
  'problem.billing.packRevisionStale':
    'The accounting pack no longer reflects current sources or a clean canonical revision. Create and review a current revision before finalizing.',
  'problem.billing.packReconciliationBlocked':
    'The accounting pack does not reconcile. Review its checks and source records before finalizing.',
  'problem.billing.packArtifactsPending':
    'Accounting pack artifacts are still queued or processing. Check the pack status before finalizing or trying again.',
  'problem.billing.packExportsRequired':
    'Required accounting pack exports are not ready: {formats}. Review each artifact before finalizing.',
  'problem.billing.packNotReviewable':
    'This accounting pack is no longer in a reviewable state. Check its current state before another finalization request.',
  'problem.billing.paymentAmountInvalid':
    'The amount must be positive and cannot exceed the available invoice or payment balance. Review the ledger and enter an allowed amount.',
  'problem.billing.paymentExceedsBalance':
    'This payment exceeds the invoice balance currently available. Review the current ledger and enter an amount within that balance.',
  'problem.billing.paymentPositiveRequired':
    'Enter a payment amount greater than zero before recording it.',
  'problem.billing.reversalPositiveRequired':
    'Enter a reversal amount greater than zero before recording it.',
  'problem.billing.reversalExceedsRemaining':
    'This reversal exceeds the amount still available to reverse from this payment. Review its current history and enter an amount within the remaining balance.',
  'problem.billing.reversalRemainingLabel': 'Amount available to reverse',
  'problem.billing.reversalNoRemaining':
    'No amount remains to reverse from this payment. Review the updated ledger before creating another reversal.',
  'problem.billing.paymentReferenceInvalid':
    'The payment reference must contain no more than 200 characters.',
  'problem.billing.paymentDateInvalid':
    'The payment date must be between the invoice issue date and today. A reversal cannot predate its payment.',
  'problem.billing.paymentProvenanceBlocked':
    'The invoice or payment is missing required finance evidence. Ask Finance to review its history before another entry.',
  'problem.billing.paymentInvoiceUnavailable':
    'The payment requires an issued invoice in the matching currency, or an active payment to reverse. Review the current ledger state.',
  'problem.billing.paymentRequestInvalid':
    'This payment request is missing a valid request key or reversal reason. Review the record before submitting again.',
  'problem.billing.emailRecipientInvalid':
    'Enter a valid invoice recipient email address before requesting delivery.',
  'problem.billing.emailConfirmationRequired':
    'Confirm the recipient before requesting invoice email delivery.',
  'problem.billing.emailPdfUnavailable':
    'The issued invoice PDF is not ready, exceeds the email size limit, or failed integrity verification. Review its artifact status before requesting email delivery.',
  'problem.billing.deleteReasonInvalid':
    'The reason is optional. Use up to 2,000 characters.',
  'problem.billing.deleteInvoiceIssued':
    'This invoice has issued or locked history and cannot be discarded. Review it and use an authorized void or adjustment workflow where permitted.',
  'problem.billing.deleteVersionedPdf':
    'This invoice has a versioned PDF that must be retained. Review the invoice and create an authorized replacement if a correction is needed.',
  'problem.billing.deleteFinancialActivity':
    'This invoice has adjustments or payments, so it cannot be discarded. Review its ledger and use an authorized correction workflow.',
  'problem.billing.deleteSourcesFinalized':
    'The invoice’s sources are finalized and cannot be released by deletion. Review its current state and use an authorized correction workflow.',
  'problem.billing.deletePeriodShared':
    'Another invoice shares this billing period, so deleting this one could release shared source reservations. Review both invoices before any correction.',
  'problem.billing.deleteRecordChanged':
    'This invoice changed while you reviewed it. Reload and review its current version before deciding whether to discard it.',
  'problem.billing.deleteSourceLinesReserved':
    'This draft still reserves source lines and cannot be deleted. Review the invoice and supersede it through the permitted correction workflow.',
  'problem.billing.emailPdfNotReady':
    'Email delivery requires an issued invoice with a ready PDF. Review the invoice state and PDF status before trying again.',
  'problem.billing.emailPdfTooLarge':
    'The invoice PDF exceeds the 20 MB email limit. Ask Finance to arrange a permitted delivery method without altering the issued invoice.',
  'problem.billing.emailPdfIntegrityFailed':
    'The invoice PDF failed integrity verification. Do not send it; ask Finance to review the artifact and its recovery options.',
  'problem.billing.emailDeliveryUncertain':
    'A delivery request for this invoice, recipient, and PDF is already uncertain. Check its mail-server status before deciding on another delivery method; submitting this form again will not create another email.',
  'problem.client.adminRequired':
    'You cannot change client records with this access. Contact an owner or finance administrator.',
  'problem.project.adminRequired':
    'You cannot change project settings with this access. Contact an owner or finance administrator.',
  'problem.assignment.adminRequired':
    'You cannot change this assignment with your current access. Contact the project owner.',
  'problem.assignment.managerScopeEnded':
    'Your project assignment is no longer effective. Contact the project owner before making changes.',
  'problem.project.scheduleAdminRequired':
    'You cannot change this project schedule with your current access. Contact the project owner.',
  'problem.client.billingAddressRequired': 'Enter a billing address before saving this client.',
  'problem.client.billingEmailInvalid':
    'Enter a valid billing email address or use a billing contact name.',
  'problem.client.billingIdentityRequired':
    'Enter a billing email address or billing contact name before saving this client.',
  'problem.client.billingContactNameTooLong':
    'Shorten the billing contact name to 160 characters or fewer.',
  'problem.client.poReferenceTooLong': 'Shorten the PO or reference to 200 characters or fewer.',
  'problem.client.notesTooLong': 'Shorten the client notes to 5,000 characters or fewer.',
  'problem.client.paymentTermsInvalid': 'Enter payment terms as a whole number from 0 to 365 days.',
  'problem.client.unavailable':
    'This client is no longer available. Review the client list before continuing.',
  'problem.client.contactUnavailable':
    'This contact is no longer available. Review the client contacts before continuing.',
  'problem.warning.expensePayerFacts': 'Enter the amount, currency, payer and receipt details.',
  'problem.client.contactLinkedProject':
    'This contact is linked to a project. Review the project contact before deleting it, or update the contact details instead.',
  'problem.client.contactStale':
    'This contact changed before deletion. Review the current contact before trying again.',
  'problem.project.unavailable':
    'This project is no longer available. Review the project list before continuing.',
  'problem.project.expectedHoursInvalid':
    'Enter expected working hours between 0 and 24 for each day.',
  'problem.project.clientDailyMinimumInvalid':
    'Enter a customer billing minimum between 0 and 24 hours; this does not change worker pay.',
  'problem.project.dateRangeInvalid':
    'The planned end date must be on or after the project start date. Review the dates.',
  'problem.project.budgetNegative':
    'Project budgets cannot be negative. Review the entered amounts.',
  'problem.project.laborBudgetInvalid': 'Enter non-negative labor budget hours.',
  'problem.project.costCenterFormat':
    'End the cost center code with digits so a project number can be created.',
  'problem.project.costCenterDuplicate':
    'This client already has a project with that cost center code. Choose another code.',
  'problem.project.numberLockedByInvoice':
    'An invoice already uses this project number. Keep the current cost center code and review the project.',
  'problem.project.commercialModelInvalid': 'Choose a supported commercial model for this project.',
  'problem.milestone.amountInvalid': 'Enter a milestone amount greater than zero.',
  'problem.project.scheduleBlockedStatus':
    'Schedules are allowed only for Active, Planned, or Paused projects. Review the project status.',
  'problem.project.scheduleMinutesInvalid': 'Enter each day’s scheduled hours from 0 to 24.',
  'problem.assignment.unavailable':
    'This assignment is no longer available. Review the current project assignments.',
  'problem.assignment.startDateInvalid':
    'Enter a valid calendar date for assignment start in YYYY-MM-DD format.',
  'problem.assignment.endDateInvalid':
    'Enter a valid calendar date for assignment end in YYYY-MM-DD format.',
  'problem.assignment.dateRangeInvalid':
    'The assignment end date must be on or after its start date. Review the dates.',
  'problem.assignment.removalFutureDate':
    'Immediate removal cannot use a future end date. Choose today or an earlier date.',
  'problem.assignment.plannedMinutesInvalid': 'Enter non-negative planned hours.',
  'problem.assignment.versionRequired':
    'This assignment needs a current version. Review it before saving.',
  'problem.project.initialWorkerLimit': 'Select no more than 100 workers when creating a project.',
  'problem.project.managerHistoryConflict':
    'The project manager assignment history needs review before this change can be saved. Contact the owner.',
  'problem.project.managerAssignmentStale':
    'The project manager assignment changed while you were editing. Review the current project before saving again.',
  'problem.project.numberFieldInvalid':
    'Enter a valid whole number or amount in the highlighted project field.',
  'problem.project.hoursFieldInvalid':
    'Enter a number of hours from 0 to 24 in the highlighted project field.',
  'problem.notification.invalidLink':
    'This notification link is invalid. Open it from your activity inbox.',
  'problem.notification.invalidForm':
    'The notification form could not be read. Open it from your activity inbox and try again.',
  'problem.approval.formUnreadable':
    'The review form could not be read. Open the approval queue and try again.',
  'problem.billing.accountingPeriodEndBeforeStart':
    'The accounting period end must be on or after its start. Choose a later end date.',
  'problem.notification.accessChanged':
    'Your account is no longer active. Contact an owner to review access.',
  'problem.notification.saveUnconfirmed':
    'The save could not be confirmed. Review the activity inbox before trying again; it may already be marked as read.',
  'problem.notification.unavailable':
    'This notification is no longer available. Return to your activity inbox.',
  'problem.auth.signInRateLimited':
    'Too many sign-in attempts. Wait {retryAfterSeconds} seconds before trying again.',
  'problem.auth.requestRateLimited':
    'Too many authentication requests. Wait {retryAfterSeconds} seconds before trying again.',
  'problem.help.manualSignInRequired': 'Your session ended. Sign in again to download this guide.',
  'problem.help.manualUnavailable':
    'This guide is unavailable for your account. Return to the Help library or ask an administrator to review access.',
  'problem.help.manualLanguageUnsupported':
    'This language is unavailable for this guide. Return to the Help library and choose an available language.',
  'problem.help.manualDownloadUnavailable':
    'We could not prepare this guide. Nothing changed; try the download again.',
  'problem.closeout.financeRoleRequired':
    'An active Finance or Owner role is required to manage closeout.',
  'problem.closeout.sessionExpired':
    'Your session ended before this closeout change could be saved. Sign in again, then review the current closeout.',
  'problem.closeout.accountInactive':
    'Your account is no longer active. Contact an owner to review access before changing the closeout.',
  'problem.closeout.ownerRoleRequired': 'Only an active Owner can reopen a closed project.',
  'problem.closeout.projectNotFound':
    'This project is no longer available. Review the project list.',
  'problem.closeout.revisionNotFound':
    'This closeout revision is no longer available. Review the current closeout.',
  'problem.closeout.reopenReasonRequired':
    'The reason is optional. Use up to 2,000 characters.',
  'problem.closeout.documentSelectionInvalid':
    'The selected customer attachments contain duplicates or exceed the allowed document count. Review the selection.',
  'problem.closeout.documentUnavailable':
    'A selected document is unavailable or is not authorized for customer closeout. Review the selection.',
  'problem.closeout.packageTooLarge':
    'The closeout package exceeds its size limit. Choose fewer or smaller customer attachments.',
  'problem.closeout.clientSnapshotFinancialReview':
    'The client snapshot may contain financial information. Review its source records before publication.',
  'problem.closeout.clientConfirmationStale':
    'The client snapshot changed since confirmation. Review the current snapshot and confirm it again.',
  'problem.closeout.confirmationCheckRequired':
    'Confirm that you reviewed the exact client snapshot before continuing.',
  'problem.closeout.reasonRetained': 'Reason entered',
  'problem.closeout.selectionRetained': 'Documents you selected',
  'problem.closeout.documentNoLongerAvailable': 'Document no longer available',
  'problem.closeout.previousConfirmation':
    'You checked the previous snapshot. Review the current snapshot and check the box again.',
  'problem.closeout.confirmationRequired':
    'Confirm the exact current client snapshot before finalizing the closeout.',
  'problem.closeout.draftAlreadyActive':
    'A closeout draft is already active. Review that draft before continuing.',
  'problem.closeout.activeDraftRequired':
    'This closeout draft is no longer active. Review the current closeout.',
  'problem.closeout.draftChanged':
    'The closeout changed while this form was open. Review the updated draft before continuing.',
  'problem.closeout.reopenUnavailable':
    'This revision cannot be reopened because it is not the latest final revision of a closed project, or it was already reopened. Review the current closeout.',
  'problem.closeout.sourceChanged':
    'The closeout source records changed. Review them and prepare a fresh draft.',
  'problem.closeout.sourceInvalid':
    'A required closeout source or accepted customer conformity record is invalid or stale. Review the source records.',
  'problem.closeout.documentIntegrityFailed':
    'A selected source document failed a storage or integrity check. Review the source documents and contact an owner.',
  'problem.closeout.artifactWriteIncomplete':
    'The closeout artifact did not finish writing. Check the current revision before trying again.',
  'problem.remedy.reviewCloseout': 'Review current closeout',
  'problem.remedy.reviewCloseoutDocuments': 'Review closeout documents',
  'problem.remedy.reviewProjects': 'Review projects',
  'problem.finance.policyDuplicateStart':
    'A person expense policy already starts on this date. Review that policy before adding another.',
  'problem.finance.policyPeriodOverlap':
    'This policy period overlaps an existing policy for the same person, payer, and category. Review the current periods.',
  'problem.finance.policyEndBeforeStart': 'The policy end date must be on or after its start date.',
  'problem.finance.legacyLegalEntityUnavailable':
    'The selected legal entity is no longer available. Review the current issuing authority before creating a revision.',
  'problem.finance.legalEntityBaseCurrencyMismatch':
    'The revision currency must match the selected legal entity currency. Review that legal entity before choosing a currency.',
  'problem.finance.legalEntityRevisionDateBeforeTail':
    'The new legal entity revision must start after the current revision starts and outside any recorded end date. Review the current effective dates before saving.',
  'problem.finance.projectIssuerRevisionScopeMismatch':
    'The selected issuing legal entity revision is outside this workspace. Choose a revision available to this project.',
  'problem.finance.projectIssuerRevisionUnavailable':
    'The selected issuing legal entity revision is no longer available. Review current revisions before assigning project authority.',
  'problem.finance.projectIssuerStartsBeforeRevision':
    'The project issuing authority cannot start before the selected legal entity revision becomes effective. Choose a later start date.',
  'problem.finance.projectIssuerEndsOutsideRevision':
    'The project issuing authority must end within the selected legal entity revision period. Enter an end date no later than the revision end.',
  'problem.finance.ruleReferenceUnavailable':
    'The selected Finance rule is no longer available. Review current rules before changing it.',
  'problem.finance.assignmentCommercialLockedByTime':
    'Time has been recorded for this person on this assignment. Changing its commercial choices could change how past work is paid, billed, or costed. Configure date-effective worker pay, customer billing, or internal cost rules for future work instead.',
  'problem.finance.assignmentCommercialRecordedTime':
    'Time recorded; assignment commercial choices are locked.',
  'problem.finance.assignmentCommercialRuleUnavailable':
    "A selected commercial rule no longer covers this person's full assignment scope and dates. Review customer billing, worker pay, and internal cost rules, then choose an available rule.",
  'problem.finance.assignmentCommercialVersionChanged':
    "This person's commercial choices changed while the form was open. Your changes were not saved. Review the current saved choices before deciding whether to submit yours.",
  'problem.finance.assignmentCommercialCurrentChoices': 'Current saved commercial choices',
  'problem.finance.assignmentCommercialYourChoices': 'Your attempted choices',
  'problem.finance.assignmentCommercialChoiceChanged': 'Different from your submitted choice',
  'problem.finance.assignmentCommercialChoiceSame': 'Matches your submitted choice',
  'problem.finance.assignmentCommercialReviewStatus':
    "This person's current saved commercial choices may differ from what you submitted.",
  'problem.finance.assignmentCommercialMissingAtDate':
    'This assignment is not shown for the selected work date. Review its current dates in the project team, then choose a date within the assignment to see its commercial choices.',
  'problem.remedy.reviewAssignmentDates': 'Review assignment dates',
  'problem.finance.expensePlanningRecordUnavailable':
    'This expense is no longer available. No planning dates were saved. Review the current Finance expense list and choose an available expense.',
  'problem.finance.expensePlanningAttemptedDates': 'Dates you entered',
  'problem.remedy.reviewFinanceExpenses': 'Review current expenses',
  'problem.finance.assignmentCommercialUnavailableOption':
    'Previously selected rule is no longer available',
  'problem.finance.ruleSuccessorScopeChanged':
    'A replacement rule must keep the same worker and project scope. Review the current rule and create a separate rule for a different scope.',
  'problem.finance.ruleSuccessorDateInvalid':
    'The replacement must start after the current rule starts. Review its effective date and choose a later date.',
  'problem.finance.ruleClosedForSuccessorDate':
    'The current rule already ended before the proposed replacement date. Review the existing effective period before creating a new rule.',
  'problem.finance.ruleChangedWhileSuperseding':
    'This Finance rule changed while the form was open. Review its current terms before saving a replacement.',
  'problem.finance.ruleAlreadyInactive':
    'This Finance rule has already been deactivated. Review current rules before taking another action.',
  'problem.finance.ruleDeactivationBeforeStart':
    'This rule starts after today and cannot be deactivated with an earlier end date. Review its effective period first.',
  'problem.remedy.reviewInternalCostRules': 'Review internal cost rules',
  'problem.finance.legalEntityUnavailableOption': 'Previously selected legal entity is unavailable',
  'problem.finance.revisionUnavailableOption': 'Previously selected revision is unavailable',
  'problem.finance.ruleWorkerUnavailable':
    'The selected worker or project manager is no longer active. Review the person before creating this rule.',
  'problem.finance.ruleAssignmentUnavailable':
    'This worker has no active assignment to the selected project covering the full rule period. Review the assignment dates with the project owner.',
  'problem.finance.compensationRuleCurrencyMismatch':
    'The worker compensation currency must match the selected project currency. Review the project currency before choosing this rule currency.',
  'problem.finance.internalCostRuleCurrencyMismatch':
    'The internal cost currency must match the selected project currency. Review the project currency before choosing this rule currency.',
  'problem.finance.clientLaborRateCurrencyMismatch':
    'The customer labor rate currency must match the selected project currency. Review the project currency before choosing this rate currency.',
  'problem.finance.commercialPolicyDateBeforeTail':
    'The new commercial policy must start after the current policy starts. Review the current policy date and choose a later date.',
  'problem.finance.commercialPolicyChanged':
    'The project commercial policy changed while this form was open. Review its current dates before saving a new version.',
  'problem.finance.settlementTimeCorrectionOpen':
    'A time correction is still open for this period. Review the corrected time before settling worker compensation.',
  'problem.finance.accountInactive':
    'Your account is no longer active. Ask a Finance administrator or owner to review access.',
  'problem.finance.settlementPlanningRecordUnavailable':
    'This worker compensation settlement is no longer available. Review current settlements before changing its expected payment date.',
  'problem.finance.settlementPlanningChanged':
    'This worker compensation settlement changed while its expected payment date was being saved. Review the current settlement before trying again.',
  'problem.finance.settlementReviewBeforeRetry':
    'Review the saved date and the date you attempted before choosing a new one. This form cannot be submitted again until you review the current settlement.',
  'problem.finance.settlementCurrentExpectedDate': 'Current saved expected payment date',
  'problem.finance.settlementAttemptedExpectedDate': 'Your attempted date; not saved',
  'problem.finance.noExpectedDate': 'No expected date set',
  'problem.finance.settlementPeriodOrderInvalid':
    'The settlement period end must be on or after its start date. Review both dates before settling.',
  'problem.finance.settlementWorkerUnavailable':
    'The selected worker or project manager is no longer active. Ask the project owner to review the person before settling.',
  'problem.finance.settlementAssignmentUnavailable':
    'The worker has no active assignment covering this project and settlement period. Ask the project owner to review the assignment dates.',
  'problem.finance.settlementAssignmentTermsBlocked':
    'The project assignment has conflicting commercial terms. Ask the project owner to review its active assignments before settling.',
  'problem.finance.settlementCompensationTermsBlocked':
    'The worker compensation configuration is ambiguous or unavailable for approved time. Review the effective compensation rules and assignment references before settling.',
  'problem.finance.settlementClientTermsBlocked':
    'The customer labor rate configuration is ambiguous or unavailable for approved time. Review effective customer rates and assignment references before settling.',
  'problem.finance.settlementCompensationRuleMissing':
    'Approved time in this period has no effective worker compensation rule. Configure the worker pay rule before settling.',
  'problem.finance.settlementPayCurrencyMismatch':
    "A pay rule is in {currency} but this person's pay currency on the project is {payCurrency}. One settlement is one currency: add a pay rule in {payCurrency} (Team › person › Worker pay) or set the pay currency back to {currency}, then settle again.",
  'problem.finance.settlementExtrasCurrencyMismatch':
    "Worker extras are saved in {currency} but this person's pay currency on the project is {payCurrency}. Open Team › person › Extras, enter the worker amounts in {payCurrency} and save, then settle again.",
  'problem.finance.ruleCurrencyMustBePayCurrency':
    'This person is paid in {payCurrency} on this project. Enter the pay rule and the internal cost in {payCurrency}; client rates stay in the project currency.',
  'problem.finance.settlementCompensationCurrencyMismatch':
    'A worker compensation rule has a different currency from this project. Review the effective pay rule before settling.',
  'problem.finance.settlementClientRateMissing':
    'Percentage-based worker compensation needs an effective customer labor rate for approved billable time. Review customer rates before settling worker pay.',
  'problem.finance.settlementNoApprovedTime':
    'No approved time is available for this worker, project, and period. Review time approvals and the selected dates before settling.',
  'problem.finance.settlementFinalTruthChanged':
    'This worker compensation settlement was already finalized with different source amounts or terms. Review the recorded settlement before taking corrective action.',
  'problem.finance.paymentSettlementUnavailable':
    'This worker compensation settlement is no longer available. Review current settlements before recording a payment.',
  'problem.finance.paymentPersonPayeeMismatch':
    'The person payee must be the worker named on this compensation settlement. Review the settlement and choose its worker.',
  'problem.finance.paymentSupplierPayeeMismatch':
    'The supplier payee is not linked to the worker named on this compensation settlement. Review the worker and choose a linked supplier.',
  'problem.remedy.reviewProjectCommercialPolicy': 'Review current commercial policy',
  'problem.remedy.reviewCompensationRules': 'Review worker compensation rules',
  'problem.remedy.reviewClientLaborRates': 'Review customer labor rates',
  'problem.remedy.reviewApprovedTime': 'Review approved time',
  'problem.finance.policyAssignmentUnavailable':
    'The selected worker has no eligible assignment for this project. Review current assignments before saving the policy.',
  'problem.finance.policyOutsideAssignment':
    "The proposed policy dates fall outside the worker's current project assignment. Compare them with its start and end dates, then adjust the policy or review the assignment.",
  'problem.finance.policyEndRequired':
    'The worker assignment has an end date. Enter a policy end date no later than that limit and not before the policy start.',
  'problem.finance.policyCurrentAssignment':
    'Assignment for {workerName}: {status}. Start: {startsOn}. End: {endsOn}.',
  'problem.finance.policySelectionUnavailable':
    'No eligible current assignment is available for {workerName} on this project. Review assignments or choose another worker before saving the policy.',
  'problem.warning.financePolicyAssignmentWindow':
    'Assignment dates for {workerName}: {startsOn} — {endsOn}. Keep the policy dates within this assignment before saving.',
  'problem.finance.policyMarkupMismatch':
    'A markup requires a positive rate; other client treatments cannot include markup.',
  'problem.finance.reimbursementAmountInvalid':
    'The reimbursement amount must be positive and cannot exceed the approved worker reimbursement.',
  'problem.finance.partialReimbursementUnsupported':
    'Record the full approved worker reimbursement amount; partial reimbursement is not supported here.',
  'problem.finance.paymentExceedsBalance':
    'The payment exceeds the remaining worker compensation balance. Review the settlement before recording it.',
  'problem.finance.paymentCurrencyMismatch':
    'The payment currency must match the worker compensation settlement.',
  'problem.remedy.reviewAssignmentPolicy': 'Review assignment policy',
  'problem.crew.accountInactive':
    'Your account is no longer active for this action. Contact the project owner.',
  'problem.crew.assignmentRequired':
    'Both workers need active project assignments on the delegation start date. Contact the project owner to review assignments.',
  'problem.crew.batchRequestInvalid':
    'Refresh this form before saving crew time. Your entered hours can be copied into the new form.',
  'problem.crew.batchRequestRequired':
    'The crew batch request is missing or invalid. Review saved crew time, then start a new batch.',
  'problem.crew.batchRetryChanged':
    'This request ID was already used with different hours. Review saved crew time before submitting again.',
  'problem.crew.batchWorkerBlocked':
    'No crew time was saved because a selected worker has a date, assignment, or existing time conflict. Review that worker and the current entries.',
  'problem.crew.categoryInvalid': 'Choose a valid operational time category.',
  'problem.crew.chiefRoleRequired':
    'Crew time entry requires an active crew chief role. Contact the project owner to review access.',
  'problem.crew.correctionStale':
    'This crew time changed before the correction. Review the current record before creating a new draft.',
  'problem.crew.correctionStateBlocked':
    'A corrected draft can be created here only after a reviewer returns this crew time for changes.',
  'problem.crew.correctionReasonRequired':
    'Explain the correction in 2,000 characters or fewer before creating the draft.',
  'problem.crew.dateOrderInvalid': 'The end date must follow the start date.',
  'problem.crew.delegationChanged':
    'This delegation was already changed or revoked. Review current delegations.',
  'problem.crew.delegationExists':
    'These workers already have an active crew delegation. Review it before adding another.',
  'problem.crew.delegationNotActive':
    'This crew delegation or a project assignment is no longer active for the selected date. Contact the project owner.',
  'problem.crew.draftChanged':
    'This crew draft changed while you were editing. Review the current version before saving.',
  'problem.crew.draftLinkedEvidence':
    'This crew draft is linked to another record and cannot be changed here. Review the linked record and request a documented correction.',
  'problem.crew.draftNotEditable':
    'Only a crew draft that has never been submitted can be edited or discarded. Review the record.',
  'problem.crew.draftVersionInvalid':
    'This form has no valid draft version. Review the current entry before saving.',
  'problem.crew.durationInvalid': 'Enter more than zero and no more than 24 hours.',
  'problem.crew.hourModeRequired': 'Choose shared hours or individual hours for this crew entry.',
  'problem.crew.grantStartDateInvalid':
    'Enter a valid calendar start date for the crew delegation in YYYY-MM-DD format.',
  'problem.crew.grantEndDateInvalid':
    'Enter a valid calendar end date for the crew delegation in YYYY-MM-DD format.',
  'problem.crew.individualHoursInvalid': 'Enter valid hours for every selected worker.',
  'problem.crew.intervalNotAllowed':
    'Crew batch hours cannot include a start or end time inferred from duration. Enter actual hours for each worker.',
  'problem.crew.membersRequired': 'Select between one and 100 assigned crew members.',
  'problem.crew.ownerRoleRequired':
    'Only the project owner can change crew delegations. Contact the owner for assistance.',
  'problem.crew.projectTimezoneRequired':
    'The project needs a valid timezone before crew access can be checked. Contact the project owner.',
  'problem.crew.receiptAccessRequired':
    'This receipt is unavailable under your current crew access. Review current receipts.',
  'problem.crew.receiptAmountFormatInvalid':
    'Enter a positive amount in the receipt currency for each allocation. Use whole amounts for currencies without decimals.',
  'problem.crew.receiptAmountInvalid':
    'The receipt amount is invalid for allocation. Review the saved receipt.',
  'problem.crew.receiptAmountsInvalid': 'Enter a positive amount for each distinct crew time row.',
  'problem.crew.receiptAlreadyAllocated':
    'This receipt is already allocated. Review the saved split before making another change.',
  'problem.crew.receiptLinkedTimeRequired': 'Include the time row already linked to this receipt.',
  'problem.crew.receiptPayerInvalid':
    'A shared receipt must have one worker or the company as its payer. Review the receipt before allocation.',
  'problem.crew.receiptPayerRequired':
    'Include the receipt’s payer or attributed worker in the allocation.',
  'problem.crew.receiptRequestInvalid':
    'Refresh this form before allocating the receipt. Review existing allocations before trying again.',
  'problem.crew.receiptRetryChanged':
    'This receipt allocation request was already used with different amounts. Review existing allocations.',
  'problem.crew.receiptRowsRequired': 'Select two to 100 crew time rows for this shared receipt.',
  'problem.crew.receiptScopeMismatch':
    'The selected time rows and receipt must belong to the same project and date. Review both records.',
  'problem.crew.receiptTotalMismatch':
    'The allocation amounts must add up to the receipt amount exactly.',
  'problem.crew.receiptUnavailable':
    'The selected receipt changed or is no longer available under your current access. Review current receipts before trying again.',
  'problem.crew.receiptWorkersRequired':
    'Allocate the shared receipt to at least two different workers.',
  'problem.crew.samePerson': 'Choose different people for the chief and team member.',
  'problem.crew.sharedHoursInvalid':
    'Enter shared hours greater than zero and no more than 24 for each selected worker.',
  'problem.crew.sessionExpired':
    'Your crew session ended. Sign in again, then review saved crew time before retrying.',
  'problem.crew.summaryRequired':
    'Enter a work summary of 5,000 characters or fewer before saving.',
  'problem.crew.timeAccessRequired':
    'This crew time entry is unavailable under your current delegation. Review your crew entries or contact the project owner.',
  'problem.crew.timeDailyLimit':
    'This worker already has time on the selected day. Total time cannot exceed 24 hours.',
  'problem.crew.timeDelegationChanged':
    'The crew delegation changed after this form opened. Contact the project owner to review access.',
  'problem.crew.timeIntervalOverlap':
    'This worker already has time recorded in the selected interval. Adjust the time or date.',
  'problem.crew.timeSubmissionChanged':
    'This crew time changed or is no longer a draft. Review the current entry before submitting.',
  'problem.crew.workDateInvalid': 'Enter a valid calendar work date in YYYY-MM-DD format.',
  'problem.crew.workerInactive':
    'Both selected workers need active accounts. Contact the project owner to review access.',
  'problem.remedy.reviewDelegations': 'Review current crew delegations',
  'problem.remedy.reviewCrewDay': 'Review current crew entries',
  'problem.remedy.reviewReceipts': 'Review current receipts and allocations',
  'problem.remedy.reviewCrewTime': 'Review updated crew time',
  'problem.remedy.contactProjectOwner': 'Contact the project owner to review access',
  'problem.remedy.reviewReport': 'Review updated report',
  'problem.remedy.reviewReports': 'Review report list',
  'problem.remedy.reviewReportFields': 'Review report fields',
  'problem.remedy.requestReportCorrection': 'Review report correction',
  'problem.remedy.reviewSupplierDirectory': 'Review supplier directory',
  'problem.remedy.reviewSupplierGrants': 'Review supplier grants',
  'problem.remedy.reviewSupplierAssignments': 'Review technician assignments',
  'problem.remedy.chooseOperationalProject': 'Choose an operational project',
  'problem.remedy.reviewSavedDrafts': 'Review saved drafts before retrying',
  'problem.remedy.reviewTimeDrafts': 'Review time drafts',
  'problem.remedy.correctField': 'Correct the highlighted field',
  'problem.remedy.correctFields': 'Correct the highlighted fields',
  'problem.remedy.reviewDocuments': 'Review documents',
  'problem.remedy.reviewReportPeriod': 'Review the report period',
  'problem.remedy.reviewWorkerSkills': 'Review worker skills',
  'problem.remedy.contactDocumentOwner':
    'Contact the document owner or an authorized administrator',
  'problem.remedy.confirmStatusChange': 'Confirm the status change',
  'problem.remedy.signInAgain': 'Sign in again',
  'problem.supplier.nameRequired': 'Enter a supplier name of no more than 200 characters.',
  'problem.supplier.technicianNameRequired':
    'Enter a technician name of no more than 160 characters.',
  'problem.supplier.activitySummaryRequired':
    'Enter an activity summary of no more than 5,000 characters.',
  'problem.supplier.categoryRequired': 'Enter a time category of no more than 100 characters.',
  'problem.supplier.supplierSelectionRequired': 'Choose an active supplier.',
  'problem.supplier.batchRequestRequired': 'Refresh this form to start a new batch request.',
  'problem.supplier.batchScopeChanged':
    'The selected technicians do not share one supplier scope for this project and date. Review supplier project grants before creating the batch.',
  'problem.supplier.correctionRequestRequired':
    'Refresh this form to start a new correction request.',
  'problem.supplier.correctionReasonRequired':
    'Enter a correction reason of no more than 2,000 characters.',
  'problem.supplier.batchTechnicianDailyLimit':
    "No time entry was saved. {technicianName} would exceed 24 hours on this date. Review that technician's time before retrying.",
  'problem.supplier.batchTechnicianIntervalOverlap':
    "No time entry was saved. {technicianName} already has a time interval overlapping these hours. Review that technician's time before retrying.",
  'problem.supplier.batchTechnicianExistingInterval':
    "No time entry was saved. An existing time interval for {technicianName} needs correction. Review that technician's time before retrying.",
  'problem.supplier.nameExists': 'Supplier name already exists',
  'problem.supplier.emailInvalid': 'Supplier email is invalid',
  'problem.supplier.technicianEmailInvalid': 'Technician email is invalid',
  'problem.supplier.technicianEmailUsed': 'Technician email already belongs to an account',
  'problem.supplier.loginEmailManaged': 'Manage login email from the account profile',
  'problem.supplier.activeRequired': 'Active supplier required',
  'problem.supplier.notFound': 'Supplier not found',
  'problem.supplier.technicianUnavailable': 'Supplier technician required',
  'problem.supplier.technicianStatusBlocked': 'Active or suspended supplier technician required',
  'problem.supplier.operationalProjectRequired': 'Operational project required',
  'problem.supplier.coordinatorUnavailable': 'Active supplier coordinator required',
  'problem.supplier.reportProjectNotInAccess':
    'This project is not available under your access. Choose one of your projects, or ask J&A if you should have access to it.',
  'problem.supplier.coordinatorOtherSupplier':
    'This coordinator belongs to another supplier. Choose a coordinator of the selected supplier.',
  'problem.supplier.revokeReasonRequired': 'Enter the reason for revoking access.',
  'problem.supplier.confirmProfileChange': 'Confirm the access profile change before saving.',
  'problem.supplier.coordinatorLoginRequired':
    'Supplier coordinators require a usable login account',
  'problem.supplier.profileWorkerRequired':
    'Only existing worker accounts can receive a supplier profile',
  'problem.supplier.profileHistoryLocked':
    'Supplier profile with canonical time history cannot be reassigned',
  'problem.supplier.grantOverlap': 'Supplier project grant overlaps an active grant',
  'problem.supplier.grantChanged': 'Active supplier project grant required',
  'problem.supplier.assignmentExists': 'Technician assignment already exists',
  'problem.supplier.dateOrderInvalid': 'End date must follow start date',
  'problem.supplier.reportPeriodDateInvalid':
    'Enter real start and end dates to view the operational report. Use YYYY-MM-DD dates.',
  'problem.supplier.reportPeriodOrderInvalid':
    'The report end date is before its start date. Choose an end date on or after the start date.',
  'problem.supplier.reportProjectRequired':
    'Choose an operational project before downloading this report.',
  'problem.supplier.reportProjectUnavailable':
    '{projectName} is {status} and is unavailable for operational reports. Choose an available project or review its status.',
  'problem.supplier.reportProjectScopeChanged':
    'This project is not in your report. Choose a project you can access or ask the owner to review your access.',
  'problem.supplier.reportSupplierUnavailable':
    'The selected supplier is no longer available for this report. Choose another supplier.',
  'problem.supplier.reportNoProjects':
    'No operational projects are available under your current access. Review project access or contact an owner.',
  'problem.supplier.reportSignInRequired':
    'Your session ended. Sign in again, then return to this operational report.',
  'problem.supplier.reportRoleRequired':
    'Your current role cannot download supplier operational reports. Return to your work or contact an owner.',
  'problem.supplier.reportServiceUnavailable':
    'The operational report could not be prepared. No data was changed. Try again later. Reference: {correlationId}.',
  'problem.supplier.reportCsvNetworkUnavailable':
    'The report CSV could not be reached. No data was changed. Check your connection and download it again.',
  'problem.supplier.reportCsvInvalidResponse':
    'The report CSV could not be verified. No data was changed. Review the report filters before downloading again.',
  'problem.supplier.reportUnavailableProjectOption': 'Previously selected project (unavailable)',
  'problem.supplier.batchTechnicianRequired': 'Select at least one technician',
  'problem.supplier.batchLimit': 'A time batch is limited to 100 technicians',
  'problem.supplier.batchReplayChanged': 'Batch request was already used with different values',
  'problem.supplier.draftRequired': 'Select at least one draft',
  'problem.supplier.draftBatchLimit': 'A submission batch is limited to 100 drafts',
  'problem.supplier.draftSelectionInvalid': 'The selected drafts are invalid',
  'problem.supplier.timeSubmitStale': 'Time entry changed or cannot be submitted',
  'problem.supplier.timeSubmissionChanged':
    'This time draft changed before submission. Review its current version before trying again.',
  'problem.supplier.timeSubmissionStateBlocked':
    'This time entry is no longer a draft, so this request did not submit it. Review its current status and correction options.',
  'problem.supplier.timeSubmissionLocked':
    'This time entry has a financial lock and cannot be submitted here. Contact an Owner about the permitted adjustment.',
  'problem.supplier.timeSubmissionNoneSubmitted': 'This request did not submit any time drafts.',
  'problem.supplier.timeSubmissionAttempted': 'Time entries in this submission attempt: {count}',
  'problem.supplier.timeSubmissionCurrentState': 'Current status: {status}',
  'problem.supplier.timeSubmissionUnavailable':
    'This selected time entry is no longer available in the current list.',
  'problem.supplier.timeSubmissionReviewRequired':
    'Review the current drafts before deciding whether to submit again.',
  'problem.supplier.timeEditStale': 'Time entry changed or cannot be edited',
  'problem.supplier.timeDiscardStale':
    'This draft changed or can no longer be discarded. Review its current state before trying again.',
  'problem.supplier.timeDraftLocked': 'Only an unlocked never-submitted time draft can change',
  'problem.supplier.timeCorrectionLocked':
    'This correction draft cannot be edited or deleted here. Review its correction record.',
  'problem.supplier.timeCorrectionRequired':
    'Returned, submitted, or approved time requires the reviewed correction path',
  'problem.supplier.timeCorrectionExists': 'A correction draft already exists for this time entry',
  'problem.supplier.timeCorrectionState':
    'Only approved or reviewer-returned time can create a correction draft',
  'problem.supplier.timeFinanceLocked':
    'This time has financial history and cannot be changed here. Contact an Owner about an explicit adjustment.',
  'problem.supplier.timeCorrectionReplay': 'Correction request conflicts with prior replay',
  'problem.supplier.timeCorrectionReason': 'The reason is optional. Use up to 2,000 characters.',
  'problem.supplier.timeCorrectionEmpty':
    'Change at least one operational field before creating a correction',
  'problem.supplier.statusInvalid': 'Invalid supplier status',
  'problem.supplier.technicianStatusInvalid': 'Invalid technician status',
  'problem.supplier.batchModeInvalid': 'Choose shared or individual hours',
  'problem.supplier.batchHoursRequired': 'Enter hours for every selected technician',
  'problem.supplier.batchHoursInvalid': 'Enter valid hours for every selected technician',
  'problem.supplier.batchHoursRange':
    'Individual hours must be greater than zero and no more than 24',
  'problem.supplier.batchModeConflict': 'Individual hours cannot include a shared time interval',
  'problem.supplier.intervalRequired': 'Start and end time are both required',
  'problem.supplier.intervalInvalid': 'The time interval or break is invalid',
  'problem.supplier.durationRequired': 'Enter hours, or a start and end time',
  'problem.supplier.durationRange': 'Duration must be greater than zero and no more than 24 hours',
  'problem.supplier.durationModeInvalid': 'Choose duration or time interval',
  'problem.supplier.phoneTooLong': 'Phone is too long',
  'problem.supplier.addressTooLong': 'Address is too long',
  'problem.supplier.notesTooLong': 'Notes are too long',
  'problem.supplier.companyTooLong': 'Company is too long',
  'problem.supplier.contactNameTooLong': 'Contact name is too long',
  'problem.supplier.profileWorkerUnavailable': 'Worker not found',
  'problem.supplier.grantRequired': 'Current supplier project grant required',
  'problem.supplier.technicianScopeRequired': 'Supplier technician project scope required',
  'problem.supplier.scopeRequired': 'Supplier scope required',
  'problem.supplier.coordinatorAccessChanged': 'Active supplier coordinator access required',
  'problem.supplier.ownerRequired': 'Owner administration required',
  'problem.supplier.accountRoleChanged': 'Account role changed',
  'problem.supplier.draftRecorderRequired':
    'Only the coordinator who recorded this draft may discard it',
  'problem.supplier.minutesInvalid': 'Enter actual hours between 0 and 24.',
  'problem.supplier.breakInvalid': 'Enter a valid break in decimal hours within the shift.',
  'problem.supplier.timeNotFound':
    'This time entry is no longer available. Review the current drafts.',
  'problem.supplier.timeCorrectionStale': 'Returned correction changed before retry',
  'problem.supplier.timeAssignmentDate': 'Worker assignment does not cover corrected work date',
  'problem.supplier.timeAssignmentRequired':
    'The technician no longer has an active assignment for this project and date. Contact an Owner.',
  'problem.supplier.timeOwnershipRequired': 'Time entry ownership required',
  'problem.supplier.batchRequestInvalid': 'Batch request is invalid',
  'problem.supplier.timeWeekUnchanged': 'Source and target weeks must differ',
  'problem.supplier.existingIntervalInvalid':
    'An existing time interval needs review before new time can be saved.',
  'problem.supplier.sessionExpired': 'Live authenticated session required',
  'problem.supplier.correctionConfigurationMissing': 'Deployment identity is not configured',
  'problem.supplier.confirmStatusChange': 'Confirm this status change before saving.',
  'problem.supplier.profileInvalid': 'Choose a valid supplier profile.',
  'problem.supplier.dateInvalid': 'Enter a real date in YYYY-MM-DD format.',
  'problem.supplier.requiredField': 'Complete this required field.',
  'problem.supplier.assignmentGrantEnd':
    'This assignment would extend beyond the coordinator’s authorization ending {grantEnd}. Ask an Owner to review the grant or shorten the assignment.',
  'problem.supplier.clockFormatInvalid': 'Enter a valid time in HH:mm format.',
  'problem.supplier.batchNoneSaved': 'No time entry was saved.',
  'problem.management.ownerRequired': 'Owner access is required for this change. Contact an Owner.',
  'problem.management.confirmOperation': 'Confirm the operation before saving.',
  'problem.management.kindInvalid': 'Choose an available management area before saving.',
  'problem.management.recordTypeInvalid': 'Choose an available record type before saving.',
  'problem.management.operationInvalid':
    'This operation is unavailable for the selected record. Review the available actions before trying again.',
  'problem.management.versionInvalid':
    'This record version is missing or invalid. Review the updated record before trying again.',
  'problem.finance.previewInvalidFields':
    'Check the highlighted example fields and calculate again.',
  'problem.finance.previewPayerConflict':
    'A customer-direct expense cannot also have been advanced by the worker. Change the expense treatment or payer.',
  'problem.finance.previewPeriodInvalid':
    'Enter valid example and anchor dates before calculating billing periods.',
  'problem.finance.previewCalculationInvalid':
    'The example cannot be calculated with these values. Review the rates, hours, and multipliers.',
  'problem.finance.previewRoleRequired':
    'Finance access is required to calculate this example. Contact Finance or an owner.',
  'problem.finance.previewSessionRequired':
    'Sign in again before calculating this Finance example.',
  'problem.finance.input.projectReimbursement':
    'Review the project worker reimbursement mode, version, and reason.',
  'problem.finance.input.workerReimbursement':
    "Review the person's worker reimbursement mode, version, and reason.",
  'problem.finance.input.assignmentExpensePolicy':
    "Review the person expense policy's dates, payer, worker reimbursement, customer recovery, and reason.",
  'problem.finance.input.assignmentCommercialFallback':
    "Review the assignment's commercial fallback choices and version.",
  'problem.finance.input.assignmentCommercialReferences':
    "Review the assignment's commercial rule references and version.",
  'problem.finance.input.legalEntityRevision':
    "Review the issuing legal entity's dates, identity, currency, address, and reason.",
  'problem.finance.input.projectLegalEntityAssignment':
    'Review the project issuing authority and effective period.',
  'problem.finance.input.expenseClassification':
    "Review this expense's commercial treatment, tax rate, and version.",
  'problem.finance.input.expensePlanningDates': "Review the expense's planning dates.",
  'problem.finance.input.settlementPlanning':
    "Review the worker settlement's expected payment date.",
  'problem.finance.input.projectCommercialPolicy': "Review the project's commercial policy fields.",
  'problem.finance.input.compensationRule':
    "Review the worker compensation rule's rate, scope, and effective dates.",
  'problem.finance.input.compensationRuleReference':
    'Choose a current worker compensation rule before changing it.',
  'problem.finance.input.settlementPeriod': 'Review the worker compensation settlement period.',
  'problem.finance.input.compensationPayment':
    "Review the worker payment's payee, amount, date, and reference.",
  'problem.finance.input.paymentReversal':
    'Review the worker payment reversal reference and reason.',
  'problem.finance.input.reimbursement':
    "Review the worker reimbursement's expense, amount, and payment reference.",
  'problem.finance.input.clientLaborRate':
    "Review the customer labor rate's scope, amount, and effective dates.",
  'problem.finance.input.clientRateReference':
    'Choose a current customer labor rate before changing it.',
  'problem.finance.input.internalCostRule':
    "Review the internal cost rule's scope, amount, and effective dates.",
  'problem.finance.input.internalCostReference':
    'Choose a current internal cost rule before changing it.',
  'problem.finance.input.assignmentOverride':
    "Review the assignment rate override's scope, rate, and effective dates.",
  'problem.access.userSelectionInvalid':
    'The selected person is no longer available. Review the team directory before saving.',
  'problem.access.personSelectionRequired': 'Choose a person before continuing.',
  'problem.access.nameRequired': 'Enter a name before saving.',
  'problem.access.emailRequired': 'Enter an email address before saving.',
  'problem.access.roleRequired': 'Choose a role before saving.',
  'problem.access.confirmationMismatch': 'Type the current email exactly to confirm this change.',
  'problem.access.roleChangeFieldsInvalid':
    'Select a user and role and confirm the current email before changing access.',
  'problem.access.offboardFieldsInvalid':
    'Select a user and confirm the current email before removing portal access.',
  'problem.billing.planningDatesInvalid':
    'Check the planned issue date, collection date, and record version before saving.',
  'problem.billing.streamFieldsInvalid':
    'Check the billing stream fields and choose valid project, cadence, currency, and dates.',
  'problem.billing.streamEffectiveDateOverlap':
    'A billing stream already starts on or after this date. Review the existing stream and choose a later effective date if appropriate.',
  'problem.billing.legalEntityFieldsInvalid':
    'Check the legal entity name, code, address, and currency before saving.',
  'problem.billing.issuerCodeExists':
    'An invoice issuer already uses this code. Review the existing issuers and enter a different code.',
  'problem.billing.issuerApprovedInvoiceBlocksArchive':
    'This issuer has an approved invoice. Review and issue or recalculate that invoice before deciding whether to archive the issuer.',
  'problem.billing.issuerIdentifierTooLong':
    'Tax or registration identifier must be 1,000 characters or fewer. Shorten it before saving the issuer.',
  'problem.billing.issuerUnavailable':
    'This invoice issuer is no longer active. Review the current issuers before changing it.',
  'problem.billing.issuerNameInvalid': 'Enter an issuer name of 1 to 300 characters.',
  'problem.billing.issuerAddressInvalid': 'Enter an issuer address of 1 to 2,000 characters.',
  'problem.billing.numberPolicyFieldsInvalid':
    'Check the invoice number prefix, digits, effective date, and accountant approval date.',
  'problem.billing.taxProfileFieldsInvalid':
    'Check the tax profile name, currency, effective date, and component rate.',
  'problem.billing.taxProfileIssuerCurrencyMismatch':
    'The selected invoice issuer uses another currency. Review the issuer and choose its currency or a suitable issuer before saving the tax profile.',
  'problem.billing.packDeploymentIdentityMissing':
    'The Accounting Pack cannot be created because this deployment is missing its identity configuration. Contact support to restore the configuration before creating the pack.',
  'problem.billing.packIssuerEffectiveDateGap':
    'An invoice issuer has no legal revision covering this Accounting Pack’s period end. Contact support to review the dated issuer history. Your selected period is retained; changing current issuer details does not repair historical coverage.',
  'problem.billing.packIssuerCoverageEnds':
    'Issuer “{issuerName}” ({currency}) only has legal details until {coveredUntil}, so a pack ending {periodEnd} cannot include its {currency} invoices and expenses. Choose dates ending on or before {coveredUntil}, or open Company and numbering and give this issuer legal details for the whole period (or move its projects to an active {currency} issuer).',
  'problem.billing.packExpenseNeedsProjectCurrency':
    "The {amount} expense of {spentOn} (project {projectNumber}) has no verified amount in {projectCurrency}, the project's currency. Open the expense and correct its currency or amount (or return it to the worker), then generate the pack again — or choose dates that leave out {spentOn}.",
  'problem.remedy.reviewIssuer': 'Open issuers',
  'problem.remedy.openExpense': 'Open the expense',
  'problem.billing.packSourceReconciliationRequired':
    'This Accounting Pack does not reconcile with its preserved financial sources. Contact support to review the affected obligations and source history. Your selected dates are retained; reversing a payment or changing historical records is not a repair.',
  'problem.billing.packExpenseCurrencyReviewRequired':
    "An approved expense needs verified amounts in the project's currency before this Accounting Pack can be created. Open the expense and correct its currency or amount (or return it to the worker), then generate the pack again. Your selected period is retained.",
  'problem.remedy.contactSupport': 'Contact support',
  'problem.billing.streamSelectionRequired':
    'Choose a billing stream before changing or archiving it.',
  'problem.billing.fixedAmountInvalid':
    'Enter a non-negative exact fixed amount before saving the billing stream.',
  'problem.billing.legalEntitySelectionRequired':
    'Choose a legal entity before changing or archiving it.',
  'problem.billing.taxProfileSelectionRequired':
    'Choose a tax profile before changing or archiving it.',
  'problem.billing.draftPeriodInvalid':
    'Choose a billing stream and valid start and end dates for the draft.',
  'problem.billing.adjustmentFieldsInvalid':
    'Choose an invoice and enter a valid adjustment type, amount, and reason.',
  'problem.billing.invoiceSelectionInvalid': 'Choose a valid invoice before continuing.',
  'problem.billing.paymentFieldsInvalid':
    'Check the payment amount, currency, received date, reference, and request key.',
  'problem.billing.reversalFieldsInvalid':
    'Check the reversal amount, effective date, reason, and request key.',
  'problem.billing.readOnlyRole':
    'Your current role can view billing records but cannot change them. Contact a finance administrator for access.',
  'problem.billing.invalidForm':
    'The billing form could not be read. Reload the page and submit it again.',
  'problem.billing.amountOutOfRange':
    'This amount is too large to process. Review the ledger and enter a smaller amount.',
  'problem.billing.accountInactive':
    'Your account is no longer active. Contact an owner to review access.',
  'problem.billing.readinessSignInRequired':
    'Your session ended. Sign in again before checking the billing period.',
  'problem.billing.readinessSelectionInvalid':
    'Choose a billing stream and valid start and end dates before checking the period.',
  'problem.billing.readinessAccountInactive':
    'Your account is no longer active. Contact an owner to review billing access.',
  'problem.billing.readinessAccessRequired':
    'Your current role cannot check this billing period. Contact a finance administrator to review access.',
  'problem.billing.readinessStreamUnavailable':
    'This billing stream is no longer available. Review setup and choose an active stream.',
  'problem.billing.readinessOutsideEffectiveDates':
    'The selected dates are outside this billing stream’s effective dates. Review setup and the period.',
  'problem.billing.readinessCadenceMismatch':
    'The selected dates do not match the configured cadence. Choose a complete period for this stream.',
  'problem.billing.readinessPeriodInvalid':
    'The selected period is invalid. Review its start and end dates before checking again.',
  'problem.billing.readinessUnavailable':
    'This period could not be checked right now. Check again; this check does not create an invoice draft.',
  'problem.billing.closePeriodFieldsInvalid':
    'Choose a billing stream and valid dates before closing the period.',
  'problem.billing.voidFieldsInvalid':
    'Choose an invoice and enter a reason and request key before voiding it.',
  'problem.billing.emailChoiceRequired':
    'Choose whether to send the invoice email before continuing.',
  'problem.billing.sendFieldsInvalid':
    'Choose an invoice and use a valid request key before marking it sent.',
  'problem.billing.accountingPeriodInvalid':
    'Choose valid start and end dates for the accounting pack. Empty dates use the previous complete month.',
  'problem.billing.accountingPeriodTooShort':
    'Choose an accounting period of at least two calendar dates.',
  'problem.accountingPack.sourceChanged':
    'Source records changed after this Accounting Pack was generated. Review the changes and explicitly generate a new version before downloading current-period artifacts.',
  'problem.localizedPdf.retryNotFailed':
    'This PDF is not failed. Refresh its status before retrying.',
  'problem.localizedPdf.retryNotAllowed':
    'This PDF failure cannot be retried. Review the current record and ask an authorized owner to investigate before requesting another PDF.',
  'problem.localizedPdf.retryLimitReached':
    'This PDF reached its retry limit. Ask an authorized owner to review the failure before requesting another PDF.',
  'problem.localizedPdf.retryStale':
    'The PDF changed during retry. Refresh its status before taking another action.',
  'problem.localizedPdf.downloadPending':
    'This PDF is still being prepared. Refresh its status and download when it is ready.',
  'problem.localizedPdf.downloadFailed':
    'This PDF could not be prepared. Refresh its status; retry only if the updated record offers that action.',
  'problem.localizedPdf.downloadIntegrity':
    'The PDF failed its integrity check and download was blocked. Ask an authorized owner to review the artifact.',
  'problem.localizedPdf.downloadUnavailable':
    'This PDF is unavailable or your access changed. Refresh the record and request a current PDF if permitted.',
  'problem.localizedPdf.downloadStale':
    'The PDF is no longer ready to download. Refresh its status before trying again.',
  'problem.localizedPdf.requestInvalid':
    'The PDF request is invalid. Review the selected document and language, then try again.',
  'problem.localizedPdf.requestChanged':
    'The PDF source or request values changed since this request was first made. Review the current record before generating again.',
  'problem.localizedPdf.downloadNetwork':
    'The PDF download could not be confirmed. Check its status before trying again.',
  'problem.localizedPdf.retryUncertain':
    'We could not confirm whether the PDF retry started. Refresh its status before trying again; another retry will not start while its status is unknown.',
  'problem.localizedPdf.retryStillFailed':
    'The status check shows this PDF is still failed. Review the current error and retry only if the action is still offered.',
  'problem.localizedPdf.requestUncertain':
    'We could not confirm whether PDF generation started. Refresh its status before requesting it again; another request will not be sent while its status is unknown.',
  'problem.localizedPdf.requestStillFailed':
    'The status check shows this language’s PDF is still failed. Review the current error before requesting another generation.',
  'problem.localizedPdf.invoiceSnapshotRequired':
    'This invoice has no issued snapshot to render. Review the invoice status before requesting a PDF.',
  'problem.localizedPdf.unexpected':
    'We could not confirm this PDF action. Check the current PDF status before trying again. Reference: {correlationId}.',
  'problem.accountingPack.exportProcessing':
    'The {format} export is still being prepared. Check this Accounting Pack’s status before downloading.',
  'problem.accountingPack.exportFailedRetryable':
    'The {format} export failed; other formats may still be available. Review the pack and retry this format.',
  'problem.accountingPack.exportUnavailable':
    'The {format} export is unavailable. Review the Accounting Pack status and source records before trying again.',
  'problem.accountingPack.retryNotReady':
    'The {format} export is not in a failed state that can be retried. Check its current status.',
  'problem.accountingPack.retryLimit':
    'The {format} export reached its retry limit. Ask the owner or Finance team to review the pack.',
  'problem.accountingPack.alreadyReady':
    'The {format} export is already ready. Download the existing file.',
  'problem.accountingPack.finalImmutable':
    'This Accounting Pack is final and cannot be retried. Review the final pack or contact Finance.',
  'problem.accountingPack.signInRequired': 'Sign in to review this Accounting Pack.',
  'problem.accountingPack.notFound': 'This Accounting Pack is unavailable.',
  'problem.accountingPack.retryKeyInvalid':
    'This retry request could not be identified safely. Review the Accounting Pack status before trying again.',
  'problem.accountingPack.exportServiceUnavailable':
    'We could not verify whether the {format} file is available. Review this Accounting Pack’s status before trying again. Reference: {correlationId}.',
  'problem.accountingPack.retryServiceUnavailable':
    'The retry was not queued because Accounting Pack access is temporarily unavailable. Review the packs you can access before trying again. Reference: {correlationId}.',
  'problem.workerStatement.signInRequired': 'Sign in to view your worker statement.',
  'problem.workerStatement.roleRequired':
    'Worker statements are available only to workers and project managers viewing their own pay.',
  'problem.workerStatement.notFound':
    'This worker statement is unavailable. Open My Pay to review your statements.',
  'problem.workerStatement.periodInvalid':
    'Choose a valid From and Through date; From must be on or before Through.',
  'problem.pay.periodInvalid':
    'Choose one valid From and Through date; Through must be on or after From.',
  'problem.pay.startInvalid': 'Enter one real From date in YYYY-MM-DD format.',
  'problem.pay.endInvalid': 'Enter one real Through date in YYYY-MM-DD format.',
  'problem.pay.endBeforeStart':
    'Through must be on or after From. Change either date and apply the period again.',
  'problem.workerStatement.localeInvalid': 'Choose English, Spanish, or Portuguese.',
  'problem.workerStatement.requestInvalid':
    'The statement request is incomplete. Review the period and try again.',
  'problem.workerStatement.requestKeyInvalid':
    'This request could not be matched safely. Review My Pay before requesting again.',
  'problem.workerStatement.refreshInvalid':
    'The refresh choice is invalid. Review My Pay and try again.',
  'problem.workerStatement.idempotencyConflict':
    'This request key was already used for different statement details. Review My Pay before requesting again.',
  'problem.workerStatement.retryNotFailed':
    'This statement has changed state. Review its current status before trying again.',
  'problem.workerStatement.retryNotAllowed':
    'This statement failure cannot be retried. Contact the owner or finance team for help.',
  'problem.workerStatement.outdated':
    'This statement was made with an older layout and can no longer be opened. Generate a new one for this period.',
  'problem.workerStatement.retryLimit':
    'This statement reached its retry limit. Contact the owner or finance team for help.',
  'problem.workerStatement.retryChanged':
    'This statement changed while retrying. Review its current status before trying again.',
  'problem.workerStatement.artifactPending':
    'This statement is still being prepared. Check its status again shortly.',
  'problem.workerStatement.artifactFailed':
    'This statement could not be prepared. Review its status and retry if offered.',
  'problem.workerStatement.renderFailed':
    'The statement could not be rendered. Retry this artifact if Retry is offered; otherwise contact the owner or finance team.',
  'problem.workerStatement.processingInterrupted':
    'Statement processing stopped before completion. Retry this artifact if Retry is offered; otherwise contact the owner or finance team.',
  'problem.workerStatement.integrityFailed':
    'This statement file did not pass its integrity check. Request help from the owner or finance team.',
  'problem.workerStatement.sourceInvalid':
    'Statement data could not be prepared. Contact the owner or finance team to review the source records before requesting again.',
  'problem.workerStatement.serviceUnavailable':
    'Statement generation is temporarily unavailable. Check My Pay for a completed statement before trying again.',
  'problem.workerStatement.unexpected':
    'We could not confirm whether the statement action completed. Check My Pay before trying again. Reference: {correlationId}.',
  'problem.workerStatement.networkUncertain':
    'We could not confirm whether the statement request completed. Check the statement status before requesting again.',
  'problem.workerStatement.downloadNetworkUnavailable':
    'The statement file could not be reached. Your statement was not changed. Check your connection and use Download again.',
  'problem.workerStatement.downloadInvalidResponse':
    'The statement file could not be verified. Your statement was not changed. Check its status in My Pay before downloading again.',
  'problem.workerStatement.downloadStatusUnknown':
    'The file could not be downloaded, and its current status could not be checked. Check My Pay before downloading again or requesting another statement.',
  'problem.workerStatement.signInAgain': 'Sign in again',
  'problem.workerStatement.returnToWork': 'Return to your work',
  'problem.workerStatement.queued': 'The statement is being prepared. Its status will update here.',
  'problem.workerStatement.ready': 'Your statement is ready to download.',
  'problem.workerStatement.retryAction': 'Retry statement',
  'problem.workerStatement.retrySameRequest': 'Retry the same statement request',
  'problem.workerStatement.checkStatus': 'Check statement status',
  'problem.billing.discountInvalid':
    'Enter a valid exact discount amount before saving the invoice draft.',
  'problem.report.autosaveRequestInvalid': 'Select a daily or PLC report to autosave.',
  'problem.report.autosaveStateChanged':
    'This report is {status}. Autosave is available only for drafts or reports returned for changes. Review the current report before saving.',
  'problem.report.autosaveTypeChanged':
    'This report has a different type than the open form. Review the current report before saving.',
  'problem.report.deleteRequestInvalid':
    'Select a draft with its current version before deleting it.',
  'problem.correction.reasonRequired': 'Explain why the corrected draft is needed.',
  'problem.correction.requestInvalid': 'Select a record and provide a new correction request ID.',
  'problem.correction.patchInvalid':
    'The revised fields could not be read. Review the correction and try again.',
  'problem.correction.changesRequired':
    'Change at least one operational field before creating a corrected draft.',
  'problem.correction.withdrawReasonInvalid':
    'Explain the withdrawal in at least three characters.',
  'problem.correction.withdrawRequestInvalid':
    'Select a corrected draft with its current version before withdrawing it.',
  'problem.report.periodSelectionInvalid':
    'Select a project and a valid reporting period before generating reports.',
  'problem.report.technicalChangeFieldsInvalid':
    'Review the highlighted technical change fields before saving.',
  'problem.report.submissionFieldsInvalid':
    'Select a report type and its current version before submitting.',
  'problem.report.technicalChangeSubmissionInvalid':
    'Select a technical change with its current version before submitting.',
  'problem.report.technicalChangeProjectAccessRequired':
    'You cannot save a change for this project. Contact the project owner to review access.',
  'problem.report.technicalChangeSubmissionAccessRequired':
    'You cannot submit this technical change. Contact the project owner to review access.',
  'problem.report.technicalChangeProjectNotActive':
    'The project is no longer active for technical change submission. Contact the project owner to review its status.',
  'problem.report.technicalChangeAssignmentRequired':
    'An effective project assignment must cover this change. Contact the project owner to review access.',
  'problem.report.technicalChangeSubmissionChanged':
    'This technical change changed or is no longer a draft. Review its current version before submitting.',
  'problem.report.technicalChangeReportMismatch':
    'Select a technical report from the same project as this change.',
  'problem.report.technicalChangeSafetyDetailsRequired':
    'Enter validation and rollback information for this safety-impacting change.',
  'problem.planning.fieldsInvalid':
    'Review the highlighted planning assignment fields before saving.',
  'problem.planning.projectOptionsEmpty':
    'No project is available for planning. Project status or worker assignments may need review before a shift can be published.',
  'problem.operational.projectOptionsEmpty':
    'No project is available for this form. Access, assignment dates, or project status may need review before work can be recorded.',
  'problem.operational.workerOptionsEmpty':
    'No active worker is available to select for this form. Worker status or access needs review before a record can be created for someone.',
  'problem.operational.selectedProjectUnavailable':
    'The selected project is unavailable for this form. Its access, status, or assignment dates may have changed.',
  'problem.warning.financeClassificationBillingOnly':
    'This classification affects customer billing. Worker reimbursement is decided separately; review both before saving.',
  'Access restricted': 'Access restricted',
  'problem.warning.workerPaymentActualEvent':
    'Recording this payment confirms money was transferred. Check the amount, date, and reference against the bank record before continuing.',
  'problem.warning.operationalApprovalFinanceSeparate':
    'Approving confirms the recorded time or expense facts. Check the source and evidence before completing its operational review.',
  'problem.warning.operationalReturnFactualCorrection':
    'Returning asks the author to correct the record’s factual details. State the specific change needed and verify the resulting review state.',
  'problem.warning.timeSubmitReview':
    'Submitting this draft sends the time entry for review. Direct editing ends; later changes use the correction workflow.',
  'problem.warning.timeWeekSubmitAllDrafts':
    'Submitting this week sends all {count} draft time entries for {weekStart}–{weekEnd} for review, along with any draft meal expenses linked from Log time. Check each entry before continuing.',
  'problem.warning.projectLifecycleAssignments':
    'New assignments are unavailable while {projectName} is Closing or Closed. Review assignments and project status before changing it to {status}.',
  'problem.warning.supplierTimeBatchSubmission':
    'The {count} selected draft time entries dated {dates} will be submitted for review. Changes afterward require a correction. Review the selected entries before continuing.',
  'problem.warning.supplierTimeSubmission':
    'The draft time entry dated {dates} will be submitted for review. Changes afterward require a correction. Review it before continuing.',
  'problem.warning.billingDiscardDraft':
    'Discarding this draft may release reserved source records and return the billing period to Ready. Review the invoice, its sources, and the period before continuing.',
  'problem.warning.billingDiscardApproved':
    'Discarding this approved invoice removes its approval and may release reserved source records and reopen the billing period. Review the invoice and its sources before continuing.',
  'problem.warning.billingArchiveStream':
    'Archiving disables this billing stream for future periods. Approved invoices using it must be issued or recalculated first. Review those invoices before continuing.',
  'problem.warning.billingDiscardSourceLinkedFinance':
    'Finance cannot discard this draft because it has invoice lines or linked source records. Review the invoice and permitted correction path, or ask an owner to review the case.',
  'problem.billing.historicalIssueMarkers':
    'This invoice is labeled Draft or Approved but already has an invoice number or issue date. Do not change its state with these controls. Review its history and use an issued-invoice correction when appropriate.',
  'problem.warning.expensePayerSeparateTreatment':
    'Who paid records the actual payer. Worker reimbursement and customer billing treatment are decided separately under the applicable policy; selecting a payer does not approve either.',
  'problem.warning.reportAttachmentCorrectionAvailable':
    'This report is approved. Its attachments cannot be changed. Create an audited correction draft to add new evidence to the correction.',
  'problem.warning.reportAttachmentContactOwner':
    'This report is approved or finalized. Its attachments cannot be changed. Ask the project owner to review the permitted correction path before adding new evidence.',
  'problem.warning.reportAttachmentReviewHistory':
    'This report is approved or finalized. Its attachments cannot be changed. Review its history and any existing correction to determine the permitted next step.',
  'problem.warning.reportDeleteDraft':
    'Deleting this draft removes its source record and records the action in the audit trail. Review the draft fields before deleting it.',
  'problem.remedy.reviewReportHistory': 'Review report history',
  'problem.billing.warningDraftPeriodScope':
    'Only approved, eligible, unbilled records within the selected dates enter this draft. Check the period and pending records before saving.',
  'problem.billing.noActiveIssuerForProjectCurrency':
    'No active invoice issuer is available for {projectName} in {currency}. An owner must configure an active issuer in that currency before this billing stream can be saved.',
  'problem.billing.warningIssueLocksDraft':
    'Issuing assigns the invoice number and fixes the approved draft as an immutable issued snapshot. Review the invoice and report language before issuing.',
  'problem.billing.warningDeliveryUncertain':
    'A previous email delivery is marked uncertain. Check its delivery status before sending another copy.',
  'problem.billing.warningAdjustmentAudit':
    'Creating this adjustment records an audited line in a separate credit, debit, or correction draft. The issued invoice stays unchanged. Review the new draft before approval.',
  'problem.accounting.warningPackNewVersion':
    'Review the generated artifacts before finalizing. If source records change later, generate a new pack version; finalized packs remain historical.',
  'problem.remedy.reviewOperationalRecord': 'Review this record',
  'problem.remedy.reviewPdfRecord': 'Review this document’s current record',
  'problem.remedy.contactPdfOwner': 'Contact an authorized owner about this PDF',
  'problem.remedy.reviewTimeDraft': 'Review time draft',
  'problem.remedy.reviewWeekDrafts': 'Review week drafts',
  'problem.remedy.reviewExpensePayer': 'Review who paid',
  'problem.operational.assignmentUnavailableForDate':
    'No assignment covers this worker and date. Choose another date or request an assignment review.',
  'problem.planning.cancelFieldsInvalid':
    'Select a planning assignment with its current version before cancelling.',
  'problem.workforce.skillFieldsInvalid': 'Enter a valid skill code and name before saving.',
  'problem.workforce.workerSkillFieldsInvalid':
    'Select a worker, skill, and valid proficiency before saving.',
  'problem.workforce.skillSelectionRequired': 'Select a skill before continuing.',
  'problem.workforce.workerSkillSelectionRequired':
    'Select a worker and skill before removing the skill.',
  'problem.workforce.availabilityFieldsInvalid':
    'Select a worker, availability status, and valid dates before saving.',
  'problem.client.fieldsInvalid':
    'Some client details are missing or invalid. Correct the highlighted fields before saving.',
  'problem.client.timezoneInvalid':
    'Enter a valid time zone, such as Europe/Madrid or UTC, then save again.',
  'problem.client.codeAlreadyUsed':
    'This client code is already used. Enter a different code or review the existing client.',
  'problem.operational.routeRestricted':
    'Your account does not have access to this page. Return to a section available to your role.',
  'problem.warning.workerPayMissingCompensationRuleOne':
    '1 time record is excluded from your compensation estimate because no applicable rule exists or its currency does not match the project.',
  'problem.warning.workerPayMissingCompensationRuleMany':
    '{count} time records are excluded from your compensation estimate because no applicable rules exist or their currencies do not match the projects.',
  'problem.client.contactFieldsInvalid':
    'Some contact details are missing or invalid. Correct the highlighted fields before saving.',
  'problem.project.idRequired': 'Select a project before continuing.',
  'problem.projectDetail.periodDateInvalid':
    "Enter a valid start and end date for this project's finance period.",
  'problem.projectDetail.timezoneInvalid':
    'This project has an invalid time zone. An owner must correct it in Edit project before reviewing billing setup.',
  'problem.workerPay.filterDuplicate':
    'A worker pay review filter was supplied more than once. Keep one value per field, then apply the period again.',
  'problem.workerPay.periodDateInvalid': 'Enter valid start and end dates to review worker pay.',
  'problem.workerPay.periodRangeReversed':
    'The end date is before the start. Choose an end date on or after the start date.',
  'problem.workerPay.workerUnavailable':
    'The selected worker is no longer available for this review. Choose another worker, then apply the period again.',
  'problem.workerPay.unavailableWorkerOption': 'Previously selected worker is no longer available',
  'problem.workerPay.filterNotApplied':
    'Pay figures and records are unavailable until you correct these filters.',
  'problem.projectDetail.periodDateDuplicate':
    'A finance period date was supplied more than once. Keep one start date and one end date, then review the period.',
  'problem.projectDetail.periodRangeReversed':
    'The period end is before the start. Choose an end date on or after the start date.',
  'problem.projectDetail.periodNotApplied':
    'Finance figures are unavailable until you correct these dates.',
  'problem.projectDetail.periodFilter': 'Finance period',
  'problem.projectDetail.reviewPeriod': 'Review finance period',
  'problem.project.versionRequired':
    'The project version is missing or invalid. Review the current project before continuing.',
  'problem.project.fieldsInvalid':
    'Some project details or initial worker selections are missing or invalid. Correct the highlighted fields.',
  'problem.project.initialWorkersRequireFinanceSetup':
    'Create the project first, then assign each worker with authorized internal cost, compensation, and effective dates.',
  'problem.milestone.fieldsInvalid':
    'Some milestone details are missing or invalid. Correct the highlighted fields.',
  'problem.milestone.recordInvalid':
    'The milestone reference or version is invalid. Review the current milestone before submitting.',
  'problem.project.scheduleFieldsInvalid':
    'The schedule has missing or invalid days, dates, or hours. Correct the highlighted fields.',
  'problem.project.scheduleTimezoneInvalid':
    'Enter a valid IANA time zone, such as Europe/Madrid or UTC, then save again.',
  'problem.project.timezoneInvalid':
    'Enter a valid IANA time zone, such as Europe/Madrid or UTC, then save again.',
  'problem.assignment.fieldsInvalid':
    'The assignment has missing or invalid project, worker, date, or time details. Correct the highlighted fields.',
  'problem.assignment.financeTermsRequired':
    'Enter the internal hourly cost, compensation rate and basis, and effective dates before assigning this worker.',
  'problem.assignment.financeDatesMismatch':
    'Finance effective dates must exactly cover the assignment dates. Correct the highlighted dates.',
  'problem.assignment.financeRuleOverlap':
    'Finance terms already cover this worker, project, and period. Review the existing rules before assigning.',
  'problem.assignment.financeSaveBlocked':
    'The assignment and finance terms could not be saved together. Nothing was saved. Review the details and try again.',
  'problem.assignment.financeSetupRequired':
    'This assignment needs internal cost and compensation that cover every assigned date. Ask the project owner to set the terms before trying again.',
  'problem.assignment.financeCoverageRequired':
    'The updated assignment dates need internal cost and compensation covering every date. Set the terms before extending the assignment.',
  'problem.assignment.startOutsideProjectDates':
    'The assignment start must fall within the project dates. Review the project dates or choose another start.',
  'problem.approval.timeCostAndCompensationRequired':
    'Finance review cannot finish for {workerName} on {projectName} ({workDate}): internal cost and worker compensation are missing. Set both terms before reviewing this entry again.',
  'problem.approval.timeCostRequired':
    'Finance review cannot finish for {workerName} on {projectName} ({workDate}): internal cost is missing. Set the cost before reviewing this entry again.',
  'problem.approval.timeCompensationRequired':
    'Finance review cannot finish for {workerName} on {projectName} ({workDate}): worker compensation is missing. Set compensation before reviewing this entry again.',
  'problem.client.idRequired': 'Select a client before continuing.',
  'problem.client.versionRequired':
    'The client version is missing or invalid. Review the current client before continuing.',
  'problem.client.transitionStatusInvalid': 'Choose a valid client status before saving.',
  'problem.client.transitionReasonRequired': 'Enter a reason for changing the client status.',
  'problem.project.transitionStatusInvalid': 'Choose a valid project status before saving.',
  'problem.project.transitionReasonRequired': 'Enter a reason for changing the project status.',
  'problem.client.contactIdRequired': 'Select a client contact before continuing.',
  'problem.assignment.idRequired': 'Select an assignment before continuing.',
  'problem.assignment.removalReasonRequired': 'Enter a reason for removing the assignment.',
  'problem.time.projectInvalid': 'Choose a valid project before saving time.',
  'problem.time.workDateInvalid':
    'Enter a valid work date. An active assignment must cover that date.',
  'problem.time.categoryInvalid': 'Choose a valid time category.',
  'problem.time.summaryInvalid': 'Describe the work in 3 to 5,000 characters.',
  'problem.time.clockInvalid': 'Enter start and end times in HH:mm format.',
  'problem.time.activityCodeInvalid': 'Enter an activity code of no more than 100 characters.',
  'problem.time.recordInvalid':
    'The time record ID or version is invalid. Review the current entry before trying again.',
  'problem.time.fieldsInvalid': 'Review the highlighted time fields before saving.',
  'problem.time.batchEntriesInvalid':
    'The batch entries could not be read. Review the daily drafts and save again.',
  'problem.time.batchCountInvalid': 'Choose between 1 and 31 daily entries for this batch.',
  'problem.time.batchEntryInvalid':
    'A daily entry has invalid project, date, category, duration, or work details. Review the batch before saving.',
  'problem.time.sheetWeekSent':
    'This week was already sent for approval, so its signed sheet stays attached.',
  'problem.time.sheetRemoveScope': 'Only the person who attached this sheet can remove it.',
  'problem.time.sheetScope':
    'You can attach a signed sheet only to a week of a project the person is assigned to.',
  'problem.time.sheetFile': 'Use a PDF or photo of the signed sheet (up to 20 MB).',
  'problem.time.sheetDuplicate':
    'This file is already stored. Choose the signed sheet for this week.',
  'problem.time.cellDetailInvalid':
    'Check the start, end and break of this day. Leave start and end empty to type hours only.',
  'problem.time.ownerAssignmentExtension':
    'This person has no assignment on this project for that day. Extend or create the assignment and save, or choose another day.',
  'problem.expense.ownerAssignmentExtension':
    'This person has no assignment on this project for that day. Extend or create the assignment and save the expense, or choose another day.',
  'problem.time.saveApproveOwnerOnly':
    'Only the owner can approve hours while logging them for another person.',
  'problem.time.sentNotApproved':
    'Hours were saved and sent, but could not be approved here. Approve them in Approvals.',
  'problem.time.batchOwnerRequired':
    'Only an owner can create time drafts for another worker. Contact the project owner to review access.',
  'problem.time.linkedExpenseMealsOnly': 'Only meals can be added in Log time.',
  'problem.time.linkedMealRequestInvalid':
    'The time and meal request ID is missing or invalid. Refresh the form, then review the entries before saving.',
  'problem.time.linkedMealFieldsInvalid':
    'Review the highlighted meal details before saving the time and expense drafts.',
  'problem.time.sourceWeekSame': 'Choose a different source week.',
  'problem.time.copyWeekInvalid':
    'Select valid source and destination dates before copying a week layout.',
  'problem.time.weekSelectionInvalid':
    'The selected week drafts are invalid. Review the current week and try again.',
  'problem.expense.projectInvalid': 'Choose a valid project before saving this expense.',
  'problem.expense.dateInvalid':
    'Enter a valid expense date. An active assignment must cover that date.',
  'problem.expense.vendorInvalid': 'Enter a vendor of no more than 200 characters.',
  'problem.expense.descriptionInvalid': 'Describe the expense in 3 to 5,000 characters.',
  'problem.expense.currencyInvalid': 'Choose a valid expense currency.',
  'problem.expense.payerInvalid': 'Select who actually paid this expense.',
  'problem.expense.paymentMethodInvalid': 'Enter a payment method of no more than 80 characters.',
  'problem.expense.receiptSelectionInvalid':
    'Choose a valid committed receipt for this project, or reattach the receipt.',
  'problem.expense.recordInvalid':
    'The expense record ID or version is invalid. Review the current expense before trying again.',
  'problem.expense.recordUnavailable':
    'This expense is no longer available. Review the expenses list before trying again.',
  'problem.expense.crewRequestIdInvalid':
    'Refresh the crew expense form and try again. The request ID is missing or invalid.',
  'problem.expense.amountTooLarge':
    'The expense amount is too large to save. Enter a smaller amount.',
  'problem.expense.projectAccessRequired':
    'You no longer have access to this project expense. Contact the project owner.',
  'problem.expense.ownershipRequired':
    'Only the worker who recorded this expense or an owner can change this draft.',
  'problem.expense.crewAccessRequired':
    'Your crew access no longer covers this expense. Contact the project owner.',
  'problem.expense.crewTimeAccessRequired':
    'Choose a crew time entry you recorded for this worker, then try again.',
  'problem.expense.ownerEntryRequired':
    'Only an owner can record an expense for another worker here.',
  'problem.expense.projectTimezoneRequired':
    'The project timezone needs review before you can record crew expenses. Contact the project owner.',
  'problem.expense.fieldsInvalid': 'Review the highlighted expense fields before saving.',
  'problem.expense.notSaved':
    'The expense was not saved. Try again; if it fails again, use "Add several" or tell J&A.',
  'problem.expense.receiptTypeOrSize':
    'Choose a JPG, PNG, WebP, HEIC, HEIF, or PDF receipt under 10 MB.',
  'problem.expense.receiptContentInvalid':
    'The receipt content does not match its file type. Choose a valid receipt and reattach it.',
  'problem.expense.receiptPathInvalid':
    'The receipt filename could not be used. Rename the file and reattach it.',
  'problem.remedy.reviewOwnerAccess': 'Review owner access',
  'problem.remedy.reviewUserStatus': 'Review user status',
  'problem.remedy.reviewExistingPerson': 'Review existing person',
  'problem.remedy.reviewSupplierProfile': 'Review supplier profile',
  'problem.remedy.reviewUserAccess': 'Review user access',
  'problem.remedy.reviewMailboxIdentity': 'Review mailbox identity',
  'problem.remedy.reviewUpdatedRecord': 'Review updated record',
  'problem.remedy.correctEmail': 'Correct email',
  'problem.remedy.enterReason': 'Enter a reason',
  'problem.access.lastOwnerRequired':
    'The last active owner must keep owner access. Add another owner before changing this role.',
  'problem.access.selfStatusBlocked':
    'An owner cannot change their own account status here. Ask another authorized owner to review the account.',
  'problem.access.canonicalOwnerProtected':
    'The designated owner account cannot be changed through this mailbox action.',
  'problem.access.directoryInputInvalid':
    'Correct the highlighted mailbox or invitation fields before continuing.',
  'problem.access.workerNameInvalid': 'Enter a person name of 160 characters or fewer.',
  'problem.access.workerEmailInvalid': 'Enter a valid email address of 254 characters or fewer.',
  'problem.access.workerRoleInvalid': 'Choose an available role from the person’s role list.',
  'problem.access.workerProfileChanged':
    'This person’s profile changed while you were saving. Review the current profile before trying again.',
  'problem.access.invalidForm':
    'The submitted form could not be read. Reload it and enter the details again.',
  'problem.access.invitationEmailChoiceInvalid': 'Choose whether to send the invitation email.',
  'problem.access.invitationExpiryInvalid': 'Choose an invitation expiry from 1 to 14 days.',
  'problem.access.invitationRoleInvalid': 'Choose a permitted invitation role.',
  'problem.access.mailboxAccountInvalid':
    'The mailbox reference is invalid. Choose an account from the current directory.',
  'problem.access.mailboxConfirmationInvalid':
    'Confirm the current mailbox email before changing its password.',
  'problem.access.mailboxDeploymentMismatch':
    'The selected mailbox is outside this deployment. Review the directory setup.',
  'problem.access.mailboxDestroyAuditPending':
    'The mailbox was deleted, but portal recording is pending. Check the directory and retry with the same request reference to finish recording it.',
  'problem.access.mailboxDestroyConfirmationInvalid':
    'Type the required delete confirmation for this mailbox before deleting it.',
  'problem.access.mailboxNameInvalid': 'Enter a mailbox display name of 1 to 160 characters.',
  'problem.access.mailboxOperationRejected':
    'The mailbox service rejected this change. Review the account state before trying again.',
  'problem.access.mailboxPasswordAuditPending':
    'The mailbox password may already have changed, but portal recording is pending. Check the account and retry with the same request reference to finish recording it.',
  'problem.access.mailboxRequestKeyInvalid':
    'The mailbox request reference is invalid. Reload this form before trying again.',
  'problem.access.mailboxRequestKeyReused':
    'This request reference was used for another mailbox action. Review the current account before starting a new request.',
  'problem.access.mailboxResultUncertain':
    'The mailbox may have changed, but its saved result is unavailable. Check the current account before retrying with the same request reference.',
  'problem.access.mailboxRoleInvalid': 'Choose a permitted portal role for this mailbox.',
  'problem.access.mailboxSelectionDuplicate':
    'The same mailbox was selected more than once. Keep one selection for each email.',
  'problem.access.mailboxSelectionRequired': 'Choose at least one mailbox.',
  'problem.access.mailboxServiceConfiguration':
    'Mailbox service access is not configured. Contact the owner before retrying.',
  'problem.access.mailboxServicePermission':
    'Mailbox service permissions prevent this change. Contact the owner to review service access.',
  'problem.access.mailboxServiceUnavailable':
    'The mailbox service is unavailable. The change may have succeeded; check the mailbox directory before retrying with the same request reference.',
  'problem.access.ownerIdentityConflict':
    'Owner identity records need review before mailbox synchronization can continue.',
  'problem.access.ownerMailboxMissing':
    'The designated owner mailbox is missing. Review the mailbox directory before synchronizing.',
  'problem.access.ownerRequired':
    'Only an owner can change invitation or mailbox access. Contact an owner.',
  'problem.access.userInactive':
    'This person’s portal access was removed. Use “Reactivate in portal” in the same mailbox panel to give access again and choose the role.',
  'problem.access.mailIdentityStale':
    'This mailbox link changed or was removed. Review the updated account before retrying.',
  'problem.access.reasonRequired': 'Enter a reason for this account access change.',
  'problem.access.emailAlreadyUsed':
    'A portal account already uses this email. Choose the existing person or another email.',
  'problem.access.personAlreadyHasLogin':
    'This person already has portal access. Review their existing account instead of creating another login.',
  'problem.access.personInactive':
    'The selected person is no longer active. Review their status or choose an active person.',
  'problem.access.personRoleMismatch':
    'The selected person has a different role. Review their role before granting this access.',
  'problem.access.personSupplierMismatch':
    'The selected person belongs to a different supplier profile. Review that profile before granting access.',
  'problem.access.supplierHistoryLocked':
    'This person has supplier time history. Review the existing supplier profile before changing its supplier.',
  'problem.access.supplierLoginRequired':
    'A supplier coordinator needs working portal access. Create or restore their login first.',
  'problem.access.supplierWorkerRequired':
    'Only worker accounts can receive a supplier profile. Choose a worker or review this person’s role.',
  'problem.access.emailInvalid': 'Enter a valid email address for this portal account.',
  'problem.access.workforceProfileInvalid': 'Choose a person and a valid workforce profile.',
  'problem.access.workforceSupplierRequired':
    'Choose a supplier before assigning the Supplier coordinator or External technician profile.',
  'problem.access.workforceSupplierInactive':
    'The selected supplier is no longer active. This workforce profile was not saved. Review supplier status or choose an active supplier.',
  'problem.access.workforceSupplierUnavailableOption':
    'Previously selected supplier is inactive or unavailable',
  'problem.remedy.reviewSupplierStatus': 'Review supplier status',
  'problem.access.accountInactive':
    'Your portal account is no longer active. Contact an owner to review access before changing the team.',
  'problem.access.teamSessionExpired':
    'Your session expired before this team change. Sign in again and review the current team directory before retrying.',
  'problem.access.workforceSupplierCue':
    'A supplier is required for Supplier coordinator and External technician profiles.',
  'problem.access.localCredentialsInvalid': 'Name and a 12–128 character password are required',
  'problem.access.passwordInvalid': 'Use a password with 12–128 characters.',
  'problem.access.passwordUnchanged': 'Choose a password that is different from the current one.',
  'problem.access.passwordCurrentInvalid': 'The current password is not correct.',
  'problem.access.passwordUserInactive':
    'Restore this person’s access before setting a new password.',
  'problem.access.passwordTargetNotAllowed':
    'This account’s password can only be changed from its own profile.',
  'problem.access.passwordMailUnavailable':
    'The mail server did not confirm the change, so nothing was changed and the old password still works. Try again in a few minutes.',
  'problem.access.passwordMailUnavailableFirst':
    'The mail server did not confirm the first password, so nothing was saved and this person cannot sign in yet. Try again in a few minutes.',
  'problem.access.passwordMailboxMismatch':
    'This person’s mailbox no longer matches their portal account. Review the Mailboxes tab before resetting the password.',
  'problem.access.passwordLocalSaveFailed':
    'The portal could not save the new password. Nothing was changed. Try again.',
  'problem.access.passwordLocalPending':
    'The Webmail password changed, but the portal could not save it yet. Submit the same new password again.',
  'problem.access.localRoleInvalid': 'Choose a valid access role.',
  'problem.access.supplierRequired': 'Select a supplier for this access role.',
  'problem.access.statusInvalid': 'Choose a person and a valid account status.',
  'problem.access.statusPersonUnavailable':
    'This person is no longer in the team directory. Review the current directory before changing account access.',
  'problem.access.workerProfileInvalid':
    'Complete the person’s name, email and role before saving.',
  'problem.access.linkedMailboxEmail':
    'This person has a linked mailbox address. Change the mailbox identity through the authorized mail account flow.',
  'problem.remedy.reviewAssignments': 'Review assignments',
  'problem.remedy.chooseAvailableWorker': 'Choose an available worker',
  'problem.project.clientCurrencyMismatch':
    'Project currency must match the selected client’s currency.',
  'problem.project.initialWorkerDuplicate':
    'A worker was selected more than once. Keep one entry for each worker.',
  'problem.project.initialWorkerUnavailable':
    'A selected worker is no longer active. Choose an available worker.',
  'problem.project.initialWorkerDateOutsideProject':
    'The worker assignment must start within the project dates. Review the start date.',
  'problem.project.assignmentOverlap':
    'This worker already has an overlapping assignment on this project. Review the existing assignment dates.',
  'problem.project.assignmentOverlapDates':
    'This person is already on this project from {starts} to {ends}. Choose a start date after {ends}.',
  'problem.project.assignmentWorkerUnavailable':
    'This worker is no longer active. Choose an available worker before assigning.',
  'problem.client.stale':
    'This client changed while you were editing. Review the updated client before saving again.',
  'problem.project.stale':
    'This project changed while you were editing. Review its current status before saving again.',
  'problem.assignment.stale':
    'This assignment changed while you were editing. Review the latest dates before saving again.',
  'problem.client.closeOpenProjects':
    'Close or archive the client’s open projects before closing the client.',
  'problem.project.clientArchived':
    'The client is archived. Review the client’s status before activating this project.',
  'problem.client.transitionNotAllowed':
    'The requested client status change is not allowed from its current status.',
  'problem.project.transitionNotAllowed':
    'The requested project status change is not allowed from its current status.',
  'problem.record.notArchived':
    'Only an archived record can be restored. Review its current status.',
  'problem.record.restoreTargetMissing':
    'This archived record has no safe previous status to restore. Contact the owner for review.',
  'problem.client.deleteHasProjects':
    'This client still has projects. Review those projects and archive the client instead if history must be kept.',
  'problem.client.deleteHasInvoices':
    'This client is referenced by invoice history. Archive the client instead of deleting it.',
  'problem.client.contactBillingHistory':
    'This contact is used by billing history and cannot be deleted. Update the active billing contact instead.',
  'problem.client.billingContactRequired':
    'Keep a billing email or another billing contact before removing this contact.',
  'problem.assignment.inactive':
    'This assignment is no longer active. Review the current assignment before making changes.',
  'problem.project.activeClientRequired':
    'The selected client is no longer active. Choose an active client or review its status.',
  'problem.project.managerUnavailable':
    'The selected project manager is no longer active. Choose an available manager.',
  'problem.project.deleteHasTime':
    'This project has time entries and cannot be deleted. Archive the project instead.',
  'problem.project.deleteHasExpenses':
    'This project has expenses and cannot be deleted. Archive the project instead.',
  'problem.project.deleteHasInvoices':
    'This project has invoices and cannot be deleted. Archive the project instead.',
  'problem.project.deleteHasDailyReports':
    'This project has daily field reports and cannot be deleted. Archive the project instead.',
  'problem.project.deleteHasTechnicalReports':
    'This project has technical reports and cannot be deleted. Archive the project instead.',
  'problem.billing.ownerRequired':
    'An owner must perform this billing action. Contact an owner to review the record.',
  'problem.billing.sessionExpired':
    'Your session expired before this billing change could be saved. Sign in again, then review the record before retrying.',
  'problem.billing.planningInvoiceLocked':
    'This invoice was issued while you were editing. Issued invoices cannot have their planning dates changed. Review the current invoice.',
  'problem.billing.planningAttemptNotSaved':
    'The dates you attempted to save remain visible below, but were not saved.',
  'problem.billing.semiMonthlyRuleInvalid':
    'Semi-monthly billing currently covers days 1–15 and 16–month end. Choose the supported full-month split.',
  'problem.billing.savedSemiMonthlyRuleNotApplied':
    'This stream’s saved split is not applied. Semi-monthly billing currently covers both halves of each month. Review the stream and invoice period before creating a draft.',
  'problem.billing.savedSemiMonthlyRuleContactFinance':
    'This stream’s saved split is not applied. Semi-monthly billing currently covers both halves of each month. Ask Finance to review the stream and invoice period before a draft is created.',
  'problem.billing.taxProfileUnavailable':
    'This tax profile is no longer active. Review the current billing setup before trying again.',
  'problem.billing.taxProfileApprovedInvoiceBlocksArchive':
    'This tax profile is used by an approved invoice. Issue or recalculate the affected invoice before archiving the profile.',
  'problem.billing.selectedIssuerUnavailable':
    'The selected invoice issuer is archived or no longer available. Review the current issuers and choose an active issuer.',
  'problem.billing.streamTaxProfileUnavailable':
    'The selected tax profile is archived or no longer available. Review the billing setup and choose an active tax profile.',
  'problem.billing.streamTaxProfileIssuerMismatch':
    'The selected tax profile belongs to a different invoice issuer. Choose a tax profile for the selected issuer.',
  'problem.billing.streamTaxProfileCurrencyMismatch':
    'The selected tax profile uses a different currency from this billing stream. Choose a tax profile with the stream currency.',
  'problem.billing.streamTaxProfileChanged':
    'The selected tax profile changed while you were editing and no longer matches the stream’s issuer, currency, or active status. Review the billing setup before trying again.',
  'problem.billing.adjustmentOriginalUnavailable':
    'The original invoice is no longer issued or available for this adjustment. Review its current state before creating another adjustment.',
  'problem.billing.creditRestoreStateBlocked':
    'This credit note can no longer be restored because it is not an issued, unpaid credit note without payment or reversal history. Review its current state.',
  'problem.billing.creditRestoreChanged':
    'This credit note changed while the repair was being applied. Review its current state before retrying.',
  'problem.billing.financeRequired':
    'Finance access is required for this billing action. Contact a finance administrator.',
  'problem.billing.idempotencyReused':
    'This request key was already used for different details. Review the existing record before submitting a new request.',
  'problem.billing.recordChanged':
    'This billing record or its sources changed while you were reviewing it. Review the current record before deciding what to do.',
  'problem.billing.approvedInvoiceRequired':
    'This invoice is no longer an unissued approved draft. Review its current state before recalculating or issuing.',
  'problem.billing.draftStateRequired':
    'The invoice has moved beyond the editable draft state. Review it before making another change.',
  'problem.billing.pdfNotReady':
    'The invoice PDF is still pending or failed. Check its artifact status before sending or downloading it.',
  'problem.billing.exportFailed':
    'This export failed. Review the pack status and request an authorized retry for this artifact.',
  'problem.billing.exportPending':
    'This export is still queued or running. Check the pack status before downloading.',
  'problem.billing.packFinal':
    'This accounting pack is final and cannot be changed. Review its existing artifacts or create a new revision.',
  'problem.billing.voidCollectionsPresent':
    'This invoice has collections. Review and reverse the applicable payments before an owner can void it.',
  'problem.billing.paymentBlocked':
    'The payment cannot be recorded against the invoice in its current state or for this amount or date. Review the invoice ledger and payment details.',
  'problem.billing.invoiceStateBlocked':
    'The invoice is not in a state that permits this action. Review its current state and history.',
  'problem.billing.issueConfigurationBlocked':
    'The invoice issuer, tax profile, or currency configuration is no longer ready for issuance. Ask Finance to review the setup.',
  'problem.billing.recalculationDetailsRequired':
    'Enter a reason and use the current invoice version before recalculating.',
  'problem.billing.adjustmentAmountBlocked':
    'The adjustment amount is invalid or exceeds the remaining amount on the original invoice. Review its credits and amount.',
  'problem.document.notFound':
    'This document is no longer available. Refresh the document list before continuing.',
  'problem.expenseReceipt.downloadSignInRequired':
    'Your session ended. Sign in again, then return to this expense to open its receipt.',
  'problem.expenseReceipt.downloadUnavailable':
    'This receipt is unavailable for this expense or your current access. Review the expense and ask an owner if you still need it.',
  'problem.expenseReceipt.downloadFileMissing':
    'The receipt file is missing. Ask an owner to review the expense record before trying again.',
  'problem.expenseReceipt.downloadIntegrityBlocked':
    'This receipt could not be verified, so its preview was blocked. Ask an owner to review the file.',
  'problem.expenseReceipt.downloadServiceUnavailable':
    'We could not prepare the receipt preview. The expense was not changed; try again later. Reference: {correlationId}.',
  'problem.expenseReceipt.downloadNetworkUnavailable':
    'The receipt could not be reached. The expense was not changed. Check your connection and try View again.',
  'problem.expenseReceipt.downloadInvalidResponse':
    'The receipt response could not be verified. The expense was not changed. Review this expense and try again.',
  'problem.expenseReceipt.previewBlocked':
    'Your browser blocked the receipt preview. Allow pop-ups for this site and choose View again.',
  'problem.expenseReceipt.tryViewAgain': 'Try View again',
  'problem.document.downloadSignInRequired':
    'Your session ended. Sign in again, then return to Documents to download the file.',
  'problem.document.downloadUnavailable':
    'This document is unavailable. Refresh Documents and choose a file you can access.',
  'problem.document.downloadFileMissing':
    'The file for this document is missing. Ask the owner to review the document record before trying again.',
  'problem.document.downloadIntegrityBlocked':
    'This document could not be verified, so its download was blocked. Ask the owner to review the document before trying again.',
  'problem.document.downloadServiceUnavailable':
    'We could not prepare this download. The document was not changed; try again later. Reference: {correlationId}.',
  'problem.document.downloadNetworkUnavailable':
    'The file could not be reached. Your document was not changed. Check your connection and try View or Download again.',
  'problem.document.downloadInvalidResponse':
    'The download response could not be verified. Your document was not changed. Return to Documents and try again.',
  'problem.document.previewBlocked':
    'Your browser blocked the document preview. Allow pop-ups for this site or use Download.',
  'problem.document.accessRequired':
    'You do not have permission to change this document. Contact its owner or an authorized administrator.',
  'problem.document.traceableImmutable':
    'This document is part of traceable history. Archive or supersede it through the permitted workflow.',
  'problem.document.changed':
    'The document changed while this form was open. Review its current state before trying another action.',
  'problem.document.archiveReasonRequired': 'The reason is optional. Use up to 500 characters.',
  'problem.document.archiveRequiresCurrentCommitted':
    'This document is no longer a current committed document. Review its current state before archiving.',
  'problem.document.sessionExpired':
    'Your session ended. Sign in again, check the documents list, and reattach any file before retrying.',
  'problem.document.classificationInvalid': 'Choose a valid document access classification.',
  'problem.document.fileRequired': 'Choose a private document to upload.',
  'problem.document.metadataRequired':
    'Choose a project, artifact type, and description before uploading.',
  'problem.document.sensitivityInvalid': 'Choose a valid sensitivity level for this document.',
  'problem.document.fileTypeOrSizeInvalid':
    'Choose a supported PDF, ZIP, image, or text file no larger than 50 MB.',
  'problem.document.fileContentInvalid':
    'The document filename or content does not match its file type. Choose a valid file and attach it again.',
  'problem.document.financeRoleRequired':
    'Only an owner or finance administrator may register a finance document. Contact an authorized administrator.',
  'problem.document.storageUnavailable':
    'The document could not be stored safely. Check the document list before trying again.',
  'problem.document.idRequired': 'Select a document before continuing.',
  'problem.document.typeInvalid': 'Choose what this document is, for example Service report.',
  'problem.document.workDateInvalid':
    'Enter the work day, or a From and To date with To on or after From (92 days at most).',
  'problem.document.reclassifyConfirmExpense':
    'This file is the receipt of an expense. Tick the confirmation to change its type; the expense keeps the file.',
  'problem.time.weekChanged':
    'The week changed after you opened it. Review its current drafts before submitting.',
  'problem.time.linkedMealChanged':
    'A linked meal no longer matches its time entry. Review both drafts before submitting the week.',
  'problem.time.submissionChanged':
    'This draft changed since you opened it. Review the updated time entry before submitting.',
  'problem.time.submissionNotDraft':
    'This time entry is now {status}; only drafts can be submitted. Review the updated record.',
  'problem.time.submissionLocked':
    'This time entry is locked. Contact the project owner or designated administrator before changing or submitting it.',
  'problem.time.draftChanged':
    'This time entry changed while you were editing. Review the current draft before saving.',
  'problem.time.notEditableDraft':
    'Only an unlocked time draft that has never been submitted can be edited. Review the record or request a correction.',
  'problem.time.assignmentRequired':
    'Your current project access and assignment for this work date must both allow this entry. Contact the project owner to review access.',
  'problem.time.otherWorkerOwnerRequired':
    'Only an owner can record time for another worker here. Contact the project owner to review access.',
  'problem.time.projectNotOperational':
    'This project is no longer available for new time entries. Contact the project owner to review its status.',
  'problem.time.otherWorkerWeekOwnerRequired':
    'Only an owner can submit another worker’s week. Contact the project owner to review access.',
  'problem.time.supplierGrantExpired':
    'Your supplier project access changed while this form was open. Contact an owner to renew access before saving time.',
  'problem.time.workerAssignmentRequired':
    'The selected worker has no active assignment covering this work date. Review the worker and date.',
  'problem.time.intervalOverlap':
    'This worker already has time recorded in the selected interval. Adjust the start or end time.',
  'problem.time.duplicateEntry':
    'An identical time entry already exists for this worker and date. Review the saved time. If this is separate work, confirm below and save again.',
  'problem.crew.duplicateTime':
    'A selected worker already has identical time for this date. Review the saved row. If this is separate work, confirm below and save again.',
  'problem.time.expenseRetryChanged':
    'This time and meal request was already used with different details. Review the saved drafts before trying again.',
  'problem.time.expenseRetryWithdrawn':
    'This time and meal pair was withdrawn. Start a new entry if you need to record the work again.',
  'problem.linkedDraft.deleteTogether':
    'This meal belongs to a linked time and meal draft pair. Withdraw both drafts together.',
  'problem.linkedDraft.withdrawInvalid':
    'Review the current draft version. The reason is optional. Use up to 2,000 characters.',
  'problem.linkedDraft.withdrawAccessRequired':
    'You cannot withdraw this linked pair under your current access.',
  'problem.linkedDraft.pairUnavailable': 'This linked pair is unavailable. Review both records.',
  'problem.linkedDraft.withdrawChanged':
    'This linked pair changed or can no longer be withdrawn. Review both records.',
  'problem.linkedDraft.editTogether':
    'Withdraw both linked drafts, then create a new time and meal entry with the correct details.',
  'problem.linkedDraft.submitTogether':
    'Submit the linked time and meal drafts together from the weekly time review.',
  'problem.linkedDraft.submitTimeFirst':
    'Submit the linked time week before submitting this meal expense.',
  'problem.linkedDraft.timeUnavailable':
    'The linked time cannot support this meal submission. Review both records.',
  'problem.expenseWeek.linkedTimeDraft':
    'A meal expense is linked to time that is still a draft. Submit the time week first, then submit this expense week. No expenses were submitted.',
  'problem.expenseWeek.dateOutsideAssignment':
    '{spentOn} is outside this worker’s active assignment to the project. Correct the date or ask the owner to extend the assignment. No drafts were saved.',
  'problem.expenseWeek.linkedTimeUnavailable':
    'A meal expense is linked to time that cannot be submitted. Review the linked time and meal before retrying. No expenses were submitted.',
  'problem.time.correctionAlreadyExists':
    'An active correction draft now exists for this time record. Review the updated record and open the existing correction if you have access.',
  'problem.time.correctionRetryChanged':
    'This correction request ID was already used with different details. Review the saved correction before trying again.',
  'problem.time.correctionValuesRetained': 'Details you entered before the record changed',
  'problem.time.correctionStateBlocked':
    'Only approved or reviewer-returned time can be corrected. Review the time entry’s current status.',
  'problem.time.correctionFinanciallyFinalized':
    'This time entry is locked by billing or another final financial state. Contact Finance for an audited adjustment.',
  'problem.time.correctionSettledCompensation':
    'This time has settled or paid worker compensation. Contact Finance for an explicit adjustment before any new correction.',
  'problem.time.correctionReturnedChanged':
    'The returned correction changed before the new draft was created. Review the current correction before trying again.',
  'problem.time.correctionAccessRequired':
    'You can no longer create a correction for this time entry under your current access. Contact the project owner to review access.',
  'problem.time.correctionReasonInvalid': 'The reason is optional. Use up to 2,000 characters.',
  'problem.access.invitationNotOpen':
    'This invitation was already used or revoked. The list has been refreshed.',
  'problem.time.correctionNoChanges':
    'Nothing changed — edit a field (date, hours, category…) before saving.',
  'problem.time.correctionRecordUnavailable':
    'This time entry is no longer available. Review the current time register before creating a correction.',
  'problem.time.correctionDateAssignmentRequired':
    'The worker’s active assignment does not cover the corrected work date. Review the date and ask the project owner to review the assignment before trying again.',
  'problem.time.correctionAssignmentAccessChanged':
    'Your access to the original time entry’s project or work date changed. Ask the project owner to review your assignment before creating a correction.',
  'problem.time.correctionCorrectedDateAccessRequired':
    'Your project assignment does not cover the corrected work date. Check the date or ask the project owner to review your assignment.',
  'problem.time.correctionDraftLocked':
    'This linked correction draft cannot be edited here. Review its correction record.',
  'problem.time.correctionWithdrawLinkedExpense':
    'This correction draft is linked to a saved expense, so it cannot be withdrawn. Review that expense and request an audited correction if the records need to change.',
  'problem.time.correctionWithdrawLinkedReport':
    'This correction draft is linked to a saved report, so it cannot be withdrawn. Review that report and request an audited correction if the records need to change.',
  'problem.time.correctionWithdrawHasDependencies':
    'This correction draft is linked to another saved record, so it cannot be withdrawn. Ask an authorized reviewer to inspect the link and coordinate an audited correction.',
  'problem.time.correctionWithdrawChanged':
    'This correction draft changed or was already withdrawn. Review the current record before trying again.',
  'problem.time.correctionWithdrawReviewed':
    'This correction can no longer be withdrawn here. Review its current state and contact the designated administrator.',
  'problem.time.correctionWithdrawAccessRequired':
    'You can no longer withdraw this correction draft under your current access. Contact the project owner to review access.',
  'problem.time.correctionWithdrawCrewAccessRequired':
    'Your crew delegation no longer permits withdrawing this correction draft. Contact the project owner to review access.',
  'problem.time.correctionWithdrawReasonInvalid':
    'Explain why you are withdrawing this draft in at least three characters.',
  'problem.time.correctionWithdrawRequestInvalid':
    'This withdrawal form is missing a valid correction or version. Review the current draft before trying again.',
  'problem.time.correctionWithdrawSessionExpired':
    'Your owner session ended. Sign in again, then review the correction draft before withdrawing.',
  'problem.time.correctionWithdrawReasonTooLong':
    'Explain the withdrawal in no more than 2,000 characters.',
  'problem.time.correctionRequired':
    'Reviewed time cannot be deleted. Open the record and request an audited correction.',
  'problem.time.lockedOrInvoiced':
    'This time entry cannot be withdrawn here. Contact the project owner or designated administrator.',
  'problem.time.allocatedReceipt':
    'This crew time is linked to an allocated receipt. Review the allocation and request a documented correction.',
  'problem.time.allocatedReceiptDateLocked':
    'The work date cannot change while this crew time is linked to an allocated receipt. Review the allocation and request a documented correction.',
  'problem.time.deleteChanged':
    'This time entry changed before deletion. Review its current state.',
  'problem.time.batchDuplicateDay':
    'The batch contains more than one entry for a day. Keep one entry per day and save again.',
  'problem.time.weekStartInvalid':
    'Select a week that starts on Monday, then review its drafts before submitting.',
  'problem.time.minutesInvalid': 'Enter actual hours between 0 and 24.',
  'problem.time.dailyLimit':
    'This worker already has time on the selected day. Total time cannot exceed 24 hours.',
  'problem.time.intervalIncomplete': 'Enter both start and end time, or leave both empty.',
  'problem.time.intervalOrderInvalid': 'End time must be later than start time on the same day.',
  'problem.time.breakInvalid': 'Enter a valid break within the shift.',
  'problem.time.durationMismatch':
    'Recorded hours must equal the time between start and end, less the break.',
  'problem.time.correctionDurationInvalid':
    'Enter hours between 0 and 24 and, with start and end times, a break shorter than the shift.',
  'problem.time.correctionNoChange':
    'Change the hours, times or note before sending the correction.',
  'problem.time.correctionExists':
    'A correction for this entry already exists. Open it from the day to continue.',
  'problem.time.correctionFieldInvalid':
    'This change cannot be made on a sent-back entry. Change only the hours, times or note.',
  'problem.expense.submissionChanged':
    'This draft changed since you opened it. Review the updated expense before submitting.',
  'problem.expense.submissionNotDraft':
    'This expense is now {status}; only drafts can be submitted. Review the updated record.',
  'problem.expense.submissionReceiptRequired':
    'This draft requires a receipt, but none is attached. In Expenses, replace this incomplete draft with one that includes the receipt, or contact the project owner for help.',
  'problem.expense.submissionLocked':
    'This expense is locked. Contact the project owner or designated administrator before changing or submitting it.',
  'problem.expenseDetail.correctionFieldsInvalid':
    'Review the correction fields and reason before creating a draft.',
  'problem.expenseDetail.correctionBlocked':
    'This expense changed or is no longer eligible for a corrected draft. Review its current state before trying again.',
  'problem.expenseDetail.correctionAccessRequired':
    'You cannot create this correction draft. Contact the project owner to review access.',
  'problem.expenseDetail.withdrawReasonInvalid':
    'Enter at least three characters explaining why you are withdrawing this draft.',
  'problem.expenseDetail.withdrawFieldsInvalid':
    'Review the correction draft details before withdrawing it.',
  'problem.expenseDetail.withdrawBlocked':
    'This correction draft changed or can no longer be withdrawn. Review its current state.',
  'problem.expenseDetail.withdrawAccessRequired':
    'You cannot withdraw this correction draft. Contact the project owner to review access.',
  'problem.expenseDetail.submitFieldsInvalid': 'Review this expense before submitting it.',
  'problem.expenseDetail.retainedReason': 'Reason entered',
  'problem.expenseDetail.correctionReasonInvalid':
    'The reason is optional. Use up to 2,000 characters.',
  'problem.expenseDetail.correctionAlreadyExists':
    'A corrected draft already exists for this expense. Review the existing correction.',
  'problem.expenseDetail.correctionStateBlocked':
    'Only an approved or reviewer-returned expense can create a corrected draft. Review its current state.',
  'problem.expenseDetail.correctionFinanciallyFinalized':
    'This expense has finalized billing or another financial lock. Contact Finance for an audited adjustment.',
  'problem.expenseDetail.correctionReimbursed':
    'This expense has already been reimbursed. Contact Finance for an audited adjustment.',
  'problem.expenseDetail.correctionRetryChanged':
    'This correction request ID was already used with different details. Review the saved correction before retrying.',
  'problem.expenseDetail.correctionNoChanges':
    'Change at least one operational expense field before creating a corrected draft.',
  'problem.expenseDetail.withdrawReviewed':
    'This correction can no longer be withdrawn here. Review its current state and contact the designated administrator.',
  'problem.expenseDetail.correctionRecordUnavailable':
    'The expense is no longer available. Review the expenses list.',
  'problem.expenseDetail.correctionExpenseCategoryInvalid': 'Choose a valid expense category.',
  'problem.expenseDetail.correctionExpenseDescriptionInvalid':
    'Enter an expense description of at least three characters.',
  'problem.expenseDetail.correctionOccurrenceTimeInvalid':
    'Enter a valid time when the expense occurred.',
  'problem.remedy.reviewExpense': 'Review current expense',
  'problem.remedy.reviewExpenseFields': 'Review correction fields',
  'problem.remedy.reviewExpenses': 'Review expenses list',
  'problem.remedy.reviewAvailability': 'Review updated availability',
  'problem.remedy.reviewAvailabilityDates': 'Review availability dates',
  'problem.remedy.reattachSignedPdf': 'Select the signed PDF again before submitting.',
  'problem.remedy.waitForScan': 'Check the sign-off after the security scan completes.',
  'problem.period.permissionRequired':
    'Your role or project access does not permit this report action. Ask the project owner to review access.',
  'problem.period.signInRequired':
    'Your session ended. Sign in again, then review the report before submitting another action.',
  'problem.period.notFound': 'This period report is no longer available. Review the report list.',
  'problem.period.responsibleUnavailable':
    'The responsible staff member is no longer active or assigned to this project. Review the current report before recording follow-up.',
  'problem.period.followupFieldsInvalid':
    'Review the follow-up date and required details before saving.',
  'problem.period.followupConformityActive':
    'A verified customer sign-off is active. An authorized finance user must review and explicitly invalidate it before a return or dispute can be recorded.',
  'problem.period.followupRetryKeyUsed':
    'A different follow-up already used this request key. Review the latest history before submitting a new event.',
  'problem.period.followupHistoryChanged':
    'The follow-up history changed while this form was open. Review the latest event before recording another.',
  'problem.period.followupPdfNotReady':
    'A ready customer PDF is required before dispatch or signatory follow-up can be recorded.',
  'problem.period.followupSnapshotChanged':
    'The customer report version changed while this form was open. Review the updated report before recording follow-up.',
  'problem.period.approvalChanged':
    'The report version or approval state changed. Review the current report before approving it.',
  'problem.period.signoffAlreadyInvalidated':
    'This customer sign-off has already been invalidated. Review its current status.',
  'problem.period.signoffAlreadyExists':
    'A customer sign-off or evidence attachment already exists for this report version. Review its current status.',
  'problem.period.signoffReportNotReady':
    'The current customer report or its PDF is not ready for sign-off. Review the report before uploading again.',
  'problem.period.signoffEvidenceUnavailable':
    'The signed PDF could not be verified for this report version. Review the report and attach a complete signed copy.',
  'problem.period.signoffReportChanged':
    'The report or customer sign-off changed while this form was open. Review its current status before trying again.',
  'problem.period.refreshNotReady':
    'This period has no report ready to recalculate, or the selected dates are invalid. Review the current period and approved source records.',
  'problem.period.refreshNoReports':
    'No period report is available for these dates. Review approved source records and the period report list before recalculating.',
  'problem.period.refreshProjectMissing':
    'The project for this period report is no longer available. Review the current report list.',
  'problem.period.refreshTechnicalModeChanged':
    'This report’s technical selections require Selected technical reports mode. Review the updated report configuration before recalculating.',
  'problem.period.refreshTechnicalOutsidePeriod':
    'A selected technical report no longer belongs to this project or reporting period. Review the current report and selections before recalculating.',
  'problem.period.refreshTechnicalNotApproved':
    'A selected technical report is no longer approved or locked. Review its current status before recalculating.',
  'problem.period.fieldsInvalid': 'Review the report details before continuing.',
  'problem.period.approvalBindingInvalid':
    'The report version in this form is invalid. Review the current report before approving it.',
  'problem.period.signoffFieldsInvalid':
    'Review the signer details, signature date, and attachment reason. Reattach the signed PDF if it was selected.',
  'problem.period.signoffPdfRequired': 'Select a signed PDF copy up to 20 MB, then submit again.',
  'problem.period.signoffPdfIncomplete':
    'The selected file is not a complete PDF. Select a complete signed copy and submit again.',
  'problem.period.signoffScanPending':
    'The signed PDF is awaiting its security scan. Check the sign-off status and retry after the scan completes; do not upload the file again.',
  'problem.period.signoffDuplicateContent':
    'This signed PDF was already uploaded, so this upload was not accepted. Review the current sign-off, then choose a different signed copy if evidence is still needed.',
  'problem.period.signoffRetryUnavailable':
    'The saved signed PDF cannot be used for this report version. Review the current report and select a signed copy if sign-off is still needed.',
  'problem.period.invalidationReasonRequired':
    'Review the selected sign-off. The reason is optional. Use up to 2,000 characters.',
  'problem.period.refreshFieldsInvalid':
    'Review the project, reporting dates, and language before recalculating.',
  'problem.period.refreshChanged':
    'The report or its source records changed during recalculation. Review the current period before trying again.',
  'problem.period.changed':
    'This report changed while the form was open. Review its current status before continuing.',
  'problem.planning.accessRequired':
    'Your role or project access does not permit this planning change. Contact the project owner.',
  'problem.planning.managerAssignmentExpired':
    'Your project assignment is no longer effective. Ask the project owner to review it before changing planning.',
  'problem.planning.projectNotFound':
    'This project is no longer available. Review the project list before planning.',
  'problem.workforce.sessionEnded': 'Your session ended. Sign in again before saving.',
  'problem.workforce.accountInactive':
    'Your account is no longer active. Contact an owner to review access.',
  'problem.workforce.readOnly':
    'Your read-only role cannot save workforce changes. Contact an owner if access needs review.',
  'problem.workforce.skillNameRequired': 'Enter a name for this skill before saving.',
  'problem.workforce.skillCodeExists':
    'This skill code is already in use. Review the skill list or enter a different code.',
  'problem.workforce.skillNotFound':
    'This skill is no longer available. Review the current skill list.',
  'problem.workforce.workerUnavailable':
    'The selected worker is no longer active. Review the worker before saving.',
  'problem.workforce.skillAdminRequired':
    'Your role cannot manage the skill catalog. Contact an owner to review access.',
  'problem.workforce.skillOwnershipRequired':
    'You can change only your own skills. Review your profile or ask the project owner.',
  'problem.workforce.skillScopeChanged':
    'This worker is no longer in a project you can manage. Ask the project owner to review assignments.',
  'problem.workforce.availabilityOwnershipRequired':
    'This availability window does not belong to the selected worker, or you cannot edit it. Review the current window.',
  'problem.workforce.availabilityScopeChanged':
    'This worker is no longer in a project you can manage. Ask the project owner to review assignments.',
  'problem.workforce.availabilityChanged':
    'This availability window changed while the form was open. Review the updated window before saving.',
  'problem.workforce.availabilityBindingInvalid':
    'The availability record version is incomplete. Review the current window before saving.',
  'problem.workforce.availabilityDatesInvalid':
    'Enter valid start and end dates for this availability window.',
  'problem.workforce.availabilityWindowInvalid':
    'The availability end must be after its start. Review both dates.',
  'problem.expenseDetail.retainedValuesTitle': 'Values you entered',
  'problem.expenseDetail.retainedValuesHelp':
    'The expense changed while you were working. Copy these values before reviewing the current record.',
  'problem.expense.notEditableDraft':
    'Only an unlocked expense draft can be edited. Review the record or request a correction.',
  'problem.expense.draftChanged':
    'This expense changed while you were editing. Review the current record before saving.',
  'problem.expense.receiptRequired': 'Attach a committed receipt before saving this expense.',
  'problem.expense.receiptProjectAccessRevoked':
    'Project access changed while the receipt was uploading. No expense was saved. Contact the project owner to review access, then reattach the receipt.',
  'problem.expense.accountInactive':
    'Your account is no longer active. Contact an owner to review access before saving an expense. Reattach any receipt after access is restored.',
  'problem.expense.sessionEnded':
    'Your session ended. Sign in again, review whether the expense was saved, and reattach any receipt before trying again.',
  'problem.expense.readOnlyRole':
    'Your read-only role cannot change expenses. Contact an owner to review access.',
  'problem.expense.receiptAlreadyClaimed':
    'This receipt is already used by a project expense. Review the existing claim before submitting another.',
  'problem.expense.retryChanged':
    'This request ID was already used with different expense details. Review the saved expense before trying again.',
  'problem.expense.assignmentRequired':
    'An active project assignment must cover the expense date. Contact the project owner to review access.',
  'problem.expense.timeLinkInvalid':
    'The linked time entry must be active and match this worker, project, and date. Review the time entry.',
  'problem.expense.amountInvalid': 'Enter an expense amount greater than zero.',
  'problem.expense.receiptProjectMismatch':
    'This receipt does not belong to the selected project. Choose a receipt for this project.',
  'problem.expense.correctionDraftLocked':
    'This linked correction draft cannot be edited here. Review its correction record.',
  'problem.expense.allocatedReceiptLocked':
    'This receipt is allocated across crew shifts. Review the allocation and create a documented correction.',
  'problem.expense.receiptNotAvailable':
    'The selected receipt is unavailable or was not committed for your account. Attach a valid receipt.',
  'problem.expense.receiptAlreadyRegistered':
    'This receipt is already attached to another record. Review the existing claim before submitting another.',
  'problem.expense.deleteDraftOnly':
    'Only an expense draft that has never been submitted can be deleted. Review the record or request a correction.',
  'problem.expense.crewWithdrawalInvalid':
    'Review the current draft version. The reason is optional. Use up to 2,000 characters.',
  'problem.expense.crewWithdrawalAccess':
    'You cannot withdraw this crew expense under your current access. Contact the project owner.',
  'problem.expense.crewWithdrawalChanged':
    'This crew expense changed or has review, allocation, or financial history. Review the current record before withdrawing.',
  'problem.expense.crewRequestWithdrawn':
    'This crew expense request was withdrawn. Start a new expense instead of retrying it.',
  'problem.expense.crewDeleteRequiresWithdrawal':
    'This crew expense has an audit trail. Enter a reason and withdraw the draft instead of deleting it.',
  'problem.expense.possibleCrewDuplicate':
    'A possible duplicate expense is already saved for this worker, project, and date. Review it before saving another.',
  'problem.expense.billedOrLocked':
    'Billed or locked expenses cannot be deleted. Contact Finance for an audited adjustment.',
  'problem.expense.deleteChanged':
    'This expense changed before deletion. Review its current state.',
  'problem.milestone.changed':
    'This milestone changed or was removed. Review the current milestone before submitting it.',
  'problem.milestone.notSubmittable':
    'Only a draft or rejected milestone can be submitted. Review its current state.',
  'problem.milestone.invalid': 'This milestone reference is invalid. Review the current milestone.',
  'problem.milestone.notFound':
    'This milestone is no longer available on this project. Review the milestone list.',
  'problem.milestone.roleRequired':
    'You cannot submit this milestone. Contact the project owner or an authorized manager.',
  'problem.projectDetail.personTermsChanged':
    'This person’s commercial terms changed while you were editing. Review the current terms before saving.',
  'problem.projectDetail.personTermsOutsideAssignment':
    'The effective date must be within an active project assignment. Review the assignment dates.',
  'problem.projectDetail.personTermsHistoryLocked':
    'An invoice or finalized worker settlement overlaps these terms. Choose a later effective date; existing pay and customer billing remain separate.',
  'problem.projectDetail.personTermsAssignmentReview':
    'This assignment needs review before its commercial terms can change.',
  'problem.projectDetail.personTermsRateDateUsed':
    'An assignment rate already starts on this date. Choose a later effective date.',
  'problem.projectDetail.personTermsOverrideControls':
    'A more specific assignment override controls this person. Review those terms before changing this form.',
  'problem.projectDetail.personTermsPolicyDateUsed':
    'An expense policy already starts on this date. Choose a later effective date.',
  'problem.projectDetail.peopleTermsCountInvalid':
    'Select between one and fifty people before saving their terms.',
  'problem.projectDetail.peopleTermsDuplicatePerson':
    'A person appears more than once. Keep one entry for each person.',
  'problem.projectDetail.peopleTermsProjectMismatch':
    'Every selected person must belong to this project. Review the selection.',
  'problem.projectDetail.personPayPercentInvalid':
    'Worker compensation cannot exceed 100%. Correct the worker pay percentage.',
  'problem.projectDetail.personMarkupInvalid':
    'Expense markup cannot exceed 100%. Correct the customer recovery markup.',
  'problem.projectDetail.personWorkerReimbursementMismatch':
    'Only worker-paid expenses can reimburse a worker. Change the payer or reimbursement.',
  'problem.projectDetail.personClientRecoveryMismatch':
    'Client-paid expenses require client-direct recovery. Change the payer or recovery.',
  'problem.projectDetail.personMarkupRequired':
    'Enter a positive customer recovery markup percentage.',
  'problem.projectDetail.personMarkupNotApplicable':
    'Markup applies only when customer recovery uses markup.',
  'problem.projectDetail.personProjectMismatch':
    'The selected person belongs to another project. Review the assignment.',
  'problem.projectDetail.personTermsInvalid':
    'The person’s commercial terms contain invalid fields. Correct the highlighted fields.',
  'problem.projectDetail.peopleTermsInvalid':
    'The selected people terms are invalid. Review the highlighted fields.',
  'problem.projectDetail.personTermsReferenceInvalid':
    'This person’s commercial terms reference is invalid. Review the person and assignment before saving.',
  'problem.projectDetail.personTermsDateInvalid':
    'Enter a valid effective date for this person’s terms.',
  'problem.projectDetail.personTermsRateInvalid':
    'Enter a non-negative amount with at most two decimals for the highlighted commercial term.',
  'problem.remedy.reviewPersonTerms': 'Review person terms',
  'problem.projectDetail.billingReferenceInvalid':
    'The billing setup reference is invalid. Review the current setup before saving.',
  'problem.projectDetail.billingVersionInvalid':
    'The billing setup version is invalid. Review the current setup before saving.',
  'problem.projectDetail.billingRulesRevisionInvalid':
    'The billing rules revision is invalid. Review the current setup before saving.',
  'problem.projectDetail.billingModeInvalid':
    'Choose one combined invoice or separate labor and expense invoices.',
  'problem.projectDetail.billingEffectiveDateInvalid':
    'Enter a valid billing setup effective date.',
  'problem.projectDetail.billingIssuerRequired':
    'Select an active invoice issuer before saving billing setup.',
  'problem.projectDetail.billingTaxSelectionInvalid':
    'Choose a valid tax profile for the selected invoice issuer.',
  'problem.projectDetail.billingCadenceInvalid': 'Choose a supported billing cadence.',
  'problem.projectDetail.billingLaborAnchorRequired':
    'Choose an anchor date for the labor billing cadence.',
  'problem.projectDetail.billingExpenseAnchorRequired':
    'Choose an anchor date for the expense billing cadence.',
  'problem.projectDetail.billingLayoutInvalid': 'Choose a supported invoice layout.',
  'problem.projectDetail.billingGroupingInvalid': 'Choose a supported invoice grouping.',
  'problem.projectDetail.billingContactInvalid': 'Choose a valid billing contact for this client.',
  'problem.projectDetail.billingRecipientInvalid': 'Enter a valid invoice recipient email address.',
  'problem.projectDetail.billingPaymentTermsInvalid':
    'Payment terms must be between 0 and 365 days.',
  'problem.projectDetail.billingTemplateNameInvalid':
    'Use 2 to 100 characters for the billing template name.',
  'problem.projectDetail.billingSetupRequestReused':
    'This billing setup request was already used for different settings. Review the saved setup before submitting again.',
  'problem.projectDetail.billingSetupChanged':
    'Billing setup changed while you were editing. Review the current settings before saving.',
  'problem.projectDetail.billingRulesChanged':
    'The project billing rules changed while this form was open. Review them before saving.',
  'problem.projectDetail.billingSetupBackdateBlocked':
    'Changes to an existing billing setup must start today or later. Choose a later effective date.',
  'problem.projectDetail.billingSetupHistoryOverlap':
    'An invoice or billing period overlaps this backdated setup. Choose a later effective date.',
  'problem.projectDetail.billingTemplateUnavailable':
    'The selected billing template is unavailable for this currency. Choose a current template.',
  'problem.projectDetail.billingContactMismatch':
    'The selected billing contact does not belong to this client. Choose one of the client’s contacts.',
  'problem.projectDetail.billingIssuerInvalid':
    'The client and invoice issuer must be active and use the project currency. Review the issuer before saving.',
  'problem.projectDetail.billingTaxInvalid':
    'Choose active tax profiles for the invoice issuer and project currency.',
  'problem.projectDetail.billingRulesOverlap':
    'Billing rules overlap. Finance must review them before this setup can be saved.',
  'problem.projectDetail.billingRuleHistoryLocked':
    'This billing rule has invoice or period history. Choose a later effective date.',
  'problem.projectDetail.expenseRuleHistoryLocked':
    'The expense rule already has billing history. Choose a later effective date.',
  'problem.projectDetail.billingEffectiveDateOverlap':
    'An existing invoice or billing period overlaps this effective date. Choose a later date.',
  'problem.projectDetail.billingSetupInvalid':
    'Billing setup has invalid fields. Correct the highlighted settings.',
  'problem.projectDetail.billingProjectMismatch':
    'This billing setup belongs to another project. Review the selected project.',
  'problem.projectDetail.invoicePeriodInvalid':
    'Choose a valid billing stream and period before creating a draft.',
  'problem.projectDetail.invoiceRuleUnavailable':
    'The selected billing stream is no longer available on this project. Review the current streams.',
  'problem.projectDetail.invoicePeriodReversed':
    'The billing period end must follow its start. Correct the period dates.',
  'problem.projectDetail.invoiceDraftChanged':
    'The invoice draft changed while it was being refreshed. Review the current draft before trying again.',
  'problem.projectDetail.ownerRequired':
    'Only an authorized project owner can change or delete this project.',
  'problem.projectDetail.readOnlyRole':
    'Your role is read-only. Contact an owner if this project needs to change.',
  'problem.projectDetail.roleChanged':
    'Your access changed while this form was open. Sign in again before continuing.',
  'problem.projectDetail.notFound': 'This project is no longer available. Review the project list.',
  'problem.projectDetail.statusProtected':
    'Project status changes require the lifecycle controls. Review the current status.',
  'problem.projectDetail.closeDateProtected':
    'The close date changes through the project lifecycle controls. Review the current status.',
  'problem.projectDetail.commercialModelInvalid':
    'Choose a valid commercial model for this project.',
  'problem.projectDetail.datesInvalid':
    'The planned end date must be after the start date. Correct the project dates.',
  'problem.projectDetail.clientUnavailable':
    'The project client is no longer available. Review the project before changing its settings.',
  'problem.projectDetail.costCenterInvalid':
    'The cost center code must end in digits to form a project number. Correct the code.',
  'problem.projectDetail.numberLocked':
    'An invoice already uses this project number. Keep the current cost center code or review billing history.',
  'problem.projectDetail.costCenterDuplicate':
    'Another project for this client uses that cost center code. Choose a different code.',
  'problem.projectDetail.managerHistoryInvalid':
    'Project manager assignment history needs review before replacing the manager.',
  'problem.projectDetail.managerChanged':
    'The project manager assignment changed. Review the updated project before replacing the manager.',
  'problem.projectDetail.moneyTooLarge':
    'An amount is too large to save. Enter a smaller exact amount.',
  'problem.projectDetail.fieldInvalid':
    'A project field is missing or invalid. Correct the highlighted field before saving.',
  'problem.projectDetail.versionInvalid':
    'The project version is missing or invalid. Review the current project before saving.',
  'problem.projectDetail.optionUnavailable': 'Previously selected option is unavailable',
  'problem.projectDetail.accountUnavailable':
    'Your account is no longer active. Contact an owner before changing this project.',
  'problem.projectDetail.sessionExpired': 'Your session expired. Sign in again before continuing.',
  'problem.report.retainedValuesTitle': 'Your entered report values',
  'problem.report.retainedValuesHelp':
    'The report changed while this form was open. Review the current record, then copy any needed text into an authorized correction.',
  'problem.report.checked': 'Checked',
  'problem.report.notChecked': 'Not checked',
  'problem.report.draftChanged':
    'This report changed while you were editing. Review the current version before saving.',
  'problem.report.routeMismatch':
    'This report link and form no longer match. Review the current report.',
  'problem.report.fieldsInvalid': 'Review the highlighted report fields before saving.',
  'problem.report.workerRequired': 'Select a worker assigned to this project on the report date.',
  'problem.report.notFound': 'This report is no longer available. Review the report list.',
  'problem.report.editAccessRequired':
    'You cannot edit this report. Ask the project owner to review your access.',
  'problem.report.signInRequired':
    'Your session ended. Sign in again before continuing with reports.',
  'problem.report.activeAccountRequired':
    'Your account is no longer active. Contact an owner to review access before working with reports.',
  'problem.report.dateProvenanceChanged':
    'This technical report date has a different source. Review the current report before saving.',
  'problem.report.downtimeInvalid':
    'Downtime must be between 0 and 24 hours. Review the entered hours.',
  'problem.report.submissionChanged':
    'This report changed since you opened it. Review the updated version before submitting.',
  'problem.report.submissionStateBlocked':
    'This report is now {status}. Only Draft or Needs changes reports can be submitted. Review its current status.',
  'problem.report.correctionRequired':
    'Submitted or approved reports require an audited correction draft before editing.',
  'problem.report.finalized':
    'This report is part of a finalized report. Review the current record and request a versioned correction.',
  'problem.report.correctionDraftLocked':
    'This linked correction draft cannot be edited here. Review its correction record.',
  'problem.report.deleteDraftOnly':
    'Only a report draft that has never been submitted can be deleted. Review the report or request a correction.',
  'problem.report.reviewHistoryLocked':
    'This report has review history and cannot be deleted. Request an audited correction.',
  'problem.report.linkedTechnicalChanges':
    'This report has linked technical changes. Review those changes before deleting the draft.',
  'problem.report.deleteChanged': 'This record changed before deletion. Review its current state.',
  'problem.report.reviewStateChanged':
    'This report is no longer submitted for review. Open the current version before deciding.',
  'problem.report.projectNotActive':
    'The project is no longer active for report submission. Contact the project owner to review its status.',
  'problem.report.assignmentRequired':
    'An effective project assignment must cover the report date. Contact the project owner to review access.',
  'problem.report.safetyDetailsRequired':
    'Safety-related changes require validation and rollback details before saving.',
  'problem.finance.roleRequired': 'Finance access is required for this action.',
  'problem.finance.cashFilterInvalid':
    'This cash view is not available. Choose a filter from the current list.',
  'problem.finance.cashCurrencyInvalid': 'Choose USD, EUR, or BRL for the cash currency filter.',
  'problem.finance.cashGroupInvalid': 'Choose weekly or monthly grouping for the cash calendar.',
  'problem.finance.cashDateInvalid': 'Enter real start and end dates for the cash calendar.',
  'problem.finance.cashDateOrderInvalid':
    'The end date is before the start date. Choose an end date on or after the start date.',
  'problem.finance.cashProjectUnavailable':
    'The selected project is no longer available in this cash view. Choose a project from the current list or All projects.',
  'problem.approval.ownerReviewRequired':
    'This supplier time requires Owner review. Contact an Owner to decide it.',
  'problem.approval.reviewPermissionRequired':
    'You no longer have review access to this project. Contact a project reviewer.',
  'problem.approval.recordNotSubmitted':
    'This record is no longer submitted. Review its current status before deciding.',
  'problem.approval.recordChanged':
    'This record changed while you were reviewing it. Review the updated record before deciding.',
  'problem.approval.financeReviewUnavailable':
    'Finance review is no longer available for this record. Review its current approval and billing status.',
  'problem.approval.reasonRequired': 'Enter a reason before returning or rejecting this record.',
  'problem.approval.recordUnavailable':
    'This record is no longer available in the review queue. Refresh the queue before deciding.',
  'problem.approval.accountInactive':
    'Your account is no longer active. Contact a project owner to review access.',
  'problem.approval.readOnlyRole':
    'Your role cannot record review decisions. Contact an authorized reviewer.',
  'problem.approval.decisionFieldsInvalid':
    'Review the decision fields before recording this decision.',
  'problem.approval.financeFieldsInvalid':
    'Choose a valid record and Finance treatment before recording the review.',
  'problem.approval.financeTreatmentRequired':
    'Choose billable or non-billable treatment for approved time before recording Finance review.',
  'problem.approval.reasonInvalid': 'The reason is optional. Use up to 2,000 characters.',
  'problem.approval.projectNotActive':
    'This project is no longer Active, so its review cannot be recorded. Contact the project owner to review its status.',
  'problem.approval.safetyEvidenceRequired':
    'This safety-impacting change needs validation and rollback information before approval. Return it for correction.',
  'problem.approval.milestoneDecisionInvalid':
    'Milestones can only be approved or rejected. Choose one of those decisions.',
  'problem.approval.reviewFieldsInvalid':
    'Review the record and decision fields before recording this review.',
  'problem.approval.reviewReasonInvalid': 'The reason is optional. Use up to 2,000 characters.',
  'problem.remedy.returnForCorrection': 'Return the change for correction',
  'problem.remedy.reviewApprovalQueue': 'Refresh approval queue',
  'problem.approval.expenseClassificationRequired':
    'Classify this expense in Finance before recording Finance review.',
  'problem.finance.reimbursementConflict':
    'The worker reimbursement policy changed. Review the current policy before saving again; customer billing is separate.',
  'problem.finance.projectIssuingAuthorityRequired':
    'Set a project issuing authority effective on this expense date before classifying it.',
  'problem.finance.issuingCurrencyMismatch':
    'The project currency and issuing legal entity currency differ. Review the issuing authority before classifying this expense.',
  'problem.finance.workerReimbursementRequired':
    'Classify the expense and set its worker reimbursement before recording payment. Customer recovery is a separate decision.',
  'problem.finance.returnedPaymentReference':
    'This transfer was returned. Use the reference of the new payment.',
  'problem.finance.reimbursementFinalized':
    'This worker reimbursement was already finalized with different details. Review the recorded payment before making a correction.',
  'problem.finance.reimbursementUnavailable':
    'Only an approved worker-paid expense can be reimbursed. Review the expense status and payer.',
  'problem.finance.expensePayerTreatmentMismatch':
    'The payer and treatment conflict. Worker reimbursement applies only when the worker paid; customer-paid expenses need client-direct recovery.',
  'problem.finance.policyConflict':
    'This effective period overlaps an existing policy or assignment. Review the current periods before saving.',
  'problem.finance.compensationNotFinalized':
    'Finalize the worker compensation settlement before recording its payment.',
  'problem.finance.paymentRetryConflict':
    'This payment request was already used with different details. Review recorded worker payments before trying again.',
  'problem.finance.paymentReversalRetryConflict':
    'This reversal request was already used for a different payment, date, or reason. Review worker payments before trying again.',
  'problem.finance.paymentAlreadyReversed':
    'This worker payment was already reversed. Review worker payments before taking another action.',
  'problem.finance.paymentReversalOriginalMissing':
    'The original worker payment is no longer available. Review the current worker payments.',
  'problem.finance.recordChanged':
    'This Finance record changed while the form was open. Review the updated record before saving again.',
  'problem.finance.expenseImmutable':
    'This expense has already entered billing or worker payment history. Review the record and use its correction path.',
  'problem.finance.expenseUnavailableForClassification':
    'This expense was withdrawn or rejected and cannot be classified. Review active expenses.',
  'problem.project.assignmentBlockedStatus':
    '{projectName} is {status}. New assignments are allowed only for Active, Planned, or Paused projects.',
  'problem.project.assignmentAllowedStatuses':
    'New assignments are allowed only for Active, Planned, or Paused projects.',
  'problem.project.unavailableOption': '{projectName} — {status} (unavailable for new assignments)',
  'problem.project.assignmentAdvanceWarning':
    'This project cannot receive new assignments while it is {status}. Review its status before continuing.',
  'problem.remedy.reviewProjectStatus': 'Review project status',
  'problem.remedy.contactOwner': 'Contact the project owner about its status.',
  'problem.remedy.reviewSupplierProject': 'Review project status',
  'problem.remedy.retrySupplierReportDownload': 'Try CSV download again',
  'problem.remedy.chooseSupplier': 'Choose another supplier',
  'problem.field.summary': 'Review the {count} highlighted fields.',
  'problem.error.unexpected':
    'We could not confirm whether the action completed. Check the record before trying again. Reference: {correlationId}.',
  'problem.error.reference': 'Reference: {correlationId}',
  'problem.notice.actionNeeded': 'Action needed',
  'problem.notice.beforeContinue': 'Before you continue',
  'problem.notice.serviceUnavailable': 'Service temporarily unavailable',
  'problem.notice.saved': 'Changes saved',
  'problem.notice.checkSaveBeforeRetry':
    'Check whether the record was saved before submitting again.',
};

export function englishCoverageKey(key: string): string {
  return key.startsWith('action.') ? englishActionMessage(key) : (problemEnglish[key] ?? key);
}

export function translateCoverageKey(locale: 'es' | 'pt', key: string): string {
  const direct = (exact[key] ?? extraExact[key])?.[locale === 'es' ? 0 : 1];
  if (direct) return direct;
  if (key.startsWith('action.')) return actionMessage(locale, key);
  if (isCoverageInvariantKey(key)) return key;
  const explicit = explicitCoverageLiterals[key]?.[locale === 'es' ? 0 : 1];
  if (explicit) return explicit;
  throw new Error(`Missing explicit ${locale} coverage translation: ${key}`);
}

/**
 * Coverage audit primitive. A key is explicit when it is a technical display
 * invariant, has a complete literal entry, or is rendered by the semantic
 * action message templates above. This deliberately does not inspect the
 * translated output, so a mechanical word fallback cannot pass the audit.
 */
export function isExplicitCoverageTranslation(_locale: 'es' | 'pt', key: string): boolean {
  return (
    isCoverageInvariantKey(key) ||
    key.startsWith('action.') ||
    Boolean(exact[key] ?? extraExact[key] ?? explicitCoverageLiterals[key])
  );
}

export function coverageInvariantKeys(): ReadonlySet<string> {
  return invariantKeys;
}
