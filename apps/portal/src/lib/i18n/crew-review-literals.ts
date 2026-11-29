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
};
