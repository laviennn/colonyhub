import { is, SQL } from 'drizzle-orm';
import { getTableConfig, PgDialect, type PgTable } from 'drizzle-orm/pg-core';
import type postgres from 'postgres';
import { expect } from 'vitest';

const dialect = new PgDialect();
/** As Postgres shows it, without the table name and the quotes. */
const textOf = (expression: SQL) => dialect.sqlToQuery(expression).sql.replace(/"\w+"\."(\w+)"/g, '$1');

/** Compares a migrated table with schema.ts: columns, types, defaults, keys and indexes. */
export async function expectAsDescribed(sql: postgres.Sql, table: PgTable): Promise<void> {
  const config = getTableConfig(table);
  const columns = await sql`
    SELECT a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS required,
      pg_get_expr(d.adbin, d.adrelid) AS default
    FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE a.attrelid = ${config.name}::regclass AND a.attnum > 0 AND NOT a.attisdropped
    ORDER BY a.attname`;
  for (const column of columns) {
    const described = config.columns.find((candidate) => candidate.name === column.name)?.default;
    if (column.default === null || is(described, SQL)) continue;
    // A constant: compare its value, not how Postgres writes it.
    const [row] = await sql.unsafe(`SELECT ${column.default} AS value`);
    column.default = row!.value;
  }
  expect([...columns], config.name).toEqual(
    config.columns
      .map((column) => ({
        name: column.name,
        type: column.getSQLType(),
        required: column.notNull,
        default: is(column.default, SQL) ? textOf(column.default) : (column.default ?? null),
      }))
      .sort((a, b) => (a.name < b.name ? -1 : 1)),
  );

  const foreignKeys = await sql`
    SELECT a.attname AS column, c.confrelid::regclass::text AS target,
      CASE c.confdeltype WHEN 'r' THEN 'restrict' WHEN 'c' THEN 'cascade' ELSE 'other' END AS "onDelete"
    FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    WHERE c.conrelid = ${config.name}::regclass AND c.contype = 'f'
    ORDER BY a.attname`;
  expect([...foreignKeys], config.name).toEqual(
    config.foreignKeys
      .map((key) => ({
        column: key.reference().columns[0]!.name,
        target: getTableConfig(key.reference().foreignTable).name,
        onDelete: key.onDelete,
      }))
      .sort((a, b) => (a.column < b.column ? -1 : 1)),
  );

  const indexes = await sql`
    SELECT c.relname AS name, i.indisunique AS unique, pg_get_expr(i.indpred, i.indrelid) AS predicate,
      ARRAY(
        SELECT pg_get_indexdef(i.indexrelid, n, true) || CASE i.indoption[n - 1] & 1 WHEN 1 THEN ' desc' ELSE '' END
        FROM generate_series(1, i.indnkeyatts) n
      ) AS columns
    FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
    WHERE i.indrelid = ${config.name}::regclass AND NOT i.indisprimary
    ORDER BY c.relname`;
  expect([...indexes], config.name).toEqual(
    config.indexes
      .map(({ config: index }) => ({
        name: index.name,
        unique: index.unique,
        predicate: index.where ? textOf(index.where) : null,
        columns: index.columns.map((column) => {
          if (is(column, SQL)) return textOf(column);
          const { name, indexConfig } = column as { name: string; indexConfig: { order?: string } };
          return indexConfig.order === 'desc' ? `${name} desc` : name;
        }),
      }))
      .sort((a, b) => (a.name! < b.name! ? -1 : 1)),
  );

  const [primaryKey] = await sql`
    SELECT ARRAY(
      SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY k(attnum, n)
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum ORDER BY k.n
    ) AS columns
    FROM pg_constraint c WHERE c.conrelid = ${config.name}::regclass AND c.contype = 'p'`;
  const describedKey = config.primaryKeys[0]?.columns ?? config.columns.filter((column) => column.primary);
  expect(primaryKey?.columns, config.name).toEqual(describedKey.map((column) => column.name));
}
