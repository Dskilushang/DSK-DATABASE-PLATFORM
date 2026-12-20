import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { AccountMailer } from "./account-mailer";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { DskAuthGuard } from "./dsk-auth.guard";
import { NativeAuthService } from "./native-auth.service";
import { PasswordHasher } from "./password-hasher";
import { SupabaseAuthClient } from "./supabase-auth.client";
import { SupabaseAuthGuard } from "./supabase-auth.guard";

@Module({
  imports: [DatabaseModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    NativeAuthService,
    PasswordHasher,
    AccountMailer,
    SupabaseAuthClient,
    DskAuthGuard,
    SupabaseAuthGuard,
  ],
  exports: [
    AuthService,
    NativeAuthService,
    PasswordHasher,
    AccountMailer,
    SupabaseAuthClient,
    DskAuthGuard,
    SupabaseAuthGuard,
  ],
})
export class AuthModule {}
