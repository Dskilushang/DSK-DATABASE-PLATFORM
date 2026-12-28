import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

interface SendlibertyResponse {
  success?: boolean;
  messageId?: string;
}

@Injectable()
export class AccountMailer {
  private readonly logger = new Logger(AccountMailer.name);
  private readonly apiKey: string | undefined;
  private readonly fromAddress: string | undefined;

  constructor(private readonly config: ConfigService) {
    this.apiKey = config.get<string>("SL_API_KEY");
    this.fromAddress = config.get<string>("SL_FROM");
  }

  get isConfigured(): boolean {
    return Boolean(this.apiKey && this.fromAddress);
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
    if (!this.apiKey || !this.fromAddress) {
      throw new ServiceUnavailableException(
        "Native account email delivery is not configured",
      );
    }

    const html = `<p>${this.escapeHtml(text).replace(/\n/g, "<br>")}</p>`;
    try {
      const response = await fetch("https://sendliberty.com/api/send", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: this.fromAddress,
          to,
          subject,
          html,
          text,
        }),
        signal: AbortSignal.timeout(10_000),
      });

      if (!response.ok) {
        this.logger.error(
          `Sendliberty email delivery failed with HTTP ${response.status}`,
        );
        throw new ServiceUnavailableException(
          "Native account email delivery is temporarily unavailable",
        );
      }

      const result = (await response.json()) as SendlibertyResponse;
      if (result.success !== true) {
        this.logger.error("Sendliberty returned an unsuccessful email response");
        throw new ServiceUnavailableException(
          "Native account email delivery is temporarily unavailable",
        );
      }
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      this.logger.error("Sendliberty email request failed");
      throw new ServiceUnavailableException(
        "Native account email delivery is temporarily unavailable",
      );
    }
  }

  private escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (character) => {
      const entities: Record<string, string> = {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      };
      return entities[character] ?? character;
    });
  }
}
