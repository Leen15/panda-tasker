import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1793101547761 implements MigrationInterface {
  name = 'InitialSchema1793101547761';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "projects" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying(160) NOT NULL, "description" text NOT NULL DEFAULT '', "icon" character varying(64), "color" character varying(32) NOT NULL DEFAULT 'slate', "position" character varying(128) COLLATE "C" NOT NULL, "archived_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_6271df0a7aed1d6c0691ce6ac50" PRIMARY KEY ("id"))`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_8f2b8f8f707be8efce3e18c0c7" ON "projects" ("position") `
    );
    await queryRunner.query(
      `CREATE TYPE "public"."custom_field_type" AS ENUM('text', 'number', 'currency', 'date', 'checkbox', 'select', 'formula')`
    );
    await queryRunner.query(
      `CREATE TABLE "custom_field_definitions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "project_id" uuid NOT NULL, "key" character varying(64) NOT NULL, "name" character varying(120) NOT NULL, "type" "public"."custom_field_type" NOT NULL, "config" jsonb NOT NULL DEFAULT '{}', "formula" text, "position" character varying(128) COLLATE "C" NOT NULL, "archived_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_91f4cf6416f7aeb02c217005cb2" PRIMARY KEY ("id"))`
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_f524615f93f91a40d64359055e" ON "custom_field_definitions" ("project_id", "key") `
    );
    await queryRunner.query(
      `CREATE TABLE "task_lists" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "project_id" uuid NOT NULL, "name" character varying(160) NOT NULL, "description" text NOT NULL DEFAULT '', "position" character varying(128) COLLATE "C" NOT NULL, "view_config" jsonb NOT NULL DEFAULT '{}', "archived_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_cc6852381026e4f7082bf50a885" PRIMARY KEY ("id"))`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_5a15c1e2223195dfaf7b46aca5" ON "task_lists" ("project_id", "position") `
    );
    await queryRunner.query(
      `CREATE TYPE "public"."status_category" AS ENUM('active', 'completed')`
    );
    await queryRunner.query(
      `CREATE TABLE "list_statuses" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "list_id" uuid NOT NULL, "name" character varying(100) NOT NULL, "color" character varying(32) NOT NULL DEFAULT 'slate', "category" "public"."status_category" NOT NULL DEFAULT 'active', "position" character varying(128) COLLATE "C" NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_990c449c6b83659246e94f028ee" PRIMARY KEY ("id"))`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_8f6955ded0e9198a7f01ad8005" ON "list_statuses" ("list_id", "position") `
    );
    await queryRunner.query(
      `CREATE TABLE "tasks" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "list_id" uuid NOT NULL, "status_id" uuid NOT NULL, "title" character varying(500) NOT NULL, "description" text NOT NULL DEFAULT '', "position" character varying(128) COLLATE "C" NOT NULL, "start_date" date, "due_date" date, "completed_at" TIMESTAMP WITH TIME ZONE, "archived_at" TIMESTAMP WITH TIME ZONE, "created_by" character varying(160) NOT NULL, "source_system" character varying(32), "source_id" character varying(64), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_8d12ff38fcc62aaba2cab748772" PRIMARY KEY ("id"))`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_e28288969fa7827bd12680cfe1" ON "tasks" ("status_id") `
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_707cfc415c7c12d38dfc2ec8eb" ON "tasks" ("due_date") `
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_07d2f19b871fbc23b0e8fa984b" ON "tasks" ("source_system", "source_id") WHERE source_id IS NOT NULL`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_c475fba83cd05dcbb73aee8d42" ON "tasks" ("list_id", "position") `
    );
    await queryRunner.query(
      `CREATE TABLE "custom_field_values" ("task_id" uuid NOT NULL, "field_id" uuid NOT NULL, "value_text" text, "value_number" numeric, "value_date" date, "value_bool" boolean, "value_option" character varying(64), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_ee168f0fad213823ec269cd8581" PRIMARY KEY ("task_id", "field_id"))`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_2c7d30d8fc3d2d6d09a10a69f0" ON "custom_field_values" ("field_id") `
    );
    await queryRunner.query(
      `CREATE TYPE "public"."builtin_column" AS ENUM('title', 'status', 'tags', 'start_date', 'due_date', 'created_at', 'updated_at')`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."aggregation_type" AS ENUM('none', 'sum', 'avg', 'min', 'max', 'count')`
    );
    await queryRunner.query(
      `CREATE TABLE "list_columns" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "list_id" uuid NOT NULL, "builtin" "public"."builtin_column", "field_id" uuid, "is_visible" boolean NOT NULL DEFAULT true, "position" character varying(128) COLLATE "C" NOT NULL, "width" integer, "aggregation" "public"."aggregation_type" NOT NULL DEFAULT 'none', "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_c040f24f2e2bb09be1da673f83" CHECK ("builtin" IS NOT NULL AND "field_id" IS NULL OR "builtin" IS NULL AND "field_id" IS NOT NULL), CONSTRAINT "PK_95c604ead4d3f90ed5fa32531be" PRIMARY KEY ("id"))`
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_ee0b076c949fc1c146b5cf6f92" ON "list_columns" ("list_id", "field_id") WHERE field_id IS NOT NULL`
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_a8b830b701ecec2b69a6fbba0c" ON "list_columns" ("list_id", "builtin") WHERE builtin IS NOT NULL`
    );
    await queryRunner.query(
      `CREATE TABLE "project_tags" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "project_id" uuid NOT NULL, "name" character varying(100) NOT NULL, "normalized_name" character varying(100) NOT NULL, "color" character varying(32) NOT NULL DEFAULT 'slate', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_9c867fa530adf5a4fe96e19fa27" PRIMARY KEY ("id"))`
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_9c2dfffa437998fc3dabecdf16" ON "project_tags" ("project_id", "normalized_name") `
    );
    await queryRunner.query(
      `CREATE TYPE "public"."activity_type" AS ENUM('task_created', 'task_duplicated', 'title_changed', 'description_changed', 'status_changed', 'dates_changed', 'field_changed', 'tags_changed', 'moved', 'archived', 'unarchived', 'attachment_added', 'attachment_removed')`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."activity_origin" AS ENUM('user', 'mcp', 'import', 'system')`
    );
    await queryRunner.query(
      `CREATE TABLE "task_activities" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "task_id" uuid NOT NULL, "type" "public"."activity_type" NOT NULL, "actor" character varying(160) NOT NULL, "origin" "public"."activity_origin" NOT NULL, "payload" jsonb NOT NULL DEFAULT '{}', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_b7b39b92ce3a5cd42cf81a0dd3a" PRIMARY KEY ("id"))`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_1e30eb5da907d43e386bfb8c55" ON "task_activities" ("task_id", "created_at") `
    );
    await queryRunner.query(
      `CREATE TABLE "task_attachments" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "task_id" uuid NOT NULL, "original_name" character varying(255) NOT NULL, "mime_type" character varying(160) NOT NULL, "size_bytes" bigint NOT NULL, "storage_key" character varying(500) NOT NULL, "uploaded_by" character varying(160) NOT NULL, "source_id" character varying(64), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_4a7dc08de2fa514240d0a21742a" UNIQUE ("storage_key"), CONSTRAINT "PK_34eb9e5133310a488eaba0be28a" PRIMARY KEY ("id"))`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_8c07320adec50a39744a4a301d" ON "task_attachments" ("task_id") `
    );
    await queryRunner.query(
      `CREATE TABLE "task_comments" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "task_id" uuid NOT NULL, "author" character varying(160) NOT NULL, "body" text NOT NULL, "edited_at" TIMESTAMP WITH TIME ZONE, "source_id" character varying(64), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_83b99b0b03db29d4cafcb579b77" PRIMARY KEY ("id"))`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_608fdc50eb832e128ac4167078" ON "task_comments" ("task_id", "created_at") `
    );
    await queryRunner.query(
      `CREATE TABLE "task_tags" ("task_id" uuid NOT NULL, "tag_id" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_a7354e3c3f630636f6e4a29694a" PRIMARY KEY ("task_id", "tag_id"))`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_f883135d033e1541f6a81972e7" ON "task_tags" ("tag_id") `
    );
    await queryRunner.query(
      `ALTER TABLE "custom_field_definitions" ADD CONSTRAINT "FK_3526b75cf3442d831cc8b7bc2c9" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );
    await queryRunner.query(
      `ALTER TABLE "task_lists" ADD CONSTRAINT "FK_b81e3272328babf9bfe2284f375" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );
    await queryRunner.query(
      `ALTER TABLE "list_statuses" ADD CONSTRAINT "FK_8fef244031addcf15e03e5fc53f" FOREIGN KEY ("list_id") REFERENCES "task_lists"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );
    await queryRunner.query(
      `ALTER TABLE "tasks" ADD CONSTRAINT "FK_f69dc09246817393a46eb2a47c5" FOREIGN KEY ("list_id") REFERENCES "task_lists"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );
    await queryRunner.query(
      `ALTER TABLE "tasks" ADD CONSTRAINT "FK_e28288969fa7827bd12680cfe10" FOREIGN KEY ("status_id") REFERENCES "list_statuses"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`
    );
    await queryRunner.query(
      `ALTER TABLE "custom_field_values" ADD CONSTRAINT "FK_994725d2eac0ec42f661502d3a7" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );
    await queryRunner.query(
      `ALTER TABLE "custom_field_values" ADD CONSTRAINT "FK_2c7d30d8fc3d2d6d09a10a69f0a" FOREIGN KEY ("field_id") REFERENCES "custom_field_definitions"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );
    await queryRunner.query(
      `ALTER TABLE "list_columns" ADD CONSTRAINT "FK_c48f04107e2f046b2f4f8a3b48c" FOREIGN KEY ("list_id") REFERENCES "task_lists"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );
    await queryRunner.query(
      `ALTER TABLE "list_columns" ADD CONSTRAINT "FK_6321323256210487591fa7dc27e" FOREIGN KEY ("field_id") REFERENCES "custom_field_definitions"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );
    await queryRunner.query(
      `ALTER TABLE "project_tags" ADD CONSTRAINT "FK_bc13802855877d708af05b585ad" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );
    await queryRunner.query(
      `ALTER TABLE "task_activities" ADD CONSTRAINT "FK_6c16dbc1f4693fc90f1a7f87a96" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );
    await queryRunner.query(
      `ALTER TABLE "task_attachments" ADD CONSTRAINT "FK_8c07320adec50a39744a4a301d3" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );
    await queryRunner.query(
      `ALTER TABLE "task_comments" ADD CONSTRAINT "FK_ba9e465cfc707006e60aae59946" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );
    await queryRunner.query(
      `ALTER TABLE "task_tags" ADD CONSTRAINT "FK_70515bc464901781ac60b82a1ea" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );
    await queryRunner.query(
      `ALTER TABLE "task_tags" ADD CONSTRAINT "FK_f883135d033e1541f6a81972e7d" FOREIGN KEY ("tag_id") REFERENCES "project_tags"("id") ON DELETE CASCADE ON UPDATE NO ACTION`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "task_tags" DROP CONSTRAINT "FK_f883135d033e1541f6a81972e7d"`
    );
    await queryRunner.query(
      `ALTER TABLE "task_tags" DROP CONSTRAINT "FK_70515bc464901781ac60b82a1ea"`
    );
    await queryRunner.query(
      `ALTER TABLE "task_comments" DROP CONSTRAINT "FK_ba9e465cfc707006e60aae59946"`
    );
    await queryRunner.query(
      `ALTER TABLE "task_attachments" DROP CONSTRAINT "FK_8c07320adec50a39744a4a301d3"`
    );
    await queryRunner.query(
      `ALTER TABLE "task_activities" DROP CONSTRAINT "FK_6c16dbc1f4693fc90f1a7f87a96"`
    );
    await queryRunner.query(
      `ALTER TABLE "project_tags" DROP CONSTRAINT "FK_bc13802855877d708af05b585ad"`
    );
    await queryRunner.query(
      `ALTER TABLE "list_columns" DROP CONSTRAINT "FK_6321323256210487591fa7dc27e"`
    );
    await queryRunner.query(
      `ALTER TABLE "list_columns" DROP CONSTRAINT "FK_c48f04107e2f046b2f4f8a3b48c"`
    );
    await queryRunner.query(
      `ALTER TABLE "custom_field_values" DROP CONSTRAINT "FK_2c7d30d8fc3d2d6d09a10a69f0a"`
    );
    await queryRunner.query(
      `ALTER TABLE "custom_field_values" DROP CONSTRAINT "FK_994725d2eac0ec42f661502d3a7"`
    );
    await queryRunner.query(`ALTER TABLE "tasks" DROP CONSTRAINT "FK_e28288969fa7827bd12680cfe10"`);
    await queryRunner.query(`ALTER TABLE "tasks" DROP CONSTRAINT "FK_f69dc09246817393a46eb2a47c5"`);
    await queryRunner.query(
      `ALTER TABLE "list_statuses" DROP CONSTRAINT "FK_8fef244031addcf15e03e5fc53f"`
    );
    await queryRunner.query(
      `ALTER TABLE "task_lists" DROP CONSTRAINT "FK_b81e3272328babf9bfe2284f375"`
    );
    await queryRunner.query(
      `ALTER TABLE "custom_field_definitions" DROP CONSTRAINT "FK_3526b75cf3442d831cc8b7bc2c9"`
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_f883135d033e1541f6a81972e7"`);
    await queryRunner.query(`DROP TABLE "task_tags"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_608fdc50eb832e128ac4167078"`);
    await queryRunner.query(`DROP TABLE "task_comments"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_8c07320adec50a39744a4a301d"`);
    await queryRunner.query(`DROP TABLE "task_attachments"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_1e30eb5da907d43e386bfb8c55"`);
    await queryRunner.query(`DROP TABLE "task_activities"`);
    await queryRunner.query(`DROP TYPE "public"."activity_origin"`);
    await queryRunner.query(`DROP TYPE "public"."activity_type"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_9c2dfffa437998fc3dabecdf16"`);
    await queryRunner.query(`DROP TABLE "project_tags"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_a8b830b701ecec2b69a6fbba0c"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_ee0b076c949fc1c146b5cf6f92"`);
    await queryRunner.query(`DROP TABLE "list_columns"`);
    await queryRunner.query(`DROP TYPE "public"."aggregation_type"`);
    await queryRunner.query(`DROP TYPE "public"."builtin_column"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_2c7d30d8fc3d2d6d09a10a69f0"`);
    await queryRunner.query(`DROP TABLE "custom_field_values"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_c475fba83cd05dcbb73aee8d42"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_07d2f19b871fbc23b0e8fa984b"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_707cfc415c7c12d38dfc2ec8eb"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_e28288969fa7827bd12680cfe1"`);
    await queryRunner.query(`DROP TABLE "tasks"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_8f6955ded0e9198a7f01ad8005"`);
    await queryRunner.query(`DROP TABLE "list_statuses"`);
    await queryRunner.query(`DROP TYPE "public"."status_category"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_5a15c1e2223195dfaf7b46aca5"`);
    await queryRunner.query(`DROP TABLE "task_lists"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_f524615f93f91a40d64359055e"`);
    await queryRunner.query(`DROP TABLE "custom_field_definitions"`);
    await queryRunner.query(`DROP TYPE "public"."custom_field_type"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_8f2b8f8f707be8efce3e18c0c7"`);
    await queryRunner.query(`DROP TABLE "projects"`);
  }
}
