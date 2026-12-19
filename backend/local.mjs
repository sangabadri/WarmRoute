import { createServer } from "node:http";
import { createNodeListener } from "./http.mjs";
import { handle } from "./index.mjs";

const server = createServer(createNodeListener(handle));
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
