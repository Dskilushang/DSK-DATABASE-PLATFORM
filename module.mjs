// @ts-check
import { appRoot } from "@prisma/composer";
import apiService from "./apps/api/service.mjs";
import consoleService from "./apps/console/service.mjs";

export default appRoot("noisy-charcoal-alpaca", ({ provision }) => {
  provision(apiService);
  provision(consoleService);
});
