/**
 * Normalize school staff population data from the secure school-membership RPC.
 * Falls back to the loaded staff directory if the aggregate RPC is unavailable.
 */
const STAFF_ROLES = new Set(["admin", "head_teacher", "teacher", "finance", "staff"]);

export function normalizeStaffPopulation(data, staffDirectory = []) {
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

  const seen = new Set();
  const staff = [];
  for (const person of Array.isArray(staffDirectory) ? staffDirectory : []) {
    if (!STAFF_ROLES.has(person?.role)) continue;
    if (person?.status && String(person.status).toLowerCase() !== "active") continue;
    if (person?.id) {
      if (seen.has(person.id)) continue;
      seen.add(person.id);
    }
    staff.push(person);
  }

  return {
    totalStaff: staff.length,
    totalTeachers: staff.filter((person) => person.role === "teacher").length,
    source: "staff_directory",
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
