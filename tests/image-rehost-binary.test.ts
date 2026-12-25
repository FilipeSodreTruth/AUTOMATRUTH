import sharp from "sharp";
import { expect, test, vi } from "vitest";
import { safeFetch } from "@/lib/safe-fetch";
import { fetchImageBytes } from "@/lib/image-rehost";

vi.mock("@/lib/safe-fetch", () => ({ safeFetch: vi.fn() }));
const url = "https://drive.google.com/uc?export=download&id=ABC123456789";
function binary(body: BodyInit) {
  vi.mocked(safeFetch).mockResolvedValueOnce(new Response(body, {
    headers: { "Content-Type": "application/octet-stream; charset=binary" }
  }));
}
test.each(["png", "jpeg", "webp", "gif"] as const)("reconhece %s em um download binário", async (format) => {
  const bytes = await sharp({ create: { width: 5, height: 3, channels: 3, background: "red" } }).toFormat(format).toBuffer();
  binary(new Uint8Array(bytes));
  const result = await fetchImageBytes(url);
  expect(result).toMatchObject({ contentType: "image/" + format, ext: format === "jpeg" ? "jpg" : format });
  expect(result?.bytes).toEqual(new Uint8Array(bytes));
});
test.each(["<html>Login</html>", "<svg xmlns='http://www.w3.org/2000/svg' width='10' height='10'/>", "GIF89a", ""])("recusa conteúdo não fotográfico ou truncado (%s)", async (body) => {
  binary(body);
  expect(await fetchImageBytes(url)).toBeNull();
});
