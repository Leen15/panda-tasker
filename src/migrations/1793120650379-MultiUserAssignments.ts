import { MigrationInterface, QueryRunner } from 'typeorm';

export class MultiUserAssignments1793120650379 implements MigrationInterface {
  name = 'MultiUserAssignments1793120650379';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "users" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "email" character varying(160) NOT NULL, "name" character varying(160) NOT NULL, "is_admin" boolean NOT NULL DEFAULT false, "is_active" boolean NOT NULL DEFAULT true, "last_login_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3" UNIQUE ("email"), CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id"))`
    );
    await queryRunner.query(
      `CREATE TABLE "project_members" ("project_id" uuid NOT NULL, "user_id" uuid NOT NULL, CONSTRAINT "PK_b3f491d3a3f986106d281d8eb4b" PRIMARY KEY ("project_id", "user_id"))`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_e89aae80e010c2faa72e6a49ce" ON "project_members" ("user_id") `
    );
    await queryRunner.query(
      `CREATE TABLE "task_assignees" ("task_id" uuid NOT NULL, "user_id" uuid NOT NULL, CONSTRAINT "PK_7ae8012667c1cc4ca8266002afc" PRIMARY KEY ("task_id", "user_id"))`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_bb8051e376a2b083e074678cb6" ON "task_assignees" ("user_id") `
    );
    await queryRunner.query(`ALTER TYPE "public"."activity_type" RENAME TO "activity_type_old"`);
    await queryRunner.query(
      `CREATE TYPE "public"."activity_type" AS ENUM('task_created', 'task_duplicated', 'title_changed', 'description_changed', 'status_changed', 'dates_changed', 'field_changed', 'tags_changed', 'assignees_changed', 'moved', 'archived', 'unarchived', 'attachment_added', 'attachment_removed')`
    );
    await queryRunner.query(
      `ALTER TABLE "task_activities" ALTER COLUMN "type" TYPE "public"."activity_type" USING "type"::"text"::"public"."activity_type"`
    );
    await queryRunner.query(`DROP TYPE "public"."activity_type_old"`);
    await queryRunner.query(
      `ALTER TABLE "project_members" ADD CONSTRAINT "FK_b5729113570c20c7e214cf3f58d" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );
    await queryRunner.query(
      `ALTER TABLE "project_members" ADD CONSTRAINT "FK_e89aae80e010c2faa72e6a49ce8" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );
    await queryRunner.query(
      `ALTER TABLE "task_assignees" ADD CONSTRAINT "FK_0141288f2306f20da9a60ec8d69" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );
    await queryRunner.query(
      `ALTER TABLE "task_assignees" ADD CONSTRAINT "FK_bb8051e376a2b083e074678cb60" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "task_assignees" DROP CONSTRAINT "FK_bb8051e376a2b083e074678cb60"`
    );
    await queryRunner.query(
      `ALTER TABLE "task_assignees" DROP CONSTRAINT "FK_0141288f2306f20da9a60ec8d69"`
    );
    await queryRunner.query(
      `ALTER TABLE "project_members" DROP CONSTRAINT "FK_e89aae80e010c2faa72e6a49ce8"`
    );
    await queryRunner.query(
      `ALTER TABLE "project_members" DROP CONSTRAINT "FK_b5729113570c20c7e214cf3f58d"`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."activity_type_old" AS ENUM('task_created', 'task_duplicated', 'title_changed', 'description_changed', 'status_changed', 'dates_changed', 'field_changed', 'tags_changed', 'moved', 'archived', 'unarchived', 'attachment_added', 'attachment_removed')`
    );
    await queryRunner.query(
      `ALTER TABLE "task_activities" ALTER COLUMN "type" TYPE "public"."activity_type_old" USING "type"::"text"::"public"."activity_type_old"`
    );
    await queryRunner.query(`DROP TYPE "public"."activity_type"`);
    await queryRunner.query(`ALTER TYPE "public"."activity_type_old" RENAME TO "activity_type"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_bb8051e376a2b083e074678cb6"`);
    await queryRunner.query(`DROP TABLE "task_assignees"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_e89aae80e010c2faa72e6a49ce"`);
    await queryRunner.query(`DROP TABLE "project_members"`);
    await queryRunner.query(`DROP TABLE "users"`);
  }
}
