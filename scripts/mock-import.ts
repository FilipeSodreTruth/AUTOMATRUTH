import { mockImportPayload } from "./mock-payload";

async function main() {
  const baseUrl = process.env.APP_BASE_URL ?? "http://localhost:3000";
  const response = await fetch(`${baseUrl}/api/n8n/products/import`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(mockImportPayload)
  });
  console.log(await response.text());
}

main();
