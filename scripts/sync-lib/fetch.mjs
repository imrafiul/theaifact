// Paginated fetch of the Supabase REST tools table. Every page must succeed;
// any page failure fails the whole sync. Pagination is verified against the
// Content-Range total when the server sends one, so a truncated response
// can never pass as complete.

export class SyncError extends Error {
  constructor(message, { status = null, code = null } = {}) {
    super(message);
    this.name = "SyncError";
    this.status = status;
    this.code = code;
  }
}

function parseContentRangeTotal(header) {
  // PostgREST returns Content-Range like "0-999/494" or "*/0" for empty.
  if (!header) return null;
  const m = /\/(\d+|\*)$/.exec(header.trim());
  if (!m || m[1] === "*") return null;
  return Number(m[1]);
}

async function fetchPage({ baseUrl, anonKey, limit, offset, timeoutMs, fetchImpl }) {
  const url = `${baseUrl}/rest/v1/tools?select=*&order=slug.asc&limit=${limit}&offset=${offset}`;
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
      throw new SyncError(
        `Fetch timed out after ${timeoutMs} ms at offset ${offset}. Check the network and try again.`
      );
    }
    throw new SyncError(`Could not reach Supabase at offset ${offset}: ${err.message}`);
  } finally {
    clearTimeout(timer);
  }

  let bodyText = "";
  try {
    bodyText = await res.text();
  } catch (err) {
    throw new SyncError(`Could not read the Supabase response at offset ${offset}: ${err.message}`);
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
    const hint =
      code === "42501"
        ? " This is the known permission error (Postgres 42501): the anon role has no SELECT grant on public.tools. It is fixed in Task 04, not here."
        : "";
    throw new SyncError(
      `Supabase returned HTTP ${res.status} at offset ${offset}: ${detail}.${hint}`,
      { status: res.status, code }
    );
  }

  let rows;
  try {
    rows = JSON.parse(bodyText);
  } catch {
    throw new SyncError(
      `Supabase returned malformed JSON at offset ${offset}: ${bodyText.slice(0, 200)}`
    );
  }
  if (!Array.isArray(rows)) {
    throw new SyncError(
      `Supabase returned a non-array response at offset ${offset}: ${bodyText.slice(0, 200)}`
    );
  }
  return { rows, total: parseContentRangeTotal(res.headers.get("content-range")) };
}

export async function fetchAllTools({ supabaseUrl, anonKey, pageSize, timeoutMs, fetchImpl = fetch }) {
  const baseUrl = supabaseUrl.replace(/\/$/, "");
  const all = [];
  let offset = 0;
  let expectedTotal = null;
  let pages = 0;
  for (;;) {
    const { rows, total } = await fetchPage({
      baseUrl,
      anonKey,
      limit: pageSize,
      offset,
      timeoutMs,
      fetchImpl,
    });
    pages += 1;
    if (total !== null) {
      if (expectedTotal === null) expectedTotal = total;
      else if (total !== expectedTotal) {
        throw new SyncError(
          `Content-Range total changed between pages (${expectedTotal} then ${total}). Refusing to trust a shifting response.`
        );
      }
    }
    if (rows.length > pageSize) {
      throw new SyncError(
        `Page at offset ${offset} returned ${rows.length} rows, more than the requested page size ${pageSize}.`
      );
    }
    all.push(...rows);
    if (all.length > 1000000) {
      throw new SyncError("Fetched over 1,000,000 rows; refusing to continue.");
    }
    if (rows.length < pageSize) break;
    offset += pageSize;
    if (pages > 100000) {
      throw new SyncError("Pagination did not terminate after 100,000 pages.");
    }
  }
  if (expectedTotal !== null && all.length !== expectedTotal) {
    throw new SyncError(
      `Pagination incomplete: fetched ${all.length} rows but Content-Range says ${expectedTotal}.`
    );
  }
  return { rows: all, total: expectedTotal, pages };
}
