/**
 * Accept only the secure, school-wide aggregate returned by
 * schoolflow_get_staff_population. A restricted staff directory is not a
 * reliable fallback because it may expose only the signed-in user's peers.
 */
export function normalizeStaffPopulation(data) {
  const rawStaff = Number(data?.total_staff ?? data?.totalStaff);
  const rawTeachers = Number(data?.total_teachers ?? data?.totalTeachers);

  if (
    !Number.isFinite(rawStaff) ||
    !Number.isFinite(rawTeachers) ||
    rawStaff < 0 ||
    rawTeachers < 0 ||
    rawTeachers > rawStaff
  ) {
    return null;
  }

  return {
    totalStaff: Math.trunc(rawStaff),
    totalTeachers: Math.trunc(rawTeachers),
    source: "school_memberships",
  };
}

export function calculateTeacherSharePercentage(population) {
  if (!population) return null;

  const totalStaff = Number(population.totalStaff ?? population.total_staff);
  const totalTeachers = Number(population.totalTeachers ?? population.total_teachers);

  if (
    !Number.isFinite(totalStaff) ||
    !Number.isFinite(totalTeachers) ||
    totalStaff < 0 ||
    totalTeachers < 0 ||
    totalTeachers > totalStaff
  ) {
    return null;
  }

  if (totalStaff === 0) return 0;
  return Math.round((totalTeachers / totalStaff) * 100);
}
