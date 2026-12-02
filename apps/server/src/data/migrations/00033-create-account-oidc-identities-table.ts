import { Migration } from 'kysely';

export const createAccountOidcIdentitiesTable: Migration = {
  up: async (db) => {
    await db.schema
      .createTable('account_oidc_identities')
      .addColumn('id', 'varchar(30)', (col) => col.notNull().primaryKey())
      .addColumn('account_id', 'varchar(30)', (col) =>
        col.notNull().references('accounts.id').onDelete('cascade')
      )
      .addColumn('issuer', 'text', (col) => col.notNull())
      .addColumn('subject', 'text', (col) => col.notNull())
      .addColumn('email', 'text')
      .addColumn('created_at', 'timestamptz', (col) => col.notNull())
      .addColumn('last_login_at', 'timestamptz', (col) => col.notNull())
      .addUniqueConstraint('account_oidc_identities_issuer_subject_unique', [
        'issuer',
        'subject',
      ])
      .execute();

    await db.schema
      .createIndex('idx_account_oidc_identities_account_id')
      .on('account_oidc_identities')
      .column('account_id')
      .execute();
  },
  down: async (db) => {
    await db.schema.dropTable('account_oidc_identities').execute();
  },
};
