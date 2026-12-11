import type { MigrationInterface, QueryRunner } from 'typeorm';
import { richTextSearchText } from '../utils/rich-text.js';

export class GlobalTaskSearch1796939644461 implements MigrationInterface {
  name = 'GlobalTaskSearch1796939644461';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tasks" ADD "description_search_text" text NOT NULL DEFAULT ''`
    );
    await queryRunner.query(
      `ALTER TABLE "task_comments" ADD "body_search_text" text NOT NULL DEFAULT ''`
    );
    for (const [table, htmlColumn, searchColumn] of [
      ['tasks', 'description', 'description_search_text'],
      ['task_comments', 'body', 'body_search_text'],
    ]) {
      let cursor = '00000000-0000-0000-0000-000000000000';
      for (;;) {
        const rows: { id: string; html: string }[] = await queryRunner.query(
          `SELECT id, ${htmlColumn} AS html FROM ${table}
           WHERE id > $1 AND ${htmlColumn} <> '' ORDER BY id LIMIT 250`,
          [cursor]
        );
        if (!rows.length) break;
        await queryRunner.query(
          `UPDATE ${table} AS original SET ${searchColumn} = converted.plain
           FROM unnest($1::uuid[], $2::text[]) AS converted(id, plain)
           WHERE original.id = converted.id`,
          [rows.map((row) => row.id), rows.map((row) => richTextSearchText(row.html))]
        );
        cursor = rows.at(-1)!.id;
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "task_comments" DROP COLUMN "body_search_text"`);
    await queryRunner.query(`ALTER TABLE "tasks" DROP COLUMN "description_search_text"`);
  }
}
