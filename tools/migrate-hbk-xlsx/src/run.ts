import { runFullHbkSixStoreMigration } from "./cli.js";

const report = runFullHbkSixStoreMigration();
console.log(
  JSON.stringify(
    report,
    (_k, v) => (typeof v === "bigint" ? v.toString() : v),
    2
  )
);
