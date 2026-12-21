/**
 * Normalize only the complete, school-scoped aggregate returned by the secure RPC.
 * A staff directory is not a safe fallback: its RLS visibility can vary by role.
 */
export function normalizeStaffPopulation(data) {
  const rawStaff = Number(data?.total_staff ?? data?.totalStaff);
  const rawTeachers = Number(data?.total_teachers ?? data?.totalTeachers);

  if (
    !Number.isSafeInteger(rawStaff) ||
    !Number.isSafeInteger(rawTeachers) ||
    rawStaff < 0 ||
    rawTeachers < 0 ||
    rawTeachers > rawStaff
  ) {
    return null;
  }

  return {
    totalStaff: rawStaff,
    totalTeachers: rawTeachers,
    source: "school_memberships",
  };
}

export function calculateTeacherSharePercentage(population) {
  if (!population) return null;

  const totalStaff = Number(population.totalStaff ?? population.total_staff);
  const totalTeachers = Number(population.totalTeachers ?? population.total_teachers);

  if (
    !Number.isSafeInteger(totalStaff) ||
    !Number.isSafeInteger(totalTeachers) ||
    totalStaff < 0 ||
    totalTeachers < 0 ||
    totalTeachers > totalStaff
  ) {
    return null;
  }

  if (totalStaff === 0) return 0;
  return Math.round((totalTeachers / totalStaff) * 100);
}
