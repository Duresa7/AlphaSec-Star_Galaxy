// Reads emails captured by the local stack's Mailpit (https://mailpit.axllent.org/docs/api-v1/).
export interface MailpitMessage {
  ID: string;
  Subject: string;
  HTML: string;
  Text: string;
}

const mailpitUrl = () => process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324';

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(`${mailpitUrl()}${path}`);
  if (!response.ok) throw new Error(`Mailpit ${path} returned ${response.status}`);
  return (await response.json()) as T;
}

// Waits for the newest email sent to `address`.
export async function waitForEmailTo(address: string, timeoutMs = 10_000): Promise<MailpitMessage> {
  const query = encodeURIComponent(`to:"${address}"`);
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const { messages } = await getJson<{ messages: { ID: string }[] }>(
      `/api/v1/search?query=${query}&limit=1`,
    );
    if (messages.length > 0) return getJson<MailpitMessage>(`/api/v1/message/${messages[0].ID}`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(`No email to ${address} within ${timeoutMs}ms`);
}
