import { FieldValue, type Firestore } from "firebase-admin/firestore";

type OrderClick = {
    requestId: string;
    channelId: string;
    messageTs: string;
    userId: string;
    email: string;
};

export async function markRequestOrdered(
    db: Firestore,
    allowedEmails: Record<string, string[]>,
    click: OrderClick,
) {
    const ref = db.collection("reorderRequests").doc(click.requestId);

    // Firestore can retry this callback. Keep Slack calls outside the transaction.
    return db.runTransaction(async (transaction) => {
        const request = (await transaction.get(ref)).data();
        if (!request) return "missing";
        if (request.slackChannelId !== click.channelId || request.slackMessageTs !== click.messageTs) {
            return "wrong_message";
        }

        // Only the stored request determines which facility can authorize the click.
        const location = request.location;
        const staff = typeof location === "string" ? allowedEmails[location] : undefined;
        if (!Array.isArray(staff) || !staff.includes(click.email.toLowerCase())) {
            return "forbidden";
        }
        if (request.orderStatus !== "pending") return "not_pending";

        transaction.update(ref, {
            orderStatus: "ordered",
            orderedBy: click.userId,
            orderedAt: FieldValue.serverTimestamp(),
        });
        return "ordered";
    });
}
