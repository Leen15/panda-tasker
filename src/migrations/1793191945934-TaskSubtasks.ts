import { MigrationInterface, QueryRunner } from 'typeorm';

export class TaskSubtasks1793191945934 implements MigrationInterface {
  name = 'TaskSubtasks1793191945934';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tasks" ADD "parent_task_id" uuid`);
    await queryRunner.query(
      `CREATE INDEX "IDX_54fc42a253a8338488ec1f960a" ON "tasks" ("parent_task_id") `
    );
    await queryRunner.query(
      `ALTER TABLE "tasks" ADD CONSTRAINT "FK_54fc42a253a8338488ec1f960ad" FOREIGN KEY ("parent_task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "tasks" DROP CONSTRAINT "FK_54fc42a253a8338488ec1f960ad"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_54fc42a253a8338488ec1f960a"`);
    await queryRunner.query(`ALTER TABLE "tasks" DROP COLUMN "parent_task_id"`);
  }
}
