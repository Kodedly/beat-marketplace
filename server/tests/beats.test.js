import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer, makeRequest, uniqueName } from "./helpers.js";

let app;
let request;
let alice;
let bob;
let buyer;

const validBeat = (overrides = {}) => ({
  title: "Lagos Nights",
  genre: "Afrobeats",
  bpm: 102,
  priceKobo: 1500000,
  description: "Smooth Afrobeats instrumental",
  previewUrl: "https://example.com/preview.mp3",
  ...overrides,
});

async function register(prefix, role) {
  const username = uniqueName(prefix);
  const res = await request("/api/auth/register", {
    method: "POST",
    body: { username, password: "password123", role },
  });
  assert.equal(res.status, 201);
  return { username, token: res.data.token, id: res.data.user.id };
}

async function createBeat(user, overrides = {}) {
  const res = await request("/api/beats", {
    method: "POST",
    token: user.token,
    body: validBeat(overrides),
  });
  assert.equal(res.status, 201);
  return res.data.beat;
}

before(async () => {
  app = await startServer();
  request = makeRequest(app.baseUrl);
  alice = await register("alice", "producer");
  bob = await register("bob", "producer");
  buyer = await register("buyer", "buyer");
});

after(async () => {
  await app.close();
});

test("only producers can create beats, and the owner comes from the token", async () => {
  const anon = await request("/api/beats", { method: "POST", body: validBeat() });
  assert.equal(anon.status, 401);

  const asBuyer = await request("/api/beats", { method: "POST", token: buyer.token, body: validBeat() });
  assert.equal(asBuyer.status, 403);

  // Trying to create a beat "for" someone else is ignored
  const created = await request("/api/beats", {
    method: "POST",
    token: alice.token,
    body: validBeat({ producerId: bob.id }),
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.beat.producerId, alice.id);
  assert.equal(created.data.beat.producerName, alice.username);
});

test("invalid beats are rejected with 400", async () => {
  const badInputs = [
    { title: "" },
    { title: undefined },
    { genre: "" },
    { bpm: 10 },
    { bpm: 120.5 },
    { bpm: "120" },
    { priceKobo: -1 },
    { priceKobo: 99.99 },
    { previewUrl: "javascript:alert(1)" },
    { previewUrl: "not a url" },
  ];

  for (const override of badInputs) {
    const res = await request("/api/beats", {
      method: "POST",
      token: alice.token,
      body: validBeat(override),
    });
    assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(override)}`);
  }
});

test("malformed JSON gets a clean 400, not a crash", async () => {
  const res = await fetch(`${app.baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{ this is not json",
  });
  assert.equal(res.status, 400);
  const data = await res.json();
  assert.ok(data.message);
});

test("anyone can browse beats with filters, sorting, and pagination", async () => {
  const listGenre = uniqueName("list");
  await createBeat(alice, { genre: listGenre, title: "Lagos Nights", bpm: 102, priceKobo: 1500000 });
  await createBeat(alice, { genre: listGenre, title: "Island Vibes", bpm: 90, priceKobo: 1000000 });
  await createBeat(alice, { genre: listGenre, title: "Night Drive", bpm: 120, priceKobo: 2000000 });
  await createBeat(bob, { genre: listGenre, title: "Sunrise", bpm: 140, priceKobo: 500000 });

  // No token needed. Every request below is filtered to this run's unique genre.
  const list = (query = "") =>
    request(`/api/beats?genre=${encodeURIComponent(listGenre)}${query ? `&${query}` : ""}`);

  const all = await list();
  assert.equal(all.status, 200);
  assert.equal(all.data.total, 4);

  // Genre matching ignores letter case
  const upper = await request(`/api/beats?genre=${encodeURIComponent(listGenre.toUpperCase())}`);
  assert.equal(upper.data.total, 4);

  assert.equal((await list("minBpm=100&maxBpm=125")).data.total, 2);
  assert.equal((await list("maxPrice=1000000")).data.total, 2);
  assert.equal((await list("q=night")).data.total, 2);

  const page1 = await list("limit=3&page=1");
  const page2 = await list("limit=3&page=2");
  assert.equal(page1.data.beats.length, 3);
  assert.equal(page2.data.beats.length, 1);
  assert.equal(page1.data.totalPages, 2);

  const cheapestFirst = await list("sort=price_asc&limit=50");
  assert.deepEqual(
    cheapestFirst.data.beats.map((b) => b.priceKobo),
    [500000, 1000000, 1500000, 2000000]
  );

  // The page size is capped at 50
  assert.equal((await list("limit=1000")).data.limit, 50);

  // Bad input is refused, including attempts to smuggle SQL into sort
  assert.equal((await list(`sort=${encodeURIComponent("price_asc; DROP TABLE beats")}`)).status, 400);
  assert.equal((await list("minBpm=abc")).status, 400);
});

test("fetching a single beat", async () => {
  const beat = await createBeat(alice);

  const found = await request(`/api/beats/${beat.id}`);
  assert.equal(found.status, 200);
  assert.equal(found.data.beat.title, beat.title);

  assert.equal((await request("/api/beats/2000000000")).status, 404);
  assert.equal((await request("/api/beats/abc")).status, 400);
  assert.equal((await request("/api/beats/99999999999999")).status, 400);
});

test("producers can only edit or delete their own beats", async () => {
  const target = await createBeat(alice);
  const url = `/api/beats/${target.id}`;
  const attempt = validBeat({ title: "Hijacked" });

  // Not logged in, wrong role, wrong owner
  assert.equal((await request(url, { method: "PUT", body: attempt })).status, 401);
  assert.equal((await request(url, { method: "PUT", token: buyer.token, body: attempt })).status, 403);
  assert.equal((await request(url, { method: "PUT", token: bob.token, body: attempt })).status, 403);
  assert.equal((await request(url, { method: "DELETE", token: bob.token })).status, 403);

  // Nothing changed
  const unchanged = await request(url);
  assert.equal(unchanged.data.beat.title, target.title);

  // The owner can change it, but not with invalid data
  assert.equal(
    (await request(url, { method: "PUT", token: alice.token, body: validBeat({ bpm: 5 }) })).status,
    400
  );
  const edited = await request(url, {
    method: "PUT",
    token: alice.token,
    body: validBeat({ title: "Updated Title", priceKobo: 2500000 }),
  });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.beat.title, "Updated Title");
  assert.equal(edited.data.beat.priceKobo, 2500000);

  // A beat that doesn't exist is 404, not 403
  assert.equal(
    (await request("/api/beats/2000000000", { method: "PUT", token: alice.token, body: validBeat() })).status,
    404
  );

  // The owner can delete it, and then it's gone
  assert.equal((await request(url, { method: "DELETE", token: alice.token })).status, 204);
  assert.equal((await request(url)).status, 404);
  assert.equal((await request(url, { method: "DELETE", token: alice.token })).status, 404);
});

test("/mine returns only the producer's own beats", async () => {
  const bobBeat = await createBeat(bob);

  const mine = await request("/api/beats/mine", { token: alice.token });
  assert.equal(mine.status, 200);
  assert.ok(mine.data.beats.length > 0);
  assert.ok(mine.data.beats.every((b) => b.producerId === alice.id));
  assert.ok(!mine.data.beats.some((b) => b.id === bobBeat.id));
});