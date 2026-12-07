const MAX_SQL_LENGTH = 4_000;

const ALLOWED_LEADING_TOKENS = new Set(['SELECT', 'WITH', 'EXPLAIN']);

const FORBIDDEN_KEYWORDS = new Set([
  'INSERT',
  'UPDATE',
  'DELETE',
  'DROP',
  'ALTER',
  'CREATE',
  'REPLACE',
  'TRUNCATE',
  'ATTACH',
  'DETACH',
  'PRAGMA',
  'VACUUM',
  'REINDEX',
  'LOAD_EXTENSION',
  'SAVEPOINT',
  'RELEASE',
  'BEGIN',
  'COMMIT',
  'ROLLBACK',
  'RECURSIVE',
  'ZEROBLOB',
  'RANDOMBLOB',
]);

export class SqlValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SqlValidationError';
  }
}

function isWordStart(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    (code >= 65 && code <= 90) || // A-Z
    (code >= 97 && code <= 122) || // a-z
    code === 95 // _
  );
}

function isWordChar(ch: string): boolean {
  if (isWordStart(ch)) return true;
  const code = ch.charCodeAt(0);
  return code >= 48 && code <= 57; // 0-9
}

function stripSingleTrailingSemicolon(sql: string): string {
  const trimmed = sql.trim();
  if (!trimmed.endsWith(';')) return trimmed;
  return trimmed.slice(0, -1).trimEnd();
}

/**
 * Validates that a SQL string is a single, strictly read-only SQLite query
 * (SELECT / WITH ... SELECT / EXPLAIN) containing no mutating, DDL, PRAGMA,
 * ATTACH, or transaction-control keywords outside string literals or comments.
 */
export function validateReadOnlySql(rawSql: string): string {
  if (typeof rawSql !== 'string') {
    throw new SqlValidationError('SQL query must be a string');
  }
  const trimmed = rawSql.trim();
  if (!trimmed) {
    throw new SqlValidationError('SQL query cannot be empty');
  }
  if (trimmed.length > MAX_SQL_LENGTH) {
    throw new SqlValidationError(
      `SQL query is too long (${trimmed.length} chars; max ${MAX_SQL_LENGTH})`,
    );
  }

  const sql = stripSingleTrailingSemicolon(trimmed);
  if (!sql) {
    throw new SqlValidationError('SQL query cannot be empty');
  }

  const tokens: string[] = [];
  let i = 0;
  const len = sql.length;

  while (i < len) {
    const ch = sql[i]!;
    const next = i + 1 < len ? sql[i + 1] : '';

    // Line comment: -- ...\n
    if (ch === '-' && next === '-') {
      i += 2;
      while (i < len && sql[i] !== '\n') i++;
      continue;
    }

    // Block comment: /* ... */
    if (ch === '/' && next === '*') {
      const end = sql.indexOf('*/', i + 2);
      if (end === -1) {
        throw new SqlValidationError('Unclosed block comment in SQL query');
      }
      i = end + 2;
      continue;
    }

    // Single-quoted string literal: '...' (with '' escape)
    if (ch === "'") {
      i++;
      let closed = false;
      while (i < len) {
        if (sql[i] === "'") {
          if (i + 1 < len && sql[i + 1] === "'") {
            i += 2;
            continue;
          }
          i++;
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) {
        throw new SqlValidationError('Unclosed string literal in SQL query');
      }
      continue;
    }

    // Double-quoted identifier: "..." (with "" escape)
    if (ch === '"') {
      i++;
      let closed = false;
      while (i < len) {
        if (sql[i] === '"') {
          if (i + 1 < len && sql[i + 1] === '"') {
            i += 2;
            continue;
          }
          i++;
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) {
        throw new SqlValidationError('Unclosed quoted identifier in SQL query');
      }
      continue;
    }

    // Backtick identifier: `...` (with `` escape)
    if (ch === '`') {
      i++;
      let closed = false;
      while (i < len) {
        if (sql[i] === '`') {
          if (i + 1 < len && sql[i + 1] === '`') {
            i += 2;
            continue;
          }
          i++;
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) {
        throw new SqlValidationError('Unclosed backtick identifier in SQL query');
      }
      continue;
    }

    // Bracket identifier: [...]
    if (ch === '[') {
      const end = sql.indexOf(']', i + 1);
      if (end === -1) {
        throw new SqlValidationError('Unclosed bracket identifier in SQL query');
      }
      i = end + 1;
      continue;
    }

    // Any remaining semicolon means multiple statements (trailing ; was stripped)
    if (ch === ';') {
      throw new SqlValidationError('Only a single SQL statement is allowed');
    }

    // Word token
    if (isWordStart(ch)) {
      const start = i;
      i++;
      while (i < len && isWordChar(sql[i]!)) i++;
      tokens.push(sql.slice(start, i).toUpperCase());
      continue;
    }

    i++;
  }

  if (tokens.length === 0) {
    throw new SqlValidationError('SQL query contains no executable statement');
  }

  const first = tokens[0]!;
  if (!ALLOWED_LEADING_TOKENS.has(first)) {
    throw new SqlValidationError(
      `Only read-only SELECT, WITH, or EXPLAIN queries are allowed (got ${first})`,
    );
  }

  for (const token of tokens) {
    if (FORBIDDEN_KEYWORDS.has(token)) {
      throw new SqlValidationError(
        `Keyword "${token}" is not allowed in read-only queries`,
      );
    }
  }

  return sql;
}
