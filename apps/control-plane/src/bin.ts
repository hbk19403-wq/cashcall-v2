import { createOpsHttpServer } from "./server.js";

const port = Number(process.env["OPS_PORT"] ?? 3001);
const host = process.env["OPS_HOST"] ?? "127.0.0.1";

const server = createOpsHttpServer();
server.listen(port, host, () => {
  console.log(`CashCall v2 Control Plane Ops listening on http://${host}:${port}`);
});
