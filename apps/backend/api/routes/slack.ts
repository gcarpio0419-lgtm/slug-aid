import { Router, raw, Request, Response } from "express";
import { waitUntil } from "@vercel/functions";
import type { Firestore } from "firebase-admin/firestore";
import * as crypto from "node:crypto";
import { getSlackUserInfo } from "../services/slack";
import { markRequestOrdered } from "../services/reorders";

const signingSecret = process.env.SLACK_SIGNING_SECRET;

export default function createSlackRouter(
    db: Firestore,
    allowedEmails: Record<string, string[]>,
    runInBackground: (work: Promise<void>) => void = waitUntil,
) {
    const router = Router();
    const parseBody = raw({ type: "application/x-www-form-urlencoded" });

    router.post("/interactions", parseBody, (req: Request, res: Response) => {
        if (!signingSecret) {
            res.sendStatus(500);
            return;
        }
        const timestamp = req.get("X-Slack-Request-Timestamp");
        const signature = req.get("X-Slack-Signature");
        if (!timestamp || !signature) {
            res.sendStatus(401);
            return;
        }
        const currentTime = Math.floor(Date.now() / 1000);
        const slackTime = Number(timestamp);
        const difference = Math.abs(currentTime - slackTime);

        if (difference > 300 || !Number.isFinite(slackTime)) {
            res.sendStatus(401);
            return;
        }
        if (!Buffer.isBuffer(req.body)) {
            res.sendStatus(400);
            return;
        }
        const rawBody = req.body.toString("utf8");
        const signatureBaseString = `v0:${timestamp}:${rawBody}`;
        const digest = crypto
            .createHmac("sha256", signingSecret)
            .update(signatureBaseString)
            .digest(`hex`);
        const expectedSignature = `v0=${digest}`;
        const receivedBuffer = Buffer.from(signature);
        const expectedBuffer = Buffer.from(expectedSignature);

        if (receivedBuffer.length !== expectedBuffer.length) {
            res.sendStatus(401);
            return;
        }
        if (!crypto.timingSafeEqual(receivedBuffer,expectedBuffer)) {
            res.sendStatus(401);
            return;
        }
        const params = new URLSearchParams(rawBody);
        const payload = params.get("payload");
        if (!payload) {
            res.sendStatus(400);
            return;
        }

        let interaction;
        try {
            interaction = JSON.parse(payload);
        } catch (error) {
            console.error("Error when parsing");

            res.status(400).json({
                error: "Failed to parse.",
            });
            return;
        }

        const action = interaction?.actions?.[0];
        const requestId = action?.value;
        const userId = interaction?.user?.id;
        if (!action?.action_id || !requestId || !userId) {
            res.sendStatus(400);
            return;
        }
        if (action.action_id !== "mark_as_ordered") {
            res.sendStatus(200);
            return;
        }

        const channelId = interaction.channel?.id;
        const messageTs = interaction.message?.ts;
        if (
            interaction.type !== "block_actions" ||
            typeof requestId !== "string" || requestId.includes("/") ||
            typeof userId !== "string" ||
            typeof channelId !== "string" || !channelId ||
            typeof messageTs !== "string" || !messageTs
        ) {
            res.sendStatus(400);
            return;
        }

        // Slack needs an immediate acknowledgment. Vercel keeps the lookup and
        // transaction alive after the HTTP response has been sent.
        async function processOrder() {
            try {
                const email = await getSlackUserInfo(userId);
                const result = await markRequestOrdered(db, allowedEmails, {
                    requestId, channelId, messageTs, userId, email,
                });
                console.log("Slack reorder result", result);
            } catch {
                console.error("Slack reorder could not be processed.");
            }
        }

        runInBackground(processOrder());
        res.sendStatus(200);
    });
    return router;
}
