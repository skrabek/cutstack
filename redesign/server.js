/* Serves the redesign at http://127.0.0.1:4190/cutstack/, the way it would sit on a website.
   Run: node redesign/server.js     (needs only Node; PORT=1234 to change the port) */
const http = require("node:http"), fs = require("node:fs"), path = require("node:path");
const site = path.join(__dirname, "site"), base = "/cutstack/", port = Number(process.env.PORT || 4190);
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
http.createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (!url.startsWith(base)) { res.writeHead(302, { Location: base }); res.end(); return; }
  if (url === `${base}index.html`) { res.writeHead(301, { Location: base }); res.end(); return; } // as projects.skrabek.com does
  const file = path.join(site, url.slice(base.length) || "index.html");
  if (!file.startsWith(site + path.sep)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (error, data) => {
    if (error) { res.writeHead(404, { "Content-Type": "text/plain" }); res.end("Not found"); return; }
    res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
    res.end(data);
  });
}).listen(port, "127.0.0.1", () => console.log(`CutStack is running at http://127.0.0.1:${port}${base}  (Ctrl+C to stop)`));
