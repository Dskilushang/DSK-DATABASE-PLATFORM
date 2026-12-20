import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import nodemailer, { Transporter } from "nodemailer";

@Injectable()
export class AccountMailer {
  private readonly logger = new Logger(AccountMailer.name);
  private readonly transporter: Transporter | null;
  private readonly fromAddress: string | undefined;

  constructor(private readonly config: ConfigService) {
    const smtpUrl = config.get<string>("AUTH_SMTP_URL");
    this.fromAddress = config.get<string>("AUTH_EMAIL_FROM");
    if (smtpUrl && this.fromAddress) {
      const requireTLS = smtpUrl.startsWith("smtp:");
      this.transporter = nodemailer.createTransport(smtpUrl, { requireTLS });
    } else {
      this.transporter = null;
    }
  }

  get isConfigured(): boolean {
    return this.transporter !== null && this.fromAddress !== undefined;
  }

  async sendEmailVerification(email: string, token: string): Promise<void> {
    await this.send(
      email,
      "Verify your DSK account",
      `Use this one-time code to verify your DSK account and confirm the password you chose:\n\n${token}\n\nIt expires in 30 minutes. If you did not request this account, ignore this message.`,
    );
  }

  async sendPasswordRecovery(email: string, token: string): Promise<void> {
    await this.send(
      email,
      "Reset your DSK password",
      `Use this one-time code to reset your DSK password:\n\n${token}\n\nIt expires in 30 minutes. If you did not request a password reset, ignore this message.`,
    );
  }

  private async send(to: string, subject: string, text: string): Promise<void> {
    if (!this.transporter || !this.fromAddress) {
      throw new ServiceUnavailableException(
        "Native account email delivery is not configured",
      );
    }

    try {
      await this.transporter.sendMail({
        from: this.fromAddress,
        to,
        subject,
        text,
        disableFileAccess: true,
        disableUrlAccess: true,
      });
    } catch {
      this.logger.error("Native account email delivery failed");
      throw new ServiceUnavailableException(
        "Native account email delivery is temporarily unavailable",
      );
    }
  }
}
