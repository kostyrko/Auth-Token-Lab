import { startFixtures } from "../tests/fixtures/server.ts";

const app = await startFixtures(({ variant, step }) => console.log(variant, step));
const { O1, O2, O3 } = app.origins;
console.log(`Fixture A   ${O1}/a
Fixture B   ${O1}/b
O2          ${O2}
O3 (limit)  ${O3}
Press Ctrl+C to stop.`);

process.once("SIGINT", app.close);
process.once("SIGTERM", app.close);
