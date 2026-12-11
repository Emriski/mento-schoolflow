// SchoolFlow Class Normalization, Ordering & Deduplication Utilities
// Prevents duplicate class rows such as "JS 1" vs "JSS 1" vs "JS1" and "SS 1" vs "SSS 1" vs "SS1"
// while keeping distinct class arms (e.g. "JS 1A" and "JS 1B") separate.

export const STANDARD_CLASSES = [
  "Pre-Nursery",
  "Nursery One",
  "Nursery Two",
  "Nursery Three",
  "Primary One",
  "Primary Two",
  "Primary Three",
  "Primary Four",
  "Primary Five",
  "Primary Six",
  "JS1",
  "JS2",
  "JS3",
  "SS1",
  "SS2",
  "SS3",
];

/**
 * Normalizes a class name into a canonical key for duplicate detection.
 * Examples:
 *  - "JSS 1", "JSS1", "JS 1", "JS1", "J.S.S. 1", "Junior Secondary 1" -> "js 1"
 *  - "JSS 1A", "JS1A", "JS 1 A" -> "js 1a"
 *  - "SSS 3", "SSS3", "SS 3", "SS3", "S.S.S 3", "Senior Secondary 3" -> "ss 3"
 *  - "Primary1", "Pry 1", "Primary 1" -> "primary 1"
 *  - "Nursery 2", "Nursery2", "Nur 2" -> "nursery 2"
 *  - "Pre-Nursery", "Pre Nursery", "PreNursery" -> "pre-nursery"
 */
export function canonicalClassKey(rawName) {
  let s = String(rawName || "")
    .trim()
    .toLowerCase()
    .replace(/\./g, " ")
    .replace(/[_/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!s) return "";

  // Normalize written-out level numbers to digits for duplicate detection.
  // This makes "Nursery One" equivalent to legacy "Nursery 1", while
  // section suffixes such as "Primary One A" remain distinct.
  const numberWords = { one: "1", two: "2", three: "3", four: "4", five: "5", six: "6" };
  s = s.replace(/\\b(one|two|three|four|five|six)\\b$/, (word) => numberWords[word]);

  if (/^pre[\s-]*nursery(?:\s+([a-z0-9]+))?$/.test(s)) {
    const m = s.match(/^pre[\s-]*nursery(?:\s+([a-z0-9]+))?$/);
    return m[1] ? `pre-nursery ${m[1]}` : "pre-nursery";
  }

  // Junior Secondary: jss / js / junior secondary
  const jssMatch = s.match(/^(?:junior\s+secondary(?:\s+school)?|j\s*s\s*s|j\s*s)\s*(\d+)\s*([a-z][a-z0-9-]*)?$/);
  if (jssMatch) {
    const num = jssMatch[1];
    const arm = (jssMatch[2] || "").trim();
    return arm ? `js ${num}${arm.length === 1 ? arm : " " + arm}` : `js ${num}`;
  }

  // Senior Secondary: sss / ss / senior secondary
  const sssMatch = s.match(/^(?:senior\s+secondary(?:\s+school)?|s\s*s\s*s|s\s*s)\s*(\d+)\s*([a-z][a-z0-9-]*)?$/);
  if (sssMatch) {
    const num = sssMatch[1];
    const arm = (sssMatch[2] || "").trim();
    return arm ? `ss ${num}${arm.length === 1 ? arm : " " + arm}` : `ss ${num}`;
  }

  // Primary: primary / pry / basic
  const pryMatch = s.match(/^(?:primary|pry)\s*(\d+)\s*([a-z][a-z0-9-]*)?$/);
  if (pryMatch) {
    const num = pryMatch[1];
    const arm = (pryMatch[2] || "").trim();
    return arm ? `primary ${num}${arm.length === 1 ? arm : " " + arm}` : `primary ${num}`;
  }

  // Nursery: nursery / nur
  const nurMatch = s.match(/^(?:nursery|nur)\s*(\d+)\s*([a-z][a-z0-9-]*)?$/);
  if (nurMatch) {
    const num = nurMatch[1];
    const arm = (nurMatch[2] || "").trim();
    return arm ? `nursery ${num}${arm.length === 1 ? arm : " " + arm}` : `nursery ${num}`;
  }

  // Collapse space between a trailing single-letter arm and digit (e.g. "grade 1 a" -> "grade 1a")
  s = s.replace(/(\d)\s+([a-z])$/, "$1$2");
  return s;
}

const STANDARD_ORDER_KEYS = STANDARD_CLASSES.map((n) => canonicalClassKey(n));

export function sortClassesList(rows) {
  return [...(Array.isArray(rows) ? rows : [])].sort((a, b) => {
    const ak = canonicalClassKey(a?.name);
    const bk = canonicalClassKey(b?.name);
    const ai = STANDARD_ORDER_KEYS.indexOf(ak);
    const bi = STANDARD_ORDER_KEYS.indexOf(bk);
    const aRank = ai < 0 ? 999 : ai;
    const bRank = bi < 0 ? 999 : bi;
    if (aRank !== bRank) return aRank - bRank;
    return String(a?.name || "").localeCompare(String(b?.name || ""), undefined, {
      numeric: true,
      sensitivity: "base",
    });
  });
}

function scoreClassRowForKeeping(row, studentCounts) {
  const count = Number(studentCounts?.get?.(row.id) || 0);
  const hasTeacher = row.teacher_id ? 1 : 0;
  const exactStandard = STANDARD_CLASSES.some(
    (std) => std.toLowerCase() === String(row.name || "").trim().toLowerCase()
  )
    ? 1
    : 0;
  const hasCleanSpacing = /\s/.test(String(row.name || "").trim()) ? 1 : 0;
  return count * 10000 + hasTeacher * 100 + exactStandard * 10 + hasCleanSpacing;
}

/**
 * Deduplicates class rows that share the same canonical class key.
 * Returns:
 *  - unique: deduplicated, sorted list of primary class rows
 *  - duplicateGroups: [{ keep, duplicates, canonicalKey }] for any duplicate groups found
 *  - redirectMap: Map<duplicateClassId, keepClassId>
 */
export function dedupeClassRows(rows, studentCounts = null) {
  const groups = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || !row.id) continue;
    const key = canonicalClassKey(row.name) || `__id:${row.id}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }

  const unique = [];
  const duplicateGroups = [];
  const redirectMap = new Map();

  for (const [key, list] of groups.entries()) {
    if (list.length === 1) {
      unique.push(list[0]);
      continue;
    }
    const ranked = [...list].sort((a, b) => {
      const diff = scoreClassRowForKeeping(b, studentCounts) - scoreClassRowForKeeping(a, studentCounts);
      if (diff !== 0) return diff;
      return String(a.id).localeCompare(String(b.id));
    });
    const keep = ranked[0];
    const duplicates = ranked.slice(1);
    unique.push(keep);
    duplicateGroups.push({ canonicalKey: key, keep, duplicates });
    for (const dup of duplicates) {
      redirectMap.set(dup.id, keep.id);
    }
  }

  return {
    unique: sortClassesList(unique),
    duplicateGroups,
    redirectMap,
  };
}

export function findDuplicateClassMatch(existingClasses, candidateName, excludeClassId = null) {
  const targetKey = canonicalClassKey(candidateName);
  if (!targetKey) return null;
  return (
    (Array.isArray(existingClasses) ? existingClasses : []).find(
      (c) => c.id !== excludeClassId && canonicalClassKey(c.name) === targetKey
    ) || null
  );
}
