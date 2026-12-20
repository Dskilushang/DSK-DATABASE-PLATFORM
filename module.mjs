// @ts-check
import { appRoot } from "@prisma/composer";
import { rawPostgres } from "@prisma/composer-prisma-cloud";
import apiService from "./apps/api/service.mjs";
import consoleService from "./apps/console/service.mjs";

export default appRoot("noisy-charcoal-alpaca", ({ provision }) => {
  const db = provision(rawPostgres({ name: "db" }));
  const api = provision(apiService, { deps: { db } });
  provision(consoleService, { deps: { api: api.http } });
});
