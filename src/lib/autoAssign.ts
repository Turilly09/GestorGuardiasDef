import { Guardia, Teacher } from '../types';
import { parseISO } from 'date-fns';
import { getDayOfWeekFromDateStr } from './utils';

export interface AutoAssignmentItem {
  guardia: Guardia;
  substituteTeacher: Teacher;
  periodCount: number;
  totalCount: number;
  isBiblio?: boolean;
}

export interface DeficitReport {
  period: number;
  needed: number;
  available: number;
  missing: number;
  unassignedGuardias: Guardia[];
}

export interface AutoAssignResult {
  assignments: AutoAssignmentItem[];
  deficits: DeficitReport[];
  totalPending: number;
  totalCanAssign: number;
  totalMissing: number;
}

/**
 * Calculates optimal and fair assignment of pending guardias for a given date.
 * - Excludes inactive teachers (active === false).
 * - Excludes teachers who are absent during the same period.
 * - Prioritizes regular guard teachers over library guard teachers (Guardia de Biblioteca).
 * - Library guard teachers are assigned when there are more guardias than regular guard teachers.
 * - Sorts available candidates by:
 *    1. Regular vs Biblioteca guard (Regular first).
 *    2. Fewest guardias completed in this specific day of week & period (equidad de día y turno).
 *    3. Fewest total guardias completed in the center (desempate global).
 *    4. Alphabetical tie-breaker.
 * - Detects deficits where there are more absences than available teachers (including library guard teachers).
 */
export function calculateAutoAssignments(
  dateStr: string,
  guardias: Guardia[],
  teachers: Teacher[]
): AutoAssignResult {
  const pendingGuardias = guardias.filter(
    g => g.dateStr === dateStr && g.status === 'pending'
  );

  if (pendingGuardias.length === 0) {
    return {
      assignments: [],
      deficits: [],
      totalPending: 0,
      totalCanAssign: 0,
      totalMissing: 0,
    };
  }

  // Determine day of the week (1 = Monday, 5 = Friday, 7 = Sunday)
  const dayRaw = parseISO(dateStr).getDay();
  const adjustedDay = dayRaw === 0 ? 7 : dayRaw;

  // Only consider active teachers
  const activeTeachers = teachers.filter(t => t.active !== false);

  // Group pending guardias by period
  const periods = Array.from(new Set(pendingGuardias.map(g => Number(g.period)))).sort(
    (a, b) => a - b
  );

  const assignments: AutoAssignmentItem[] = [];
  const deficits: DeficitReport[] = [];

  for (const period of periods) {
    const periodGuardias = pendingGuardias.filter(
      g => Number(g.period) === Number(period)
    );

    // Identify who is absent in this period so we don't assign them
    const absentIds = new Set(periodGuardias.map(g => g.absentTeacherId));

    // Find all active teachers with availability for this day of week & period
    const availableCandidates = activeTeachers.filter(t => {
      if (!t.id || absentIds.has(t.id)) return false;
      return (t.availability || []).some(
        a => Number(a.dayOfWeek) === Number(adjustedDay) && Number(a.period) === Number(period)
      );
    });

    // Calculate stats for each candidate
    const candidatesWithStats = availableCandidates.map(teacher => {
      const avail = (teacher.availability || []).find(
        a => Number(a.dayOfWeek) === Number(adjustedDay) && Number(a.period) === Number(period)
      );
      const isBiblio = avail?.type === 'biblioteca';

      const completedGuardias = guardias.filter(
        g => g.status === 'assigned' && g.substituteTeacherId === teacher.id
      );
      const periodCount = completedGuardias.filter(
        g => Number(g.period) === Number(period) && getDayOfWeekFromDateStr(g.dateStr) === Number(adjustedDay)
      ).length;
      const totalCount = completedGuardias.filter(
        g => g.substituteTeacherId !== 'aula-libre' && g.substituteTeacherId !== 'guardia-biblioteca'
      ).length;

      return {
        teacher,
        periodCount,
        totalCount,
        isBiblio,
      };
    });

    // Sort: 1) Regular candidates before Biblio candidates, 2) Lowest periodCount, 3) Lowest totalCount, 4) Name
    candidatesWithStats.sort((a, b) => {
      if (a.isBiblio !== b.isBiblio) {
        return a.isBiblio ? 1 : -1; // Regular (false) before Biblio (true)
      }
      if (a.periodCount !== b.periodCount) {
        return a.periodCount - b.periodCount;
      }
      if (a.totalCount !== b.totalCount) {
        return a.totalCount - b.totalCount;
      }
      return a.teacher.name.localeCompare(b.teacher.name);
    });

    const assignableCount = Math.min(periodGuardias.length, candidatesWithStats.length);

    for (let i = 0; i < assignableCount; i++) {
      assignments.push({
        guardia: periodGuardias[i],
        substituteTeacher: candidatesWithStats[i].teacher,
        periodCount: candidatesWithStats[i].periodCount,
        totalCount: candidatesWithStats[i].totalCount,
        isBiblio: candidatesWithStats[i].isBiblio,
      });
    }

    if (periodGuardias.length > candidatesWithStats.length) {
      const missing = periodGuardias.length - candidatesWithStats.length;
      const unassigned = periodGuardias.slice(assignableCount);
      deficits.push({
        period,
        needed: periodGuardias.length,
        available: candidatesWithStats.length,
        missing,
        unassignedGuardias: unassigned,
      });
    }
  }

  const totalMissing = deficits.reduce((sum, d) => sum + d.missing, 0);

  return {
    assignments,
    deficits,
    totalPending: pendingGuardias.length,
    totalCanAssign: assignments.length,
    totalMissing,
  };
}
