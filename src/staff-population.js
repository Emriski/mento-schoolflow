/**
 * Normalize school staff population data from the secure school-membership RPC.
 * Falls back to legacy profiles while older staging environments are migrated.
 */
export function normalizeStaffPopulation(data, legacyProfiles = []) {
  const rawStaff = Number(data?.total_staff ?? data?.totalStaff);
  const rawTeachers = Number(data?.total_teachers ?? data?.totalTeachers);

  if (
    Number.isFinite(rawStaff) &&
    Number.isFinite(rawTeachers) &&
    rawStaff >= 0 &&
    rawTeachers >= 0 &&
    rawTeachers <= rawStaff
  ) {
    return {
      totalStaff: Math.trunc(rawStaff),
      totalTeachers: Math.trunc(rawTeachers),
      source: "school_memberships",
    };
  }

  const profiles = Array.isArray(legacyProfiles)
    ? legacyProfiles.filter((person) =>
        ["admin", "head_teacher", "teacher"].includes(person?.role)
      )
    : [];

  return {
    totalStaff: profiles.length,
    totalTeachers: profiles.filter((person) => person.role === "teacher").length,
    source: "legacy_profiles",
  };
}

export function calculateTeacherSharePercentage(population) {
  const totalStaff = Number(population?.totalStaff ?? population?.total_staff);
  const totalTeachers = Number(population?.totalTeachers ?? population?.total_teachers);

  if (
    !Number.isFinite(totalStaff) ||
    !Number.isFinite(totalTeachers) ||
    totalStaff <= 0 ||
    totalTeachers < 0
  ) {
    return 0;
  }

  return Math.max(0, Math.min(100, Math.round((totalTeachers / totalStaff) * 100)));
}
