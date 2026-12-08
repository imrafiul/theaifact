// Paginated fetch of one Supabase REST table, generalized from the proven
// sync-lib/fetch.mjs pattern. Every page must succeed and the Content-Range
// total must agree across pages; any failure fails the whole export.
// The caller decides which tables are required and which are expected to be
// denied (private tables return 42501 for the anon key by design).

export class BackupError extends Error {
  constructor(message, { status = null, code = null, table = null } = {}) {
    super(message);
    this.name = "BackupError";
    this.status = status;
    this.code = code;
    this.table = table;
  }
}

function parseContentRangeTotal(header) {
  // PostgREST returns Content-Range like "0-999/494" or "*/0" for empty.
  if (!header) return null;
  const m = /\/(\d+|\*)$/.exec(header.trim());
  if (!m || m[1] === "*") return null;
  return Number(m[1]);
}

async function fetchPage({ baseUrl, anonKey, table, order, limit, offset, timeoutMs, fetchImpl }) {
  const url =
    `${baseUrl}/rest/v1/${table}?select=*&order=${encodeURIComponent(order)}` +
    `&limit=${limit}&offset=${offset}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetchImpl(url, {
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        Accept: "application/json",
      },
      signal: controller.signal,
    });
  } catch (err) {
    if (err && err.name === "AbortError") {
      throw new BackupError(
        `Fetch of table ${table} timed out after ${timeoutMs} ms at offset ${offset}. Check the network and try again.`,
        { table }
      );
    }
    throw new BackupError(
      `Could not reach Supabase while fetching table ${table} at offset ${offset}: ${err.message}`,
      { table }
    );
  } finally {
    clearTimeout(timer);
  }

  let bodyText = "";
  try {
    bodyText = await res.text();
  } catch (err) {
    throw new BackupError(
      `Could not read the Supabase response for table ${table} at offset ${offset}: ${err.message}`,
      { table }
    );
  }

  if (!res.ok) {
    let detail = bodyText.slice(0, 300);
    let code = null;
    try {
      const parsed = JSON.parse(bodyText);
      if (parsed && typeof parsed === "object") {
        if (typeof parsed.code === "string") code = parsed.code;
        if (typeof parsed.message === "string") detail = parsed.message;
      }
    } catch {
      // Keep the raw body excerpt as the detail.
    }
    throw new BackupError(
      `Supabase returned HTTP ${res.status} for table ${table} at offset ${offset}: ${detail}${code ? ` (code ${code})` : ""}`,
      { status: res.status, code, table }
    );
  }

  let rows;
  try {
    rows = JSON.parse(bodyText);
  } catch {
    throw new BackupError(
      `Supabase returned malformed JSON for table ${table} at offset ${offset}: ${bodyText.slice(0, 200)}`,
      { table }
    );
  }
  if (!Array.isArray(rows)) {
    throw new BackupError(
      `Supabase returned a non-array response for table ${table} at offset ${offset}: ${bodyText.slice(0, 200)}`,
      { table }
    );
  }
  return { rows, total: parseContentRangeTotal(res.headers.get("content-range")) };
}

export async function fetchTable({
  supabaseUrl,
  anonKey,
  table,
  order = "slug.asc",
  pageSize = 1000,
  timeoutMs = 30000,
  fetchImpl = fetch,
}) {
  const baseUrl = supabaseUrl.replace(/\/$/, "");
  const all = [];
  let offset = 0;
  let expectedTotal = null;
  let pages = 0;
  for (;;) {
    const { rows, total } = await fetchPage({
      baseUrl,
      anonKey,
      table,
      order,
      limit: pageSize,
      offset,
      timeoutMs,
      fetchImpl,
    });
    pages += 1;
    if (total !== null) {
      if (expectedTotal === null) expectedTotal = total;
      else if (total !== expectedTotal) {
        throw new BackupError(
          `Content-Range total for table ${table} changed between pages (${expectedTotal} then ${total}). Refusing to trust a shifting response.`,
          { table }
        );
      }
    }
    if (rows.length > pageSize) {
      throw new BackupError(
        `Page of table ${table} at offset ${offset} returned ${rows.length} rows, more than the requested page size ${pageSize}.`,
        { table }
      );
    }
    all.push(...rows);
    if (all.length > 1000000) {
      throw new BackupError(`Fetched over 1,000,000 rows from table ${table}; refusing to continue.`, { table });
    }
    if (rows.length < pageSize) break;
    offset += pageSize;
    if (pages > 100000) {
      throw new BackupError(`Pagination of table ${table} did not terminate after 100,000 pages.`, { table });
    }
  }
  if (expectedTotal !== null && all.length !== expectedTotal) {
    throw new BackupError(
      `Pagination incomplete for table ${table}: fetched ${all.length} rows but Content-Range says ${expectedTotal}.`,
      { table }
    );
  }
  return { rows: all, total: expectedTotal, pages };
}
