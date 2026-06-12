// Cria ou atualiza um usuario do app.
// Uso: npx tsx scripts/create-user.ts email@dominio.com "senha" "Nome opcional"
import { hashPassword } from "../lib/auth";
import { prisma } from "../lib/prisma";

async function main() {
  const [email, password, name] = process.argv.slice(2);
  if (!email || !password) {
    console.error('Uso: npx tsx scripts/create-user.ts email@dominio.com "senha" "Nome opcional"');
    process.exit(1);
  }
  const normalized = email.trim().toLowerCase();
  const user = await prisma.user.upsert({
    where: { email: normalized },
    create: { email: normalized, name: name || null, passwordHash: hashPassword(password) },
    update: { name: name || undefined, passwordHash: hashPassword(password) }
  });
  console.log(`Usuario pronto: ${user.email}`);
}

main().finally(() => prisma.$disconnect());
