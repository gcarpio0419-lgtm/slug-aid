import { Router, raw, Request, Response } from "express";
import * as crypto from "node:crypto";

const router = Router();

//slack's signature - v0:timestamp:rawRequestBody
//v0 - Slack's signature version
//timestamp - original request timestamp header
//rawRequestBody - original, unparsed request body

const signingSecret = process.env.SLACK_SIGNING_SECRET;

router.post(
    "/interactions",
    raw({
        type: "application/x-www-form-urlencoded",
    }),
    (req: Request, res: Response) => {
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

        const actionId = interaction?.actions?.[0]?.action_id;
        const requestId = interaction?.actions?.[0]?.value;
        const userId = interaction?.user?.id;

        if (!actionId || !requestId || !userId) {
            res.sendStatus(400);
            return;
        }

        if (actionId === "mark_as_ordered") {
            console.log("Reorder request acknowledged");
            res.sendStatus(200);
            return;
        }

        res.sendStatus(200);
        return;
    }
);

export default router;
