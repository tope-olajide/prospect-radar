import { seedOwnerForTests } from "@/lib/seed";

async function main() {
  await seedOwnerForTests();
  console.log("Test owner seeded");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
