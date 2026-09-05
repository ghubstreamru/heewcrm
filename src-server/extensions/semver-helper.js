/**
 * Утилита для разбора и сравнения версий по спецификации SemVer (Semantic Versioning 2.0.0)
 * Без внешних зависимостей.
 */

/**
 * Разбор строки версии SemVer
 * @param {string} v - Строка версии (например, '1.2.3' или '1.0.0-beta.1')
 * @returns {{ major: number, minor: number, patch: number, prerelease: string | null } | null}
 */
export function parseSemver(v) {
  if (typeof v !== "string") return null;
  const match = v.trim().match(/^(\d+)\.(\d+)\.(\d+)(?:-([a-z0-9.-]+))?$/i);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] || null,
  };
}

/**
 * Проверка валидности версии SemVer
 * @param {string} v
 * @returns {boolean}
 */
export function isValidSemver(v) {
  return parseSemver(v) !== null;
}

/**
 * Сравнение двух версий SemVer
 * @param {string} v1
 * @param {string} v2
 * @returns {number} 1 если v1 > v2, -1 если v1 < v2, 0 если v1 === v2
 */
export function compareSemver(v1, v2) {
  const p1 = parseSemver(v1);
  const p2 = parseSemver(v2);

  if (!p1) throw new Error(`Некорректная версия SemVer: "${v1}"`);
  if (!p2) throw new Error(`Некорректная версия SemVer: "${v2}"`);

  if (p1.major !== p2.major) return p1.major > p2.major ? 1 : -1;
  if (p1.minor !== p2.minor) return p1.minor > p2.minor ? 1 : -1;
  if (p1.patch !== p2.patch) return p1.patch > p2.patch ? 1 : -1;

  if (p1.prerelease === p2.prerelease) return 0;
  // Версия без prerelease старше версии с prerelease при равных major.minor.patch
  if (!p1.prerelease && p2.prerelease) return 1;
  if (p1.prerelease && !p2.prerelease) return -1;

  return p1.prerelease.localeCompare(p2.prerelease);
}

/**
 * Проверка: v1 > v2
 */
export function semverGt(v1, v2) {
  return compareSemver(v1, v2) > 0;
}

/**
 * Проверка: v1 >= v2
 */
export function semverGte(v1, v2) {
  return compareSemver(v1, v2) >= 0;
}

/**
 * Проверка: v1 < v2
 */
export function semverLt(v1, v2) {
  return compareSemver(v1, v2) < 0;
}

/**
 * Проверка: v1 <= v2
 */
export function semverLte(v1, v2) {
  return compareSemver(v1, v2) <= 0;
}

/**
 * Проверка: v1 === v2
 */
export function semverEq(v1, v2) {
  return compareSemver(v1, v2) === 0;
}
