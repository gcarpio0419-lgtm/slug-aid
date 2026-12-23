export async function getSlackUserInfo(userId: string): Promise<string> {
    const token = process.env.SLACK_BOT_TOKEN;
    if (!token) {
        throw new Error("Missing Slack bot token.");
    }

    const url = new URL("https://slack.com/api/users.info");
    url.searchParams.set("user", userId);
    const response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
        throw new Error("Slack user lookup failed.");
    }

    const data = await response.json();
    if (!data.ok || data.user?.id !== userId || data.user.deleted || data.user.is_bot) {
        throw new Error("Slack user is unavailable.");
    }

    const email = data.user.profile?.email;
    if (typeof email !== "string" || !email.trim()) {
        throw new Error("Slack user has no email address.");
    }
    return email.trim();
}
