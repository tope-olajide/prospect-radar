import { evaluateProductionReadiness } from "../src/modules/operations/production-readiness";

function main() {
  if (process.argv.includes("--help")) {
    console.log(
      "Usage: npm run postgres:production-readiness\n" +
        "Validates production cutover environment variable names and safety gates.\n" +
        "Prints statuses only; never prints credential values.",
    );
    return;
  }
  const report = evaluateProductionReadiness(process.env);
  console.log(JSON.stringify(report, null, 2));
  if (!report.ready) process.exitCode = 1;
}

main();
