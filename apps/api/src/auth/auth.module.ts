import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { SupabaseAuthClient } from "./supabase-auth.client";
import { SupabaseAuthGuard } from "./supabase-auth.guard";

@Module({
  imports: [DatabaseModule],
  controllers: [AuthController],
  providers: [AuthService, SupabaseAuthClient, SupabaseAuthGuard],
  exports: [AuthService, SupabaseAuthClient, SupabaseAuthGuard],
})
export class AuthModule {}
