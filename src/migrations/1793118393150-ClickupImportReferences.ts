import { MigrationInterface, QueryRunner } from 'typeorm';

export class ClickupImportReferences1793118393150 implements MigrationInterface {
  name = 'ClickupImportReferences1793118393150';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "import_references" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "source_system" character varying(32) NOT NULL, "kind" character varying(32) NOT NULL, "source_id" character varying(255) NOT NULL, "target_id" uuid, "metadata" jsonb NOT NULL DEFAULT '{}', "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_b8e2935ebf99377b0522f367e52" PRIMARY KEY ("id"))`
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_9eb277183916e907b3274f54f9" ON "import_references" ("source_system", "kind", "source_id") `
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_9eb277183916e907b3274f54f9"`);
    await queryRunner.query(`DROP TABLE "import_references"`);
  }
}
