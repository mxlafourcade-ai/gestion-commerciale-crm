import { PrismaClient } from "@prisma/client";
import { construireApp } from "./app.js";

const prisma = new PrismaClient();
const app = construireApp(prisma);
const port = Number(process.env.PORT ?? 3000);
app.listen({ port, host: "0.0.0.0" }).catch((e) => {
  console.error(e);
  process.exit(1);
});
