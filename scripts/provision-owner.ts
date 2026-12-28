import { provisionOwner } from "@/lib/seed";

async function main() {
  const result = await provisionOwner();
  console.log(`Owner provisioned: ${result.created ? "created" : "already exists"}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
