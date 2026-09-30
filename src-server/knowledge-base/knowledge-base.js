import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CATEGORY_TITLES = {
  "00-start-here": "Начало работы",
  "01-clinic-setup": "Настройка клиники",
  "02-team-and-access": "Команда и доступ",
  "03-owner-control": "Контроль владельца",
  "04-reception": "Регистратура",
  "05-clients-and-pets": "Клиенты и питомцы",
  "06-schedule-and-appointments": "Расписание и приёмы",
  "07-medicine": "Медицина",
  "08-finance": "Финансы",
  "09-inventory-and-payroll": "Склад и зарплата",
  "10-communications-and-portal": "Коммуникации и личный кабинет",
  "11-documents-and-data": "Документы и данные",
  "12-customization-and-integrations": "Настройка и интеграции",
  "13-automation-and-ai": "Автоматизация и AI",
  "14-security-and-support": "Безопасность и поддержка",
};

function loadSeedCatalog() {
  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
  const guidePath = path.join(projectRoot, "docs", "user-guide.md");
  const guide = fs.readFileSync(guidePath, "utf8");
  const tree = guide.match(/```text\s*\nknowledge-base\/([\s\S]*?)```/)?.[1] || "";
  const categories = [];
  let currentCategory = null;

  for (const rawLine of tree.split(/\r?\n/)) {
    const categoryMatch = rawLine.match(/[├└]──\s+(\d{2}-[a-z0-9-]+)\/\s+(.+)$/);
    if (categoryMatch) {
      const code = categoryMatch[1];
      currentCategory = {
        code,
        title: CATEGORY_TITLES[code],
        priority: categoryMatch[2].trim().replace("P0–P3", "P0-P3"),
        position: categories.length,
        articles: [],
      };
      categories.push(currentCategory);
      continue;
    }

    const articleMatch = rawLine.match(/KB-(\d{3})-([a-z0-9-]+)\.md\s+(.+)$/);
    if (articleMatch && currentCategory) {
      currentCategory.articles.push({
        code: `KB-${articleMatch[1]}`,
        slug: articleMatch[2],
        title: articleMatch[3].trim().replace(/\s+—\s+готово$/, ""),
        position: currentCategory.articles.length,
      });
    }
  }

  const articleCount = categories.reduce((sum, category) => sum + category.articles.length, 0);
  if (categories.length !== 15 || articleCount !== 119 || categories.some((item) => !item.title)) {
    throw new Error(`Некорректный seed клиентской Wiki: категорий ${categories.length}, статей ${articleCount}`);
  }

  const firstArticleBody = guide
    .match(/## 0\. Быстрый старт владельца: первые 60 минут\s*\r?\n([\s\S]*?)(?=\r?\n## 1\.)/)?.[1]
    ?.trim();
  if (!firstArticleBody) throw new Error("Не найден текст первой статьи клиентской Wiki");

  const markedArticleBodies = new Map(
    [...guide.matchAll(/<!-- KNOWLEDGE-ARTICLE:(KB-\d{3}):START -->\s*\r?\n([\s\S]*?)\r?\n<!-- KNOWLEDGE-ARTICLE:\1:END -->/g)]
      .map((match) => [match[1], match[2].trim()]),
  );

  const seedArticles = new Map([
    ["KB-001", {
      summary: "Настройте клинику, команду и первый рабочий процесс за один час.",
      body: firstArticleBody,
    }],
    ["KB-002", {
      summary: "Разберитесь в навигации, поиске, реестрах и карточках Heew.",
      body: markedArticleBodies.get("KB-002"),
    }],
    ["KB-003", {
      summary: "Проверьте настройки, команду и рабочий контур клиники до открытия первой смены.",
      body: markedArticleBodies.get("KB-003"),
    }],
  ]);
  for (const [code, article] of seedArticles) {
    if (!article.body) throw new Error(`Не найден текст статьи ${code} клиентской Wiki`);
  }

  return { categories, seedArticles };
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function validateText(value, label, maxLength, { required = false } = {}) {
  const text = String(value ?? "").trim();
  if (required && !text) throw httpError(400, `${label} не может быть пустым`);
  if (text.length > maxLength) throw httpError(400, `${label}: не более ${maxLength} символов`);
  return text;
}

async function getArticle(db, id) {
  const articleId = Number(id);
  if (!Number.isInteger(articleId) || articleId <= 0) throw httpError(400, "Некорректный идентификатор статьи");
  const article = await db.get(
    `SELECT a.id, a.code, a.slug, a.title, a.summary, a.body_markdown AS bodyMarkdown,
            a.status, a.position, a.published_at AS publishedAt, a.updated_at AS updatedAt,
            c.id AS categoryId, c.code AS categoryCode, c.title AS categoryTitle
       FROM knowledge_articles a
       JOIN knowledge_categories c ON c.id = a.category_id
      WHERE a.id = ?`,
    [articleId],
  );
  if (!article) throw httpError(404, "Статья не найдена");
  return article;
}

async function addRevision(db, article, accountId) {
  const version = Number((await db.get(
    "SELECT COALESCE(MAX(version), 0) + 1 AS version FROM knowledge_article_revisions WHERE article_id = ?",
    [article.id],
  ))?.version || 1);
  await db.run(
    `INSERT INTO knowledge_article_revisions
       (article_id, version, title, summary, body_markdown, status, created_by_account_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [article.id, version, article.title, article.summary, article.bodyMarkdown, article.status, accountId || null],
  );
}

export async function initializeKnowledgeBase(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS knowledge_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      priority TEXT NOT NULL CHECK(priority IN ('P0', 'P1', 'P2', 'P3', 'P0-P3')),
      position INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'archived')),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS knowledge_articles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL REFERENCES knowledge_categories(id) ON DELETE RESTRICT,
      code TEXT NOT NULL UNIQUE,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      body_markdown TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'published', 'archived')),
      position INTEGER NOT NULL DEFAULT 0,
      published_at DATETIME,
      updated_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_knowledge_articles_category
      ON knowledge_articles(category_id, position);

    CREATE TABLE IF NOT EXISTS knowledge_article_revisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      article_id INTEGER NOT NULL REFERENCES knowledge_articles(id) ON DELETE CASCADE,
      version INTEGER NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      body_markdown TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK(status IN ('draft', 'published', 'archived')),
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(article_id, version)
    );
  `);

  const { categories, seedArticles } = loadSeedCatalog();
  await db.exec("BEGIN IMMEDIATE");
  try {
    for (const category of categories) {
      await db.run(
        `INSERT OR IGNORE INTO knowledge_categories (code, title, priority, position)
         VALUES (?, ?, ?, ?)`,
        [category.code, category.title, category.priority, category.position],
      );
      const storedCategory = await db.get("SELECT id FROM knowledge_categories WHERE code = ?", [category.code]);
      for (const article of category.articles) {
        const seedArticle = seedArticles.get(article.code);
        await db.run(
          `INSERT OR IGNORE INTO knowledge_articles
             (category_id, code, slug, title, summary, body_markdown, status, position, published_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 'published' THEN CURRENT_TIMESTAMP ELSE NULL END)`,
          [
            storedCategory.id,
            article.code,
            article.slug,
            article.title,
            seedArticle?.summary || "",
            seedArticle?.body || "",
            seedArticle ? "published" : "draft",
            article.position,
            seedArticle ? "published" : "draft",
          ],
        );
      }
    }
    for (const [code, seedArticle] of seedArticles) {
      await db.run(
        `UPDATE knowledge_articles
            SET summary = ?, body_markdown = ?, status = 'published',
                published_at = COALESCE(published_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP
          WHERE code = ? AND updated_by_account_id IS NULL
            AND ((status = 'draft' AND body_markdown = '') OR status = 'published')
            AND (summary <> ? OR body_markdown <> ? OR status <> 'published')`,
        [seedArticle.summary, seedArticle.body, code, seedArticle.summary, seedArticle.body],
      );
    }
    await db.run(
      `UPDATE knowledge_articles
          SET title = ?, updated_at = CURRENT_TIMESTAMP
        WHERE code = 'KB-001' AND title = ?`,
      ["Быстрый старт владельца: первые 60 минут", "Первые 60 минут владельца"],
    );
    await db.run(
      `UPDATE knowledge_article_revisions
          SET title = ?
        WHERE article_id = (SELECT id FROM knowledge_articles WHERE code = 'KB-001')
          AND version = 1
          AND created_by_account_id IS NULL
          AND title = ?`,
      ["Быстрый старт владельца: первые 60 минут", "Первые 60 минут владельца"],
    );
    for (const code of seedArticles.keys()) {
      const seededArticle = await getArticle(db, (await db.get("SELECT id FROM knowledge_articles WHERE code = ?", [code]))?.id);
      const latestRevision = await db.get(
        `SELECT title, summary, body_markdown AS bodyMarkdown, status
           FROM knowledge_article_revisions
          WHERE article_id = ?
          ORDER BY version DESC
          LIMIT 1`,
        [seededArticle.id],
      );
      if (!latestRevision || latestRevision.title !== seededArticle.title || latestRevision.summary !== seededArticle.summary || latestRevision.bodyMarkdown !== seededArticle.bodyMarkdown || latestRevision.status !== seededArticle.status) {
        await addRevision(db, seededArticle, null);
      }
    }
    await db.exec("COMMIT");
  } catch (error) {
    await db.exec("ROLLBACK");
    throw error;
  }
}

export function registerKnowledgeBaseRoutes({ app, db, requirePlatformStaff, requireSuperAdmin }) {
  app.get("/api/knowledge", async (_req, res, next) => {
    try {
      const categories = await db.all(
        `SELECT id, code, title, priority, position
           FROM knowledge_categories
          WHERE status = 'active'
          ORDER BY position, id`,
      );
      const articles = await db.all(
        `SELECT a.id, a.category_id AS categoryId, a.code, a.slug, a.title, a.summary,
                a.status, a.position, a.published_at AS publishedAt, a.updated_at AS updatedAt
           FROM knowledge_articles a
           JOIN knowledge_categories c ON c.id = a.category_id
          WHERE c.status = 'active' AND a.status IN ('draft', 'published')
          ORDER BY c.position, a.position, a.id`,
      );
      res.json({
        categories: categories.map((category) => ({
          ...category,
          articles: articles.filter((article) => article.categoryId === category.id),
        })),
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/knowledge/articles/:slug", async (req, res, next) => {
    try {
      const article = await db.get(
        `SELECT a.id, a.code, a.slug, a.title, a.summary, a.body_markdown AS bodyMarkdown,
                a.published_at AS publishedAt, a.updated_at AS updatedAt,
                c.code AS categoryCode, c.title AS categoryTitle
           FROM knowledge_articles a
           JOIN knowledge_categories c ON c.id = a.category_id
          WHERE a.slug = ? AND a.status = 'published' AND c.status = 'active'`,
        [String(req.params.slug || "")],
      );
      if (!article) throw httpError(404, "Опубликованная статья не найдена");
      res.json({ article });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/admin/knowledge", ...requirePlatformStaff, async (_req, res, next) => {
    try {
      const categories = await db.all(
        "SELECT id, code, title, priority, position, status FROM knowledge_categories ORDER BY position, id",
      );
      const articles = await db.all(
        `SELECT a.id, a.category_id AS categoryId, a.code, a.slug, a.title, a.summary,
                a.body_markdown AS bodyMarkdown, a.status, a.position,
                a.published_at AS publishedAt, a.updated_at AS updatedAt,
                COALESCE((SELECT MAX(r.version) FROM knowledge_article_revisions r WHERE r.article_id = a.id), 0) AS version
           FROM knowledge_articles a
          ORDER BY a.category_id, a.position, a.id`,
      );
      res.json({ categories, articles });
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/admin/knowledge/articles/:id", ...requireSuperAdmin, async (req, res, next) => {
    try {
      const current = await getArticle(db, req.params.id);
      if (current.status === "archived") throw httpError(400, "Восстановите статью перед редактированием");
      const title = validateText(req.body?.title, "Название", 180, { required: true });
      const summary = validateText(req.body?.summary, "Краткое описание", 500);
      const bodyMarkdown = validateText(req.body?.bodyMarkdown, "Текст статьи", 120000);
      await db.run(
        `UPDATE knowledge_articles
            SET title = ?, summary = ?, body_markdown = ?, updated_by_account_id = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?`,
        [title, summary, bodyMarkdown, req.currentUser.account_id, current.id],
      );
      const article = await getArticle(db, current.id);
      await addRevision(db, article, req.currentUser.account_id);
      res.json({ article });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/admin/knowledge/articles/:id/publish", ...requireSuperAdmin, async (req, res, next) => {
    try {
      const current = await getArticle(db, req.params.id);
      if (current.status === "archived") throw httpError(400, "Восстановите статью перед публикацией");
      if (!current.bodyMarkdown.trim()) throw httpError(400, "Добавьте текст статьи перед публикацией");
      if (current.status !== "published") {
        await db.run(
          `UPDATE knowledge_articles
              SET status = 'published', published_at = CURRENT_TIMESTAMP,
                  updated_by_account_id = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?`,
          [req.currentUser.account_id, current.id],
        );
        await addRevision(db, await getArticle(db, current.id), req.currentUser.account_id);
      }
      res.json({ article: await getArticle(db, current.id) });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/admin/knowledge/articles/:id/archive", ...requireSuperAdmin, async (req, res, next) => {
    try {
      const current = await getArticle(db, req.params.id);
      if (current.status !== "archived") {
        await db.run(
          `UPDATE knowledge_articles
              SET status = 'archived', updated_by_account_id = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?`,
          [req.currentUser.account_id, current.id],
        );
        await addRevision(db, await getArticle(db, current.id), req.currentUser.account_id);
      }
      res.json({ article: await getArticle(db, current.id) });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/admin/knowledge/articles/:id/restore", ...requireSuperAdmin, async (req, res, next) => {
    try {
      const current = await getArticle(db, req.params.id);
      if (current.status !== "archived") throw httpError(400, "Восстановить можно только архивную статью");
      await db.run(
        `UPDATE knowledge_articles
            SET status = 'draft', published_at = NULL, updated_by_account_id = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?`,
        [req.currentUser.account_id, current.id],
      );
      const article = await getArticle(db, current.id);
      await addRevision(db, article, req.currentUser.account_id);
      res.json({ article });
    } catch (error) {
      next(error);
    }
  });
}
