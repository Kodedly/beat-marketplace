import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer, makeRequest, registerUser, createBeat } from "./helpers.js";

let app;
let request;
let alice; // producer
let bob; // producer
let carol; // buyer
let dave; // buyer

before(async () => {
  app = await startServer();
  request = makeRequest(app.baseUrl);
  alice = await registerUser(request, "alice", "producer");
  bob = await registerUser(request, "bob", "producer");
  carol = await registerUser(request, "carol", "buyer");
  dave = await registerUser(request, "dave", "buyer");
});

after(async () => {
  await app.close();
});

const checkout = (user, beatIds, extra = {}) =>
  request("/api/orders", {
    method: "POST",
    token: user?.token,
    body: { beatIds, ...extra },
  });

const myOrders = async (user) =>
  (await request("/api/orders", { token: user.token })).data.orders;

test("checkout requires a login", async () => {
  assert.equal((await checkout(null, [1])).status, 401);
});

test("the server calculates the total and ignores prices sent by the client", async () => {
  const a = await createBeat(request, alice, { title: "Beat A", priceKobo: 1500000 });
  const b = await createBeat(request, bob, { title: "Beat B", priceKobo: 500000 });

  // The client tries to cheat by sending its own total and price
  const res = await checkout(carol, [a.id, b.id], { totalKobo: 1, priceKobo: 1 });
  assert.equal(res.status, 201);
  assert.equal(res.data.order.totalKobo, 2000000);
  assert.deepEqual(
    res.data.order.items.map((item) => item.title),
    ["Beat A", "Beat B"]
  );
});

test("invalid carts are rejected with 400", async () => {
  const badCarts = [
    undefined,
    [],
    "5",
    [0],
    [-1],
    ["1"],
    [1.5],
    Array.from({ length: 21 }, (_, i) => i + 1),
    [2147483648],
  ];

  for (const beatIds of badCarts) {
    const res = await checkout(carol, beatIds);
    assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(beatIds)}`);
  }
});

test("a cart with an unknown beat is refused and creates no order", async () => {
  const real = await createBeat(request, alice);
  const ordersBefore = (await myOrders(dave)).length;

  const res = await checkout(dave, [real.id, 2000000000]);
  assert.equal(res.status, 404);
  assert.equal((await myOrders(dave)).length, ordersBefore);
});

test("producers can't buy their own beats", async () => {
  const own = await createBeat(request, alice);
  const other = await createBeat(request, bob);
  const ordersBefore = (await myOrders(alice)).length;

  assert.equal((await checkout(alice, [own.id])).status, 400);
  // One bad item cancels the whole cart
  assert.equal((await checkout(alice, [own.id, other.id])).status, 400);
  assert.equal((await myOrders(alice)).length, ordersBefore);
});

test("producers can buy other producers' beats", async () => {
  const beat = await createBeat(request, alice);
  assert.equal((await checkout(bob, [beat.id])).status, 201);
});

test("the same beat can't be bought twice", async () => {
  const beat = await createBeat(request, alice);
  const ordersBefore = (await myOrders(dave)).length;

  assert.equal((await checkout(dave, [beat.id])).status, 201);
  assert.equal((await checkout(dave, [beat.id])).status, 409);
  assert.equal((await myOrders(dave)).length, ordersBefore + 1);
});

test("duplicate ids in one cart are merged", async () => {
  const beat = await createBeat(request, alice, { priceKobo: 900000 });
  const res = await checkout(carol, [beat.id, beat.id]);
  assert.equal(res.status, 201);
  assert.equal(res.data.order.items.length, 1);
  assert.equal(res.data.order.totalKobo, 900000);
});

test("orders are private to the buyer", async () => {
  const beat = await createBeat(request, alice);
  const order = (await checkout(carol, [beat.id])).data.order;

  const mine = await myOrders(carol);
  assert.equal(mine[0].id, order.id); // newest first
  assert.ok(!(await myOrders(dave)).some((o) => o.id === order.id));

  assert.equal((await request(`/api/orders/${order.id}`, { token: carol.token })).status, 200);
  // Another user's order looks exactly like a missing one
  assert.equal((await request(`/api/orders/${order.id}`, { token: dave.token })).status, 404);
  assert.equal((await request("/api/orders/2000000000", { token: carol.token })).status, 404);
  assert.equal((await request(`/api/orders/${order.id}`)).status, 401);
  assert.equal((await request("/api/orders/abc", { token: carol.token })).status, 400);
});

test("producers see only their own sales", async () => {
  const beat = await createBeat(request, alice, { title: "Alice Sale", priceKobo: 700000 });
  assert.equal((await checkout(dave, [beat.id])).status, 201);

  const aliceSales = await request("/api/orders/sales", { token: alice.token });
  assert.equal(aliceSales.status, 200);
  const sale = aliceSales.data.sales.find((s) => s.title === "Alice Sale");
  assert.ok(sale);
  assert.equal(sale.buyerName, dave.username);
  assert.equal(sale.priceKobo, 700000);
  assert.ok(aliceSales.data.totalKobo >= 700000);

  // A different producer doesn't see it
  const bobSales = await request("/api/orders/sales", { token: bob.token });
  assert.ok(!bobSales.data.sales.some((s) => s.title === "Alice Sale"));

  // Buyers have no sales view, and anonymous users are turned away
  assert.equal((await request("/api/orders/sales", { token: carol.token })).status, 403);
  assert.equal((await request("/api/orders/sales")).status, 401);
});

test("past orders and sales survive when a beat is deleted", async () => {
  const doomed = await createBeat(request, alice, { title: "Soon Deleted", priceKobo: 300000 });
  const order = (await checkout(carol, [doomed.id])).data.order;

  const deleted = await request(`/api/beats/${doomed.id}`, { method: "DELETE", token: alice.token });
  assert.equal(deleted.status, 204);

  const fetched = await request(`/api/orders/${order.id}`, { token: carol.token });
  assert.equal(fetched.status, 200);
  assert.equal(fetched.data.order.items[0].title, "Soon Deleted");
  assert.equal(fetched.data.order.items[0].beatId, null);

  const sales = await request("/api/orders/sales", { token: alice.token });
  assert.ok(sales.data.sales.some((s) => s.title === "Soon Deleted"));
});

test("two simultaneous checkouts of the same beat: exactly one succeeds", async () => {
  const beat = await createBeat(request, alice, { title: "Race Beat" });

  const results = await Promise.all([checkout(carol, [beat.id]), checkout(carol, [beat.id])]);

  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
});