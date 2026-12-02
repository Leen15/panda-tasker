import { MigrationInterface, QueryRunner } from 'typeorm';

export class EmailNotificationsAndImportDates1793152556871 implements MigrationInterface {
  name = 'EmailNotificationsAndImportDates1793152556871';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "notification_deliveries" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "task_id" uuid NOT NULL, "kind" character varying(32) NOT NULL, "event_key" character varying(100) NOT NULL, "due_date" date, "offset" integer, "state" character varying(20) NOT NULL DEFAULT 'pending', "attempts" integer NOT NULL DEFAULT '0', "sent_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_81daeff81f237bd384f7cfc4a4c" PRIMARY KEY ("id"))`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_443dc901da7718f6ac9fd5f156" ON "notification_deliveries" ("state") `
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_1b6463b8d8f2eac6d74aedd072" ON "notification_deliveries" ("user_id", "task_id", "kind", "event_key") `
    );
    await queryRunner.query(
      `CREATE TABLE "system_settings" ("key" character varying(80) NOT NULL, "value" jsonb NOT NULL, CONSTRAINT "PK_b1b5bc664526d375c94ce9ad43d" PRIMARY KEY ("key"))`
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD "task_email_mode" character varying(16) NOT NULL DEFAULT 'assigned'`
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD "due_reminders" boolean NOT NULL DEFAULT true`
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD "language" character varying(2) NOT NULL DEFAULT 'en'`
    );
    await queryRunner.query(`ALTER TABLE "tasks" ADD "source_author" jsonb`);
    await queryRunner.query(`ALTER TABLE "tasks" ADD "import_past_due_date" date`);
    await queryRunner.query(`ALTER TABLE "task_attachments" ADD "source_author" jsonb`);
    await queryRunner.query(`ALTER TABLE "task_comments" ADD "source_author" jsonb`);
    await queryRunner.query(
      `ALTER TABLE "notification_deliveries" ADD CONSTRAINT "FK_9fcd0b72070848cc484af6bc1ea" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );
    await queryRunner.query(
      `ALTER TABLE "notification_deliveries" ADD CONSTRAINT "FK_cb9919287e19dfffec63b62e5ac" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "notification_deliveries" DROP CONSTRAINT "FK_cb9919287e19dfffec63b62e5ac"`
    );
    await queryRunner.query(
      `ALTER TABLE "notification_deliveries" DROP CONSTRAINT "FK_9fcd0b72070848cc484af6bc1ea"`
    );
    await queryRunner.query(`ALTER TABLE "task_comments" DROP COLUMN "source_author"`);
    await queryRunner.query(`ALTER TABLE "task_attachments" DROP COLUMN "source_author"`);
    await queryRunner.query(`ALTER TABLE "tasks" DROP COLUMN "import_past_due_date"`);
    await queryRunner.query(`ALTER TABLE "tasks" DROP COLUMN "source_author"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "language"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "due_reminders"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "task_email_mode"`);
    await queryRunner.query(`DROP TABLE "system_settings"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_1b6463b8d8f2eac6d74aedd072"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_443dc901da7718f6ac9fd5f156"`);
    await queryRunner.query(`DROP TABLE "notification_deliveries"`);
  }
}
