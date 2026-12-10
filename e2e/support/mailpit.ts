// Reads emails captured by the local stack's Mailpit (https://mailpit.axllent.org/docs/api-v1/).
export interface MailpitMessage {
  Subject: string;
  HTML: string;
}

const EMAIL_TIMEOUT_MS = 10_000;

async function mailpit(path: string, method = 'GET'): Promise<Response> {
  const response = await fetch(`${process.env.MAILPIT_URL}${path}`, { method });
  if (!response.ok) throw new Error(`Mailpit ${method} ${path} returned ${response.status}`);
  return response;
}

export async function deleteAllEmails(): Promise<void> {
  await mailpit('/api/v1/messages', 'DELETE');
}

export async function waitForEmailTo(address: string): Promise<MailpitMessage> {
  const query = encodeURIComponent(`to:"${address}"`);
  const deadline = Date.now() + EMAIL_TIMEOUT_MS;

  while (Date.now() < deadline) {
    const search = await mailpit(`/api/v1/search?query=${query}&limit=1`);
    const { messages } = (await search.json()) as { messages: { ID: string }[] };
    if (messages.length > 0) {
      const message = await mailpit(`/api/v1/message/${messages[0].ID}`);
      return (await message.json()) as MailpitMessage;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(`No email to ${address} within ${EMAIL_TIMEOUT_MS}ms`);
}

export function firstLinkIn(message: MailpitMessage): string {
  const href = message.HTML.match(/href="([^"]+)"/)?.[1];
  if (!href) throw new Error(`No link in email "${message.Subject}"`);
  return href.replace(/&amp;/g, '&');
}
