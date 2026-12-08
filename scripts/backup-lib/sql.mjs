// Minimal SQL statement splitter for the restore test.
// pglite (like the extended query protocol) rejects multiple commands in
// one prepared statement, so multi-statement files must be split and run
// one statement at a time. The splitter respects single quotes, double
// quotes, line and block comments, and dollar-quoted bodies ($$...$$,
// $tag$...$tag$), so a semicolon inside a string or a function body never
// splits a statement.

export function splitSqlStatements(sql) {
  const statements = [];
  let current = "";
  let i = 0;
  const n = sql.length;
  let state = "normal"; // normal | sq | dq | line | block | dollar
  let dollarTag = "";
  while (i < n) {
    const ch = sql[i];
    const next = i + 1 < n ? sql[i + 1] : "";
    if (state === "normal") {
      if (ch === "-" && next === "-") {
        state = "line";
        current += "--";
        i += 2;
        continue;
      }
      if (ch === "/" && next === "*") {
        state = "block";
        current += "/*";
        i += 2;
        continue;
      }
      if (ch === "'") {
        state = "sq";
        current += ch;
        i += 1;
        continue;
      }
      if (ch === '"') {
        state = "dq";
        current += ch;
        i += 1;
        continue;
      }
      if (ch === "$") {
        const m = /^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/.exec(sql.slice(i));
        if (m) {
          state = "dollar";
          dollarTag = m[0];
          current += dollarTag;
          i += dollarTag.length;
          continue;
        }
        current += ch;
        i += 1;
        continue;
      }
      if (ch === ";") {
        const s = current.trim();
        if (s) statements.push(s);
        current = "";
        i += 1;
        continue;
      }
      current += ch;
      i += 1;
      continue;
    }
    if (state === "line") {
      current += ch;
      if (ch === "\n") state = "normal";
      i += 1;
      continue;
    }
    if (state === "block") {
      current += ch;
      if (ch === "*" && next === "/") {
        current += "/";
        i += 2;
        state = "normal";
        continue;
      }
      i += 1;
      continue;
    }
    if (state === "sq") {
      current += ch;
      if (ch === "'") {
        if (next === "'") {
          current += "'";
          i += 2;
          continue;
        }
        state = "normal";
      }
      i += 1;
      continue;
    }
    if (state === "dq") {
      current += ch;
      if (ch === '"') {
        if (next === '"') {
          current += '"';
          i += 2;
          continue;
        }
        state = "normal";
      }
      i += 1;
      continue;
    }
    if (state === "dollar") {
      if (sql.startsWith(dollarTag, i)) {
        current += dollarTag;
        i += dollarTag.length;
        state = "normal";
        continue;
      }
      current += ch;
      i += 1;
      continue;
    }
  }
  const tail = current.trim();
  if (tail) statements.push(tail);
  return statements;
}

export async function execSql(db, sql) {
  for (const stmt of splitSqlStatements(sql)) {
    await db.query(stmt);
  }
}
