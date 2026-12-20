/**
 * Types for the Prisma Composer service declaration in ./service.mjs.
 * The declaration itself is plain ESM JavaScript; the app only reads
 * `port()` and the `rawPostgres` binding (`{ url }`) from `load()`.
 */
declare const service: {
  /** The port the platform reserved for this service. */
  port(): number;
  /** The service's wired dependencies. */
  load(): { db: { url: string } };
};

export default service;
