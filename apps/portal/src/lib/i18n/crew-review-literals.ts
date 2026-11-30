/**
 * ES / PT-BR values for the crew group of the 2026-11-29 UX review (crew
 * hours, crew delegations, approval flags, project hours, supplier roster,
 * notifications). Kept apart from the large override table so each fix group
 * adds keys without touching shared lines. Portal ES uses "tú".
 */
export const crewReviewLiteralOverrides: Record<string, readonly [string, string]> = {
  // Crew hours page (#6, CC-3, #38, #51).
  'Chosen as chief': ['Elegido como jefe', 'Escolhido como chefe'],
  'Already chief of {name}': ['Ya es jefe de {name}', 'Já é chefe de {name}'],
  'Not saved for {name}. No delegation was saved; fix it and assign again.': [
    'No se guardó para {name}. No se guardó ninguna delegación; corrígelo y vuelve a asignar.',
    'Não foi salvo para {name}. Nenhuma delegação foi salva; corrija e atribua novamente.',
  ],
  'Logged by {name} (own hours)': [
    'Registradas por {name} (horas propias)',
    'Registradas por {name} (horas próprias)',
  ],
  'Hours in a blue box were logged by the crew members themselves. You see the hours only and cannot change them.':
    [
      'Las horas en un recuadro azul las registraron los propios miembros del equipo. Solo ves las horas y no puedes cambiarlas.',
      'As horas em um quadro azul foram registradas pelos próprios membros da equipe. Você vê só as horas e não pode alterá-las.',
    ],
  'Copy hours from {day}': ['Copiar horas del {day}', 'Copiar horas de {day}'],
  'Copied from {day}. Check the hours, then save.': [
    'Copiado del {day}. Revisa las horas y guarda.',
    'Copiado de {day}. Confira as horas e salve.',
  ],
  'Enter hours for each ticked member: more than 0 and up to 24, for example 7.5 or 7:30.': [
    'Escribe las horas de cada miembro marcado: más de 0 y hasta 24, por ejemplo 7,5 o 7:30.',
    'Informe as horas de cada membro marcado: mais de 0 e até 24, por exemplo 7,5 ou 7:30.',
  ],
  'Enter the hours per member: more than 0 and up to 24, for example 7.5 or 7:30.': [
    'Escribe las horas por miembro: más de 0 y hasta 24, por ejemplo 7,5 o 7:30.',
    'Informe as horas por membro: mais de 0 e até 24, por exemplo 7,5 ou 7:30.',
  ],
  '{name} already has {hours} h on {day}.': [
    '{name} ya tiene {hours} h el {day}.',
    '{name} já tem {hours} h em {day}.',
  ],
  'These are separate hours. Save them anyway.': [
    'Son horas distintas. Guardarlas de todos modos.',
    'São horas diferentes. Salvar mesmo assim.',
  ],
  'Continue without saving': ['Continuar sin guardar', 'Continuar sem salvar'],
  'Keep editing': ['Seguir editando', 'Continuar editando'],
  'Yes, discard': ['Sí, descartar', 'Sim, descartar'],
  'Entered by {name}': ['Registrado por {name}', 'Registrado por {name}'],
  // PM "Assign worker" (#45).
  'The owner has not set cost and pay terms for {name} on these dates yet. Ask the owner to set them, then assign.':
    [
      'El propietario aún no ha fijado el coste y las condiciones de pago de {name} para estas fechas. Pídele que las fije y luego asigna.',
      'O proprietário ainda não definiu o custo e as condições de pagamento de {name} para estas datas. Peça que ele as defina e depois atribua.',
    ],
  // Server problems with a named worker (CC-3, #31).
  'problem.crew.reverseDelegation': [
    'Este miembro ya es jefe de la persona que elegiste. Dos personas no pueden ser jefe una de la otra en el mismo proyecto.',
    'Este membro já é chefe da pessoa que você escolheu. Duas pessoas não podem ser chefes uma da outra no mesmo projeto.',
  ],
  'problem.crew.grantMembersRequired': [
    'Elige al menos un miembro del equipo para este jefe.',
    'Escolha pelo menos um membro da equipe para este chefe.',
  ],
  'problem.crew.dailyCapExceeded': [
    'No se guardaron horas: {worker} tendría más de 24 horas el {date}. Revisa las horas ya registradas ese día.',
    'Nenhuma hora foi salva: {worker} teria mais de 24 horas em {date}. Confira as horas já registradas nesse dia.',
  ],
  'problem.crew.batchWorkerBlockedNamed': [
    'No se guardaron horas del equipo porque {worker} tiene un conflicto de fecha, asignación u horas existentes. Revisa ese trabajador y los registros actuales.',
    'Nenhuma hora da equipe foi salva porque {worker} tem conflito de data, atribuição ou horas existentes. Revise esse trabalhador e os registros atuais.',
  ],
  // Crew hours "Whole week" grid (2026-11-30).
  'Enter the hours for each person and day. Your own row is at the top. Save anytime; send the week when it is complete.':
    [
      'Escribe las horas de cada persona y día. Tu propia fila está arriba. Guarda cuando quieras; envía la semana cuando esté completa.',
      'Digite as horas de cada pessoa e dia. Sua própria linha fica em cima. Salve quando quiser; envie a semana quando estiver completa.',
    ],
  'Open week': ['Abrir semana', 'Abrir semana'],
  // B3: review table for open crew drafts.
  Send: ['Enviar', 'Enviar'],
  'Selected total': ['Total seleccionado', 'Total selecionado'],
  'I checked these hours.': ['Revisé estas horas.', 'Conferi estas horas.'],
  'Send 1 draft for approval': [
    'Enviar 1 borrador para aprobación',
    'Enviar 1 rascunho para aprovação',
  ],
  'Send {count} drafts for approval': [
    'Enviar {count} borradores para aprobación',
    'Enviar {count} rascunhos para aprovação',
  ],
  'problem.crew.draftsReviewRequired': [
    'Revisa las horas de la tabla y marca «Revisé estas horas» antes de enviarlas.',
    'Confira as horas da tabela e marque “Conferi estas horas” antes de enviá-las.',
  ],
  'problem.crew.draftsRequired': [
    'Elige al menos un borrador para enviar.',
    'Escolha pelo menos um rascunho para enviar.',
  ],
  'Open the week, type the corrected hours and send the week again.': [
    'Abre la semana, escribe las horas corregidas y vuelve a enviar la semana.',
    'Abra a semana, digite as horas corrigidas e envie a semana novamente.',
  ],
  'Person total: {hours} h': ['Total de la persona: {hours} h', 'Total da pessoa: {hours} h'],
  You: ['Tú', 'Você'],
  'Not in your crew on this day': [
    'No está en tu equipo este día',
    'Não está na sua equipe neste dia',
  ],
  'Several entries: open the day to see them': [
    'Varios registros: abre el día para verlos',
    'Vários registros: abra o dia para vê-los',
  ],
  'Hours for {name} ({type}) on {day}': [
    'Horas de {name} ({type}) el {day}',
    'Horas de {name} ({type}) em {day}',
  ],
  'Check {name} on {day}.': ['Revisa a {name} el {day}.', 'Confira {name} em {day}.'],
  'Week sent for approval (1 entry).': [
    'Semana enviada para aprobación (1 registro).',
    'Semana enviada para aprovação (1 registro).',
  ],
  'Week sent for approval ({n} entries).': [
    'Semana enviada para aprobación ({n} registros).',
    'Semana enviada para aprovação ({n} registros).',
  ],
  'Week saved. The hours stay drafts until you send the week.': [
    'Semana guardada. Las horas siguen como borrador hasta que envíes la semana.',
    'Semana salva. As horas ficam como rascunho até você enviar a semana.',
  ],
  'Send week for approval': ['Enviar semana para aprobación', 'Enviar semana para aprovação'],
  'Send this week for approval?': [
    '¿Enviar esta semana para aprobación?',
    'Enviar esta semana para aprovação?',
  ],
  'The hours go to the project manager for approval. After sending you cannot change them unless they are sent back.':
    [
      'Las horas van al jefe de proyecto para su aprobación. Después de enviarlas no puedes cambiarlas, salvo que te las devuelvan.',
      'As horas vão para o gerente de projeto para aprovação. Depois de enviá-las você não pode alterá-las, a menos que sejam devolvidas.',
    ],
  'Yes, send week': ['Sí, enviar semana', 'Sim, enviar semana'],
  'problem.crew.weekChanged': [
    'Esta semana cambió después de abrirla. No se guardó nada. Vuelve a cargar la semana y escribe las horas otra vez.',
    'Esta semana mudou depois que você a abriu. Nada foi salvo. Recarregue a semana e digite as horas novamente.',
  ],
  'problem.crew.weekNothingToSend': [
    'No hay horas en borrador para enviar esta semana.',
    'Não há horas em rascunho para enviar nesta semana.',
  ],
  'problem.crew.weekDuplicate': [
    'No se guardó nada: {worker} ya tiene las mismas horas el {date}. Revisa las horas ya registradas ese día.',
    'Nada foi salvo: {worker} já tem as mesmas horas em {date}. Confira as horas já registradas nesse dia.',
  ],
};

/** English for the problem keys above (the literal keys are their own English). */
export const crewReviewProblemEnglish: Record<string, string> = {
  'problem.crew.reverseDelegation':
    'This team member is already the chief of the person you chose. Two people cannot be each other’s chief on the same project.',
  'problem.crew.grantMembersRequired': 'Choose at least one team member for this chief.',
  'problem.crew.dailyCapExceeded':
    'No crew time was saved: {worker} would have more than 24 hours on {date}. Check the hours already logged that day.',
  'problem.crew.batchWorkerBlockedNamed':
    'No crew time was saved because {worker} has a date, assignment, or existing time conflict. Review that worker and the current entries.',
  'problem.crew.weekChanged':
    'This week changed after you opened it. Nothing was saved. Reload the week and enter the hours again.',
  'problem.crew.weekNothingToSend': 'There are no draft hours to send this week.',
  'problem.crew.draftsReviewRequired':
    'Check the hours in the table and tick “I checked these hours” before sending them.',
  'problem.crew.draftsRequired': 'Choose at least one draft to send.',
  'problem.crew.weekDuplicate':
    'Nothing was saved: {worker} already has the same hours on {date}. Check the hours already logged that day.',
};
