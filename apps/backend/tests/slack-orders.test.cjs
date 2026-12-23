// From apps/backend, build first, then run with a local Firestore emulator:
// FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node --test tests/slack-orders.test.cjs
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createHmac, randomUUID } = require("node:crypto");
const { once } = require("node:events");
const express = require("express");
const { Firestore, Timestamp } = require("firebase-admin/firestore");

const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!/^127\.0\.0\.1:\d+$/.test(host ?? "")) {
    throw new Error("Set FIRESTORE_EMULATOR_HOST to a local 127.0.0.1:port emulator.");
}
const db = new Firestore({ projectId: "demo-pantry-order", host, ssl: false });
const requests = db.collection("reorderRequests");
const secret = randomUUID();
process.env.SLACK_SIGNING_SECRET = secret;
process.env.SLACK_BOT_TOKEN = "fixture";
const createSlackRouter = require("../dist/routes/slack").default;
const post = global.fetch;
const pending = {
    location: "redwood-free-market",
    itemId: "rice",
    orderStatus: "pending",
    slackChannelId: "CSTAFF",
    slackMessageTs: "1234567890.123456",
};
let server;
const tasks = [];
let releaseLookup;
before(async () => {
    const app = express();
    app.use("/slack", createSlackRouter(db, {
        "redwood-free-market": ["first@example.com", "second@example.com"],
        "other-pantry": ["other@example.com"],
    }, task => tasks.push(task)));
    // Keep the actual HTTP handler and transaction. Only Slack's users.info is simulated.
    global.fetch = async (url) => {
        const id = new URL(url).searchParams.get("user");
        if (id === "USLOW") await new Promise(resolve => { releaseLookup = resolve; });
        const email = { USLOW: "first@example.com", U1: "First@example.com", U2: "second@example.com", U3: "other@example.com" }[id];
        if (id === "UERROR") return Response.json({ ok: false, error: "user_not_found" });
        if (id === "UWRONG") {
            return Response.json({ ok: true, user: { id: "U1", profile: { email: "first@example.com" } } });
        }
        return Response.json({ ok: true, user: { id, profile: { email } } });
    };
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
});
after(async () => {
    global.fetch = post;
    server?.close();
    await db.terminate();
});

async function postClick(id, user = "U1", overrides = {}, validSignature = true) {
    const payload = {
        type: "block_actions",
        user: { id: user },
        channel: { id: pending.slackChannelId },
        message: { ts: pending.slackMessageTs },
        actions: [{ action_id: "mark_as_ordered", value: id }],
        ...overrides,
    };
    const body = new URLSearchParams({ payload: JSON.stringify(payload) }).toString();
    const ts = Math.floor(Date.now() / 1000);
    const signature = createHmac("sha256", secret).update(`v0:${ts}:${body}`).digest("hex");
    const response = await post(`http://127.0.0.1:${server.address().port}/slack/interactions`, {
        method: "POST",
        headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "X-Slack-Request-Timestamp": String(ts),
            "X-Slack-Signature": validSignature ? "v0=" + signature : "invalid",
        },
        body,
    });
    await response.text();
    return response.status;
}

async function click(...args) {
    const status = await postClick(...args);
    await Promise.all(tasks.splice(0));
    return status;
}

test("acknowledges a valid click while Slack user lookup is still pending", async () => {
    const ref = await requests.add(pending);
    let timer;
    const request = postClick(ref.id, "USLOW");
    try {
        const response = await Promise.race([
            request,
            new Promise(resolve => { timer = setTimeout(() => resolve("timeout"), 3000); }),
        ]);
        assert.equal(response, 200);
        assert.equal((await ref.get()).get("orderStatus"), "pending");
    } finally {
        clearTimeout(timer);
        releaseLookup?.();
        await request;
        await Promise.all(tasks.splice(0));
    }
    assert.equal((await ref.get()).get("orderedBy"), "USLOW");
});

test("two authorized clicks record one winner and replays preserve the original audit fields", async () => {
    const ref = await requests.add(pending);
    assert.deepEqual(await Promise.all([click(ref.id), click(ref.id, "U2")]), [200, 200]);
    const saved = (await ref.get()).data();
    assert.equal(saved.orderStatus, "ordered");
    assert.ok(["U1", "U2"].includes(saved.orderedBy));
    assert.ok(saved.orderedAt instanceof Timestamp);
    assert.equal(saved.itemId, pending.itemId);
    await click(ref.id, saved.orderedBy === "U1" ? "U2" : "U1");
    assert.deepEqual((await ref.get()).data(), saved);
});

test("an invalid signature, unknown email, or staff from another facility cannot order", async () => {
    const ref = await requests.add(pending);
    assert.equal(await click(ref.id, "U1", {}, false), 401);
    assert.equal(await click(ref.id, "U3"), 200);
    assert.equal(await click(ref.id, "UMISSING"), 200);
    assert.equal(await click(ref.id, "UERROR"), 200);
    assert.equal(await click(ref.id, "UWRONG"), 200);
    assert.deepEqual((await ref.get()).data(), pending);
});

test("a stale message, different channel, or unrelated action cannot order", async () => {
    const ref = await requests.add(pending);
    await click(ref.id, "U1", { message: { ts: "1.0" } });
    await click(ref.id, "U1", { channel: { id: "COTHER" } });
    await click(ref.id, "U1", { actions: [{ action_id: "other", value: ref.id }] });
    assert.deepEqual((await ref.get()).data(), pending);
});

test("a missing request stays missing and a resolved one stays resolved", async () => {
    const ref = requests.doc();
    await click(ref.id);
    assert.equal((await ref.get()).exists, false);
    const resolved = { ...pending, orderStatus: "resolved" };
    await ref.set(resolved);
    await click(ref.id);
    assert.deepEqual((await ref.get()).data(), resolved);
});

test("the stored facility controls access even if the payload names a different pantry", async () => {
    const other = { ...pending, location: "other-pantry" };
    const ref = await requests.add(other);
    await click(ref.id, "U1", { location: pending.location });
    assert.deepEqual((await ref.get()).data(), other);
    await click(ref.id, "U3");
    assert.equal((await ref.get()).get("orderedBy"), "U3");
});

test("a button cannot target a nested Firestore path", async () => {
    const parent = requests.doc();
    const child = await parent.collection("private").add(pending);
    assert.equal(await click(parent.id + "/private/" + child.id), 400);
    assert.deepEqual((await child.get()).data(), pending);
});
