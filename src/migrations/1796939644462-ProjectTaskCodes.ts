import type { MigrationInterface, QueryRunner } from 'typeorm';
import { projectCodeCandidate } from '../utils/record-code.js';

export class ProjectTaskCodes1796939644462 implements MigrationInterface {
  name = 'ProjectTaskCodes1796939644462';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "project_codes" ("code" character varying(6) NOT NULL, "project_id" uuid NOT NULL, "is_current" boolean NOT NULL DEFAULT false, CONSTRAINT "CHK_project_codes_format" CHECK (code ~ '^[A-Z][A-Z0-9]{0,5}$'), CONSTRAINT "PK_b97b10435fbe89251c70e617805" PRIMARY KEY ("code"))`
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_project_codes_current" ON "project_codes" ("project_id") WHERE is_current`
    );
    await queryRunner.query(
      `CREATE TABLE "task_codes" ("project_id" uuid NOT NULL, "number" bigint NOT NULL, "task_id" uuid NOT NULL, "is_current" boolean NOT NULL DEFAULT false, CONSTRAINT "CHK_task_codes_positive_number" CHECK (number > 0), CONSTRAINT "PK_4754fbd5d65b567e7610ae5cb31" PRIMARY KEY ("project_id", "number"))`
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_task_codes_current" ON "task_codes" ("task_id") WHERE is_current`
    );
    await queryRunner.query(`CREATE INDEX "IDX_task_codes_task" ON "task_codes" ("task_id") `);
    await queryRunner.query(
      `ALTER TABLE "projects" ADD "last_task_number" bigint NOT NULL DEFAULT '0'`
    );
    await queryRunner.query(
      `ALTER TABLE "project_codes" ADD CONSTRAINT "FK_21bc84917f197954105f91fc27c" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`
    );
    await queryRunner.query(
      `ALTER TABLE "task_codes" ADD CONSTRAINT "FK_5d80b039e0fa5f86529b99bfe39" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`
    );
    await queryRunner.query(
      `ALTER TABLE "task_codes" ADD CONSTRAINT "FK_2d5f634a9cfbc44de1acabe02c9" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );

    const projects: { id: string; name: string }[] = await queryRunner.query(
      'SELECT id, name FROM projects ORDER BY created_at, id'
    );
    const reserved = new Set<string>();
    const codes = projects.map(({ name }) => {
      for (let attempt = 1; attempt <= 99999; attempt++) {
        const code = projectCodeCandidate(name, attempt);
        if (reserved.has(code)) continue;
        reserved.add(code);
        return code;
      }
      throw new Error(`Could not allocate a project code for "${name}"`);
    });
    await queryRunner.query(
      `INSERT INTO project_codes (project_id, code, is_current)
           SELECT project_id, code, true FROM unnest($1::uuid[], $2::varchar[]) AS mapping(project_id, code)`,
      [projects.map(({ id }) => id), codes]
    );
    await queryRunner.query(
      `WITH assigned AS (
             INSERT INTO task_codes (project_id, number, task_id, is_current)
             SELECT l.project_id, row_number() OVER (PARTITION BY l.project_id ORDER BY t.created_at, t.id), t.id, true
             FROM tasks t JOIN task_lists l ON l.id = t.list_id
             RETURNING project_id, number
           ), counters AS (
             SELECT project_id, max(number) AS last_number FROM assigned GROUP BY project_id
           )
           UPDATE projects p SET last_task_number = counters.last_number FROM counters WHERE p.id = counters.project_id`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "task_codes" DROP CONSTRAINT "FK_2d5f634a9cfbc44de1acabe02c9"`
    );
    await queryRunner.query(
      `ALTER TABLE "task_codes" DROP CONSTRAINT "FK_5d80b039e0fa5f86529b99bfe39"`
    );
    await queryRunner.query(
      `ALTER TABLE "project_codes" DROP CONSTRAINT "FK_21bc84917f197954105f91fc27c"`
    );
    await queryRunner.query(`ALTER TABLE "projects" DROP COLUMN "last_task_number"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_task_codes_task"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_task_codes_current"`);
    await queryRunner.query(`DROP TABLE "task_codes"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_project_codes_current"`);
    await queryRunner.query(`DROP TABLE "project_codes"`);
  }
}
