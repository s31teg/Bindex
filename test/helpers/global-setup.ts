import { randomBytes } from "node:crypto";
import { Client } from "pg";
import type { TestProject } from "vitest/node";
import { migrateServerDatabase, withDatabase } from "./db";

/**
 * With TEST_DATABASE_URL set, migrates a template database once; every test
 * file then clones it (see createTestDb). Without it this does nothing and
 * tests run on in-memory PGlite.
 */

const quote = (identifier: string) => `"${identifier.replace(/"/g, '""')}"`;

export default async function setup(project: TestProject) {
  const adminUrl = process.env.TEST_DATABASE_URL?.trim();
  if (!adminUrl) {
    project.provide("bindexTemplateDb", null);
    return;
  }

  const template = `bindex_tpl_${randomBytes(6).toString("hex")}`;
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${quote(template)}`);
  } finally {
    await admin.end();
  }
  await migrateServerDatabase(withDatabase(adminUrl, template));
  project.provide("bindexTemplateDb", template);

  return async () => {
    const cleanup = new Client({ connectionString: adminUrl });
    await cleanup.connect();
    try {
      await cleanup.query(
        `DROP DATABASE IF EXISTS ${quote(template)} WITH (FORCE)`,
      );
    } finally {
      await cleanup.end();
    }
  };
}
