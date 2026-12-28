import { ConfigService } from "@nestjs/config";
import { ServiceUnavailableException } from "@nestjs/common";
import { AccountMailer } from "./account-mailer";

describe("AccountMailer", () => {
  const originalFetch = global.fetch;
  let fetchMock: jest.Mock;

  function createMailer(values: Record<string, string | undefined>) {
    const config = {
      get: jest.fn((key: string) => values[key]),
    } as unknown as ConfigService;
    return new AccountMailer(config);
  }

  beforeEach(() => {
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it("sends HTML and plain-text email through the server-side Sendliberty API", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true, messageId: "message-123" }),
    });

    const mailer = createMailer({
      SL_API_KEY: "sl_test_key_1234567890",
      SL_FROM: "DSK Platform <sender@gmail.com>",
    });

    expect(mailer.isConfigured).toBe(true);
    await mailer.sendEmailVerification("user@example.com", "code<&>");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, request] = fetchMock.mock.calls[0];
    expect(url).toBe("https://sendliberty.com/api/send");
    expect(request.headers).toMatchObject({
      Authorization: "Bearer sl_test_key_1234567890",
      "Content-Type": "application/json",
    });
    const payload = JSON.parse(request.body as string);
    expect(payload).toMatchObject({
      from: "DSK Platform <sender@gmail.com>",
      to: "user@example.com",
      subject: "Verify your DSK account",
      text: expect.stringContaining("code<&>"),
      html: expect.stringContaining("code&lt;&amp;&gt;"),
    });
  });

  it("reports delivery as unavailable when Sendliberty returns a non-2xx response", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 401 });

    const mailer = createMailer({
      SL_API_KEY: "sl_test_key_1234567890",
      SL_FROM: "sender@gmail.com",
    });

    await expect(
      mailer.sendPasswordRecovery("user@example.com", "recovery-code"),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it("reports delivery as unavailable when the API rejects the message", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: false }),
    });

    const mailer = createMailer({
      SL_API_KEY: "sl_test_key_1234567890",
      SL_FROM: "sender@gmail.com",
    });

    await expect(
      mailer.sendPasswordRecovery("user@example.com", "recovery-code"),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it("does not claim to be configured when either credential is missing", () => {
    expect(createMailer({ SL_API_KEY: "sl_test_key_1234567890" }).isConfigured).toBe(false);
    expect(createMailer({ SL_FROM: "sender@gmail.com" }).isConfigured).toBe(false);
  });
});
