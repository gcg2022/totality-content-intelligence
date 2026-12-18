/**
 * Alerts to Ber's own Telegram chat (approvals waiting, failures, reports).
 * Off unless TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set. Only ever sends to
 * that one chat: this is not a channel for messaging anyone else.
 */
export async function notify(text: string, fetchImpl: typeof fetch = fetch): Promise<"sent" | "disabled" | "failed"> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) {
    console.log(`[alert, Telegram off] ${text}`);
    return "disabled";
  }
  try {
    const res = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text: text.slice(0, 4000), disable_web_page_preview: true }),
    });
    return res.ok ? "sent" : "failed";
  } catch {
    return "failed";
  }
}
