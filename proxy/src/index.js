const ASSET_NAME = /^[^/\\]+\.pdf$/i;
const PASSTHROUGH_HEADERS = ["Content-Length", "Content-Range", "Accept-Ranges", "ETag", "Last-Modified"];
const EXPOSED_HEADERS = "Accept-Ranges, Content-Length, Content-Range";

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin");
  const allowed = String(env.ALLOWED_ORIGINS || "")
    .split(",")
    .map(entry => entry.trim())
    .filter(Boolean);
  const headers = new Headers({ Vary: "Origin" });
  if (origin && allowed.includes(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Expose-Headers", EXPOSED_HEADERS);
  }
  return headers;
}

function assetNameFrom(url) {
  try {
    return decodeURIComponent(new URL(url).pathname.slice(1));
  } catch {
    return "";
  }
}

export default {
  async fetch(request, env) {
    const headers = corsHeaders(request, env);

    if (request.method === "OPTIONS") {
      headers.set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
      headers.set("Access-Control-Allow-Headers", "Range");
      headers.set("Access-Control-Max-Age", "86400");
      return new Response(null, { status: 204, headers });
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      headers.set("Allow", "GET, HEAD, OPTIONS");
      return new Response("Method not allowed", { status: 405, headers });
    }

    const name = assetNameFrom(request.url);
    if (!ASSET_NAME.test(name)) {
      return new Response("Not found", { status: 404, headers });
    }

    const upstreamHeaders = new Headers();
    const range = request.headers.get("Range");
    if (range) upstreamHeaders.set("Range", range);

    const upstream = await fetch(`${env.RELEASE_BASE}/${encodeURIComponent(name)}`, {
      method: request.method,
      headers: upstreamHeaders,
      redirect: "follow"
    });

    if (upstream.status !== 200 && upstream.status !== 206) {
      const status = upstream.status === 404 || upstream.status === 416 ? upstream.status : 502;
      return new Response(status === 404 ? "Not found" : "Upstream error", { status, headers });
    }

    for (const header of PASSTHROUGH_HEADERS) {
      const value = upstream.headers.get(header);
      if (value) headers.set(header, value);
    }
    headers.set("Content-Type", "application/pdf");
    headers.set("Cache-Control", "public, max-age=3600");
    return new Response(upstream.body, { status: upstream.status, headers });
  }
};
