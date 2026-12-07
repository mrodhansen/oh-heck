import { describe, expect, it } from 'vitest';
import { SqlValidationError, validateReadOnlySql } from './sql-guard';

describe('validateReadOnlySql', () => {
  it('allows standard SELECT, WITH CTEs, window functions, and trailing semicolon', () => {
    const sql = `
      -- Burns vs win rate
      WITH pg AS (
        SELECT game_id, player_key, burns, won,
               RANK() OVER (PARTITION BY game_id ORDER BY total_points DESC) AS rnk
        FROM player_game_results
        WHERE game_status = 'COMPLETED'
      )
      SELECT burns, COUNT(*) AS n, SUM(won) AS wins
      FROM pg
      GROUP BY burns
      ORDER BY burns;
    `;
    const cleaned = validateReadOnlySql(sql);
    expect(cleaned.endsWith(';')).toBe(false);
    expect(cleaned).toContain('RANK() OVER');
  });

  it('allows EXPLAIN QUERY PLAN for read-only SELECT statements', () => {
    expect(validateReadOnlySql('EXPLAIN QUERY PLAN SELECT * FROM games')).toBe(
      'EXPLAIN QUERY PLAN SELECT * FROM games',
    );
  });

  it('ignores forbidden words inside string literals, quoted identifiers, and comments', () => {
    const sql = `
      /* DELETE UPDATE DROP PRAGMA ATTACH */
      SELECT id, name
      FROM games
      WHERE name LIKE '%DELETE; DROP TABLE games%'
        AND name != 'it''s an UPDATE' -- INSERT INTO games
    `;
    expect(validateReadOnlySql(sql)).toContain("'%DELETE; DROP TABLE games%'");
  });

  it.each([
    ['INSERT', 'INSERT INTO games (id) VALUES ("x")'],
    ['UPDATE', 'UPDATE games SET name = "x"'],
    ['DELETE', 'DELETE FROM games'],
    ['DROP', 'DROP TABLE games'],
    ['ALTER', 'ALTER TABLE games ADD COLUMN x INT'],
    ['CREATE', 'CREATE TABLE evil (x INT)'],
    ['REPLACE', 'REPLACE INTO games (id) VALUES ("x")'],
    ['PRAGMA', 'PRAGMA query_only = OFF'],
    ['ATTACH', "ATTACH DATABASE ':memory:' AS other"],
    ['VACUUM', 'VACUUM'],
    ['CTE mutation', 'WITH d AS (DELETE FROM games RETURNING *) SELECT * FROM d'],
    ['CTE insert', 'WITH i AS (INSERT INTO games(id) VALUES (1) RETURNING *) SELECT * FROM i'],
    ['multi-statement', 'SELECT 1; SELECT 2'],
    ['multi-statement drop', 'SELECT 1; DROP TABLE games'],
    ['double semicolon', 'SELECT 1;;'],
    ['recursive CTE bomb', 'WITH RECURSIVE inf(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM inf) SELECT COUNT(*) FROM inf'],
    ['zeroblob OOM bomb', 'SELECT hex(zeroblob(500000000))'],
    ['randomblob OOM bomb', 'SELECT length(randomblob(500000000))'],
  ])('rejects %s', (_label, sql) => {
    expect(() => validateReadOnlySql(sql)).toThrow(SqlValidationError);
  });

  it('rejects empty SQL and unclosed quotes or comments', () => {
    expect(() => validateReadOnlySql('   ')).toThrow(SqlValidationError);
    expect(() => validateReadOnlySql(';')).toThrow(SqlValidationError);
    expect(() => validateReadOnlySql("SELECT 'unterminated")).toThrow(
      SqlValidationError,
    );
    expect(() => validateReadOnlySql('SELECT "unterminated')).toThrow(
      SqlValidationError,
    );
    expect(() => validateReadOnlySql('SELECT `unterminated')).toThrow(
      SqlValidationError,
    );
    expect(() => validateReadOnlySql('SELECT [unterminated')).toThrow(
      SqlValidationError,
    );
    expect(() => validateReadOnlySql('/* unclosed comment SELECT 1')).toThrow(
      SqlValidationError,
    );
  });

  it('rejects overly long SQL queries', () => {
    const huge = `SELECT '${'a'.repeat(4_005)}'`;
    expect(() => validateReadOnlySql(huge)).toThrow(/too long/i);
  });
});
