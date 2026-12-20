import { Injectable } from "@nestjs/common";
import { DskAuthGuard } from "./dsk-auth.guard";

/** @deprecated Use DskAuthGuard; it accepts native DSK sessions and optional Supabase identities. */
@Injectable()
export class SupabaseAuthGuard extends DskAuthGuard {}
