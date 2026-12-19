import { createServer } from "node:http";
import { CONSTRAINTS } from "./core.mjs";
import { handle } from "./index.mjs";

const server = createServer(async (req, res) => {
  const chunks = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    totalBytes += chunk.length;
    if (totalBytes > CONSTRAINTS.maxBodyBytes) {
      res.writeHead(413, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "Request body too large" }));
      req.destroy();
      return;
    }
    chunks.push(chunk);
  }

  const body = Buffer.concat(chunks).toString("utf8");
  const result = await handle({
    rawPath: req.url,
    requestContext: { http: { method: req.method } },
    headers: req.headers,
    body,
  });
  res.writeHead(result.statusCode, result.headers);
  res.end(result.body);
});

const port = Number(process.env.PORT || 3000);
server.listen(port, () => {
  const address = server.address();
  console.log(`WarmRoute API listening at http://127.0.0.1:${address.port}`);
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(
      `Port ${port} is already in use. Stop its server or set PORT to another port.`,
    );
    process.exitCode = 1;
    return;
  }

  throw error;
});
