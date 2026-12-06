import type { PortalLocale } from '../../portal-i18n';
import type { WeeklyCommercialEntryData, WeeklyEntryData, WeeklyHoursMarkerData } from './weekly-hours-copy';

const labels = {
  all: ['Logged hours', 'Horas registradas', 'Horas registadas'],
  counted: ['Toward weekly threshold', 'Para el umbral semanal', 'Para o limite semanal'],
  regular: ['Regular', 'Normales', 'Normais'],
  overtime: ['Overtime', 'Horas extra', 'Horas extra'],
  doubletime: ['Double time', 'Horas dobles', 'Horas dobradas'],
  travel: ['Travel', 'Viaje', 'Viagem'],
  standby: ['Standby', 'Espera', 'Espera'],
  pending: ['Awaiting approval', 'Pendientes de aprobación', 'Aguardam aprovação'],
  excluded: ['excluded from weekly threshold', 'fuera del umbral semanal', 'fora do limite semanal'],
  close: ['Close entries', 'Cerrar registros', 'Fechar registos'],
  empty: ['No entries contribute to this figure for this worker and project week.', 'Ningún registro contribuye a esta cifra para este trabajador y semana del proyecto.', 'Nenhum registo contribui para este valor para este trabalhador e semana do projeto.'],
  calculation: ['Regular hours and overtime count toward the weekly threshold. Double time, travel and standby are included in logged hours.', 'Las horas normales y extra cuentan para el umbral semanal. Las horas dobles, los viajes y la espera se incluyen en las horas registradas.', 'As horas normais e extra contam para o limite semanal. As horas dobradas, as viagens e a espera fazem parte das horas registadas.'],
  whole: ['logged on entry', 'registradas en el parte', 'registadas no lançamento'],
  edit: ['Edit or delete', 'Editar o eliminar', 'Editar ou eliminar'],
  open: ['Open time entry', 'Abrir registro de horas', 'Abrir registo de horas'],
} as const;
export type WeekMetric = 'all' | 'counted' | 'regular' | 'overtime' | 'doubletime' | 'travel' | 'standby' | 'pending';
export function weekSourceLabel(locale: PortalLocale, key: keyof typeof labels) {
  return labels[key][locale === 'es' ? 1 : locale === 'pt' ? 2 : 0];
}

export function weekMetricMinutes(metric: WeekMetric, entry: WeeklyEntryData | WeeklyCommercialEntryData) {
  if (metric === 'all' || metric === 'pending') return entry.totalMinutes;
  if (metric === 'travel' || metric === 'standby') return entry.category === metric ? entry.totalMinutes : 0;
  if (!('regularMinutes' in entry)) return 0;
  if (metric === 'counted') return entry.regularMinutes + entry.overtimeMinutes;
  return {regular: entry.regularMinutes, overtime: entry.overtimeMinutes, doubletime: entry.doubleTimeMinutes}[metric];
}

export function weekMetrics(marker: WeeklyHoursMarkerData): Array<{key:WeekMetric; value:number}> {
  const values: Array<{key:WeekMetric; value:number}> = [{key:'all', value:marker.totalMinutes}];
  if (marker.kind === 'commercial') {
    values.push({key:'counted',value:marker.countedMinutes}, {key:'regular',value:marker.regularMinutes},
      {key:'overtime',value:marker.overtimeMinutes}, {key:'doubletime',value:marker.doubleTimeMinutes});
  }
  if (marker.travelMinutes || marker.kind === 'commercial') values.push({key:'travel',value:marker.travelMinutes});
  if (marker.standbyMinutes) values.push({key:'standby',value:marker.standbyMinutes});
  if (marker.kind === 'commercial' && marker.unapprovedEntryIds.length)
    values.push({key:'pending',value:marker.unapprovedEntryIds.length});
  return values;
}
