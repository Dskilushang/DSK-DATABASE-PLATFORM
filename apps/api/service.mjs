// @ts-check
import node from "@prisma/composer/node";
import { rawHttpContract } from "@prisma/composer/http";
import { compute, rawPostgres } from "@prisma/composer-prisma-cloud";

export default compute({
  name: "api",
  deps: { db: rawPostgres() },
  build: node({
    module: import.meta.url,
    dir: "dist",
    entry: "main.js",
    dependencies: "external",
  }),
  expose: { http: rawHttpContract },
});
