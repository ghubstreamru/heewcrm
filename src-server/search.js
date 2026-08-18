// ─── Транслитерация для поиска ──────────────────────────────────────────────

const enToRuMap = {
  "q":"й", "w":"ц", "e":"у", "r":"к", "t":"е", "y":"н", "u":"г", "i":"ш", "o":"щ", "p":"з", "[":"х", "]":"ъ",
  "a":"ф", "s":"ы", "d":"в", "f":"а", "g":"п", "h":"р", "j":"о", "k":"л", "l":"д", ";":"ж", "'":"э",
  "z":"я", "x":"ч", "c":"с", "v":"м", "b":"и", "n":"т", "m":"ь", ",":"б", ".":"ю", "/":".", "`":"ё",
  "Q":"Й", "W":"Ц", "E":"У", "R":"К", "T":"Е", "Y":"Н", "U":"Г", "I":"Ш", "O":"Щ", "P":"З", "{":"Х", "}":"Ъ",
  "A":"Ф", "S":"Ы", "D":"В", "F":"А", "G":"П", "H":"Р", "J":"О", "K":"Л", "L":"Д", ":":"Ж", "\"":"Э",
  "Z":"Я", "X":"Ч", "C":"С", "V":"М", "B":"И", "N":"Т", "M":"Ь", "<":"Б", ">":"Ю", "?":",", "~":"Ё",
  "@":"\"", "#":"№", "$":";", "^":":", "&":"?"
};

const ruToEnMap = {};
for (const [en, ru] of Object.entries(enToRuMap)) ruToEnMap[ru] = en;

function translitEnToRu(s) {
  return s.split("").map(ch => enToRuMap[ch] || ch).join("");
}

function translitRuToEn(s) {
  return s.split("").map(ch => ruToEnMap[ch] || ch).join("");
}

function hasRu(s) { return /[а-яёА-ЯЁ]/.test(s); }
function hasEn(s) { return /[a-zA-Z]/.test(s); }

function buildSearchVariants(q) {
  const variants = [q];
  if (!hasRu(q) && !hasEn(q)) {
    variants.push(translitRuToEn(q));
    variants.push(translitEnToRu(q));
  } else if (!hasRu(q)) {
    variants.push(translitEnToRu(q));
  } else if (!hasEn(q)) {
    variants.push(translitRuToEn(q));
  }
  return [...new Set(variants)];
}

// ─── Синонимы для поиска ────────────────────────────────────────────────────

const petSynonyms = {
  "кот": ["кошка","котик","киса","котёнок","котята","cat","cats"],
  "кошка": ["кот","котик","киса","котёнок","cat","cats"],
  "пёс": ["собака","пес","собачка","щенок","щенки","dog","dogs"],
  "собака": ["пёс","пес","собачка","щенок","dog","dogs"],
  "хвост": ["питомец","pet"], "питомец": ["хвост","pet"],
  "друг": ["питомец","pet"], "друзья": ["питомец","pet"],
  "кастрация": ["стерилизация"], "стерилизация": ["кастрация"],
  "прививка": ["вакцина","вакцинация"], "вакцина": ["прививка","вакцинация"], "вакцинация": ["прививка","вакцина"]
};

function getCaseVariants(word) {
  if (!word) return [];
  const lower = word.toLowerCase();
  const upper = word.toUpperCase();
  const title = lower.charAt(0).toUpperCase() + lower.slice(1);
  return [word, lower, upper, title];
}

const RUSSIAN_VOWELS = new Set("аеёиоуыэюя".split(""));

function buildSkeletonPatterns(baseVariants) {
  const patterns = new Set();
  for (const variant of baseVariants) {
    const lower = variant.toLowerCase();
    if (!/[\u0400-\u04FF]/.test(lower)) continue;
    const skeleton = lower
      .split("")
      .filter((ch) => /[\u0400-\u04FF]/.test(ch) && !RUSSIAN_VOWELS.has(ch))
      .join("");
    if (skeleton.length >= 3 && skeleton !== lower) {
      const sparse = skeleton.split("").join("%");
      getCaseVariants(sparse).forEach((cv) => patterns.add(`%${cv}%`));
    }
  }
  return Array.from(patterns);
}

function buildTokenPatterns(token) {
  const lowerToken = token.toLowerCase();
  const baseVariants = buildSearchVariants(token);

  const allVariants = new Set();
  for (const v of baseVariants) {
    getCaseVariants(v).forEach(cv => allVariants.add(cv));
  }

  const pats = Array.from(allVariants).map(v => `%${v}%`);

  const skeletonPats = buildSkeletonPatterns(baseVariants);
  if (skeletonPats.length) pats.push(...skeletonPats);

  for (const [key, syns] of Object.entries(petSynonyms)) {
    if (lowerToken.includes(key)) {
      syns.forEach(s => {
        getCaseVariants(s).forEach(cv => pats.push(`%${cv}%`));
      });
    }
  }
  return [...new Set(pats)];
}

function normalizePhonePattern(token) {
  const digits = token.replace(/\D/g, "");
  return digits ? `%${digits}%` : null;
}

function buildSmartCondition(fields, q) {
  const tokens = q.split(/\s+/).filter(t => t.length > 0);
  if (tokens.length === 0) return { sql: "1=0", params: [] };

  const tokenConditions = [];
  const queryParams = [];

  for (const token of tokens) {
    const pats = buildTokenPatterns(token);
    const phonePat = normalizePhonePattern(token);
    const fieldConditions = [];

    for (const field of fields) {
      if (field === "c.phone_normalized") {
        if (phonePat) {
          fieldConditions.push(`${field} LIKE ?`);
          queryParams.push(phonePat);
        }
      } else {
        for (const pat of pats) {
          fieldConditions.push(`${field} LIKE ? COLLATE NOCASE`);
          queryParams.push(pat);
        }
      }
    }
    if (fieldConditions.length > 0) {
      tokenConditions.push(`(${fieldConditions.join(" OR ")})`);
    } else {
      tokenConditions.push(`(1=0)`);
    }
  }
  return { sql: tokenConditions.join(" AND ") || "1=1", params: queryParams };
}

function patternMatchesValue(pattern, value) {
  const text = String(value).toLowerCase();
  const bare = pattern.slice(1, -1);
  if (bare.includes("%")) {
    const skeletonChars = bare.split("%").filter(Boolean);
    let cursor = 0;
    for (const ch of skeletonChars) {
      const idx = text.indexOf(ch, cursor);
      if (idx === -1) return false;
      cursor = idx + 1;
    }
    return true;
  }
  return text.includes(bare.toLowerCase());
}

function smartValueMatches(value, q) {
  const tokens = String(q || "").split(/\s+/).filter(t => t.length > 0);
  if (tokens.length === 0) return true;
  return tokens.every((token) => {
    const pats = buildTokenPatterns(token);
    return pats.some((pat) => patternMatchesValue(pat, value));
  });
}

export {
  buildSearchVariants,
  buildTokenPatterns,
  buildSmartCondition,
  normalizePhonePattern,
  petSynonyms,
  smartValueMatches,
};