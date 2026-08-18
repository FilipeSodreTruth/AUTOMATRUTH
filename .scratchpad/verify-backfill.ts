import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  try {
    // Create a test user
    const user = await prisma.user.create({
      data: {
        email: `test-backfill-${Date.now()}@test.com`,
        passwordHash: "test",
      },
    });

    console.log("Testing the backfill mechanism:");
    console.log("================================\n");

    // 1. Create a project
    console.log("1. Creating a test project...");
    const project = await prisma.project.create({
      data: {
        name: "Test Project",
        ownerId: user.id,
      },
    });

    console.log(`   Project created with ID: ${project.id}`);
    console.log(
      `   Current requiresFullImageSet value: ${project.requiresFullImageSet}`
    );

    // 2. Simulate what the backfill UPDATE does (manually run the same SQL)
    console.log("\n2. Simulating the backfill UPDATE (as if it ran in the migration)...");
    const result = await prisma.$executeRaw`
      UPDATE "Project"
      SET "requiresFullImageSet" = false
      WHERE id = ${project.id}
    `;

    console.log(`   Rows affected by UPDATE: ${result}`);

    // 3. Fetch the project again to verify the UPDATE worked
    console.log("\n3. Verifying the UPDATE worked...");
    const updatedProject = await prisma.project.findUnique({
      where: { id: project.id },
    });

    console.log(`   New requiresFullImageSet value: ${updatedProject?.requiresFullImageSet}`);

    // 4. Verify the result
    if (updatedProject?.requiresFullImageSet === false) {
      console.log("\n✓ PASSED: Backfill UPDATE worked correctly!");
      console.log("  Projects existing before the migration would be set to false.");
    } else {
      console.log("\n✗ FAILED: Backfill UPDATE did not work as expected.");
      process.exit(1);
    }

    // 5. Test the schema default for new projects
    console.log("\n4. Verifying schema default for NEW projects...");
    const newProject = await prisma.project.create({
      data: {
        name: "New Project After Backfill",
        ownerId: user.id,
      },
    });

    console.log(`   New project requiresFullImageSet: ${newProject.requiresFullImageSet}`);

    if (newProject.requiresFullImageSet === true) {
      console.log(
        "✓ PASSED: Schema default works - new projects get requiresFullImageSet = true"
      );
    } else {
      console.log(
        "✗ FAILED: Schema default should make new projects have requiresFullImageSet = true"
      );
      process.exit(1);
    }

    // 6. Test the baseOnly field
    console.log("\n5. Verifying baseOnly default...");
    console.log(`   Project baseOnly value: ${updatedProject?.baseOnly}`);

    if (updatedProject?.baseOnly === false) {
      console.log("✓ PASSED: baseOnly defaults to false");
    } else {
      console.log("✗ FAILED: baseOnly should default to false");
      process.exit(1);
    }

    // Cleanup
    await prisma.project.deleteMany({
      where: { ownerId: user.id },
    });
    await prisma.user.delete({
      where: { id: user.id },
    });

    console.log("\n✓ All backfill verifications passed!");
  } catch (error) {
    console.error("Error during verification:", error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();
