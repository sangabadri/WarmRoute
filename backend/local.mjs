import { createServer } from "node:http";
import { handle } from "./index.mjs";
const server = createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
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
