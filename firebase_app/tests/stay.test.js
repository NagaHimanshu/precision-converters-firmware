// public/stay-math.js: nights (flexible / fixed check-in), shared rooms, prices and totals.
(function () {
  "use strict";

  var M = function () { return self.StayMath; };
  var d = function (y, m, day) { return new Date(y, m - 1, day); };
  var NOON = 720, ELEVEN = 660;
  var strict = { checkin: NOON, checkout: ELEVEN, flexible: false };
  var flexible = { checkin: NOON, checkout: ELEVEN, flexible: true };
  function stay(hotel, a, aMin, l, lMin) {
    return Object.assign({ arriveDay: a, arriveMin: aMin, leaveDay: l, leaveMin: lMin }, hotel);
  }

  test("amounts: plain, commas, rupee sign, Rs., decimals, nothing", function () {
    eq(M().amount("4500"), 4500);
    eq(M().amount("4,500"), 4500);
    eq(M().amount("₹1,71,000"), 171000);
    eq(M().amount("Rs. 4,500.50"), 4500.5);
    eq(M().amount(""), null);
    eq(M().amount("tbd"), null);
    eq(M().amount(undefined), null);
  });

  test("flexible: whole days between arrival and departure, rounded up", function () {
    // 31 Dec 6 AM -> 2 Jan 4 PM = 58 hours = 3 nights (the owner's example).
    eq(M().nights(stay(flexible, d(2026, 12, 31), 360, d(2027, 1, 2), 960)), { nights: 3, early: false, late: false });
    eq(M().nights(stay(flexible, d(2026, 12, 31), 600, d(2027, 1, 2), 600)).nights, 2, "exactly 48 hours");
    eq(M().nights(stay(flexible, d(2026, 12, 31), 600, d(2026, 12, 31), 900)).nights, 1, "a few hours = 1 night");
  });

  test("fixed times: early arrival and late departure each add a night", function () {
    // Same guest, check-in 12 PM, check-out 11 AM: 30 Dec night (early) ... 2 Jan night (late) = 4.
    eq(M().nights(stay(strict, d(2026, 12, 31), 360, d(2027, 1, 2), 960)), { nights: 4, early: true, late: true });
    eq(M().nights(stay(strict, d(2026, 12, 31), 840, d(2027, 1, 2), 600)), { nights: 2, early: false, late: false });
    eq(M().nights(stay(strict, d(2026, 12, 31), NOON, d(2027, 1, 2), ELEVEN)), { nights: 2, early: false, late: false },
      "exactly at check-in and check-out");
    eq(M().nights(stay(strict, d(2026, 12, 31), 840, d(2026, 12, 31), 1200)), { nights: 1, early: false, late: true },
      "arrive and leave the same afternoon");
  });

  test("blank times count as the hotel's times; missing or wrong dates are errors", function () {
    eq(M().nights(stay(strict, d(2026, 12, 31), null, d(2027, 1, 2), null)), { nights: 2, early: false, late: false });
    eq(M().nights(stay(flexible, d(2026, 12, 31), null, d(2027, 1, 2), null)).nights, 2, "12 PM -> 11 AM two days later");
    eq(M().nights(stay(strict, null, 360, d(2027, 1, 2), 960)), { error: "dates" });
    eq(M().nights(stay(strict, d(2027, 1, 2), 600, d(2026, 12, 31), 600)), { error: "order" });
    eq(M().nights(stay(flexible, d(2026, 12, 31), 600, d(2026, 12, 31), 600)), { error: "order" }, "leaves the moment they arrive");
  });

  test("rooms: same hotel and room shared, earliest arrival to latest departure, first price", function () {
    var hotels = { a: strict, b: flexible };
    var rooms = M().rooms([
      { hotelKey: "a", room: "101", arriveDay: d(2026, 12, 31), arriveMin: 840, leaveDay: d(2027, 1, 2), leaveMin: 600, price: "", paid: "1,000", people: "2" },
      { hotelKey: "a", room: "101", arriveDay: d(2026, 12, 30), arriveMin: 900, leaveDay: d(2027, 1, 1), leaveMin: 600, price: "4,500", paid: "9", people: "" },
      { hotelKey: "a", room: "102", arriveDay: null, arriveMin: null, leaveDay: null, leaveMin: null, price: "3000", paid: "", people: "" },
      { hotelKey: "b", room: "101", arriveDay: d(2026, 12, 31), arriveMin: 360, leaveDay: d(2027, 1, 2), leaveMin: 960, price: "2000", paid: "", people: "3" },
      { hotelKey: "b", room: "", arriveDay: d(2026, 12, 31), arriveMin: 360, leaveDay: d(2026, 12, 31), leaveMin: 960, price: "1000", paid: "", people: "" },
      { hotelKey: "b", room: "", arriveDay: d(2026, 12, 31), arriveMin: 360, leaveDay: d(2026, 12, 31), leaveMin: 960, price: "1000", paid: "", people: "" },
    ], function (k) { return hotels[k]; });
    eq(rooms.length, 5, "101 shared; the same number in another hotel is another room; no number = a room alone");
    var r101 = rooms[0];
    eq(r101.guests.length, 2);
    eq(r101.stay, { nights: 3, early: false, late: false }, "30 Dec 3 PM -> 2 Jan 10 AM");
    eq([r101.price, r101.paid, r101.people, r101.cost, r101.due], [4500, 1000, 3, 13500, 12500]);
    ok(r101.mixed, "the rows say 1,000 and 9 paid: flagged");
    ok(!rooms[1].mixed && !rooms[2].mixed, "single rows are never mixed");
    eq(rooms[1].stay, { error: "dates" });
    eq([rooms[1].cost, rooms[1].due, rooms[1].undated], [null, null, 1]);
    eq([rooms[2].stay.nights, rooms[2].cost], [3, 6000], "flexible hotel b: 58 hours");
    eq([rooms[3].stay.nights, rooms[4].stay.nights], [1, 1]);
  });

  test("the same price typed on every row of a shared room is not 'mixed'", function () {
    var g = { hotelKey: "a", room: "7", arriveDay: d(2026, 12, 31), arriveMin: null, leaveDay: d(2027, 1, 1), leaveMin: null, price: "4,500", paid: "", people: "" };
    var rooms = M().rooms([g, Object.assign({}, g, { price: "4500" })], function () { return strict; });
    eq([rooms.length, rooms[0].mixed, rooms[0].cost], [1, false, 4500]);
  });

  test("time cells: a plain time, or the time at the end of a date and time", function () {
    eq(M().timeText("6:00 AM"), "6:00 AM");
    eq(M().timeText(" 18:30 "), "18:30");
    eq(M().timeText("13/12/2026 10:00:00"), "10:00:00");
    eq(M().timeText("2026-12-13 6:30 PM"), "6:30 PM");
    eq(M().timeText("6 pm"), "6 pm");
    eq(M().timeText(""), "");
  });

  test("a room with no price of its own uses the hotel's usual price", function () {
    var hotel = Object.assign({ price: 3000 }, strict);
    var g = { hotelKey: "a", room: "1", arriveDay: d(2026, 12, 31), arriveMin: null, leaveDay: d(2027, 1, 2), leaveMin: null, price: "", paid: "", people: "" };
    var rooms = M().rooms([g, Object.assign({}, g, { room: "2", price: "5000" })], function () { return hotel; });
    eq([rooms[0].price, rooms[0].cost, rooms[1].price, rooms[1].cost], [3000, 6000, 5000, 10000]);
  });

  test("num_rooms: one row taking several rooms counts and costs them all", function () {
    var g = { hotelKey: "a", room: "", arriveDay: d(2026, 12, 31), arriveMin: null, leaveDay: d(2027, 1, 3), leaveMin: null,
      price: "3000", paid: "10,000", people: "12", numRooms: "5" };
    var rooms = M().rooms([g, Object.assign({}, g, { numRooms: "" }),
      Object.assign({}, g, { room: "7", numRooms: "2" }), Object.assign({}, g, { room: "7", numRooms: "3", paid: "" })],
      function () { return strict; });
    eq(rooms.length, 3, "two rows without a number, room 7 shared");
    eq([rooms[0].count, rooms[0].cost, rooms[0].paid, rooms[0].due], [5, 45000, 10000, 35000], "5 rooms × 3 nights × 3,000");
    eq([rooms[1].count, rooms[1].cost], [1, 9000], "blank = 1 room");
    eq([rooms[2].count, rooms[2].cost], [3, 27000], "a shared room takes the largest num_rooms");
    var t = M().totals(rooms);
    eq([t.rooms, t.people, t.cost], [9, 48, 81000]);
    var s = M().hotelSums(rooms, { allotted: 10, advance: 0 });
    eq([s.used, s.free, s.over], [9, 1, 0]);
  });

  test("hotel sums: used, allotted, free / over, advance in paid and due; overall", function () {
    var g = { hotelKey: "a", room: "1", arriveDay: d(2026, 12, 31), arriveMin: null, leaveDay: d(2027, 1, 1), leaveMin: null, price: "1000", paid: "200", people: "2" };
    var rooms = M().rooms([g, Object.assign({}, g, { room: "2", paid: "" }), Object.assign({}, g, { room: "3", paid: "" })],
      function () { return strict; });
    var s = M().hotelSums(rooms, { allotted: 5, advance: 1500 });
    eq([s.used, s.allotted, s.free, s.over, s.people], [3, 5, 2, 0, 6]);
    eq([s.cost, s.roomPaid, s.advance, s.paid, s.due], [3000, 200, 1500, 1700, 1300]);
    var over = M().hotelSums(rooms, { allotted: 2, advance: 0 });
    eq([over.free, over.over], [0, 1], "3 rooms in use, 2 allotted");
    var unknown = M().hotelSums(rooms, { allotted: null, advance: 0 });
    eq([unknown.free, unknown.over], [null, 0], "no allotment: free unknown");
    var empty = M().hotelSums([], { allotted: 4, advance: 500 });
    eq([empty.used, empty.free, empty.paid, empty.due], [0, 4, 500, -500], "a hotel with no guests yet: an advance is a credit");

    var all = M().overall([s, unknown, empty]);
    eq([all.rooms, all.people, all.free, all.cost, all.paid, all.due], [6, 12, 6, 6000, 2400, 1300 + 2800 - 500]);
    eq(M().overall([unknown]).free, null, "no hotel has an allotment");
  });

  test("totals: rooms, people, nights, money and what is missing", function () {
    var rooms = M().rooms([
      { hotelKey: "a", room: "1", arriveDay: d(2026, 12, 31), arriveMin: null, leaveDay: d(2027, 1, 1), leaveMin: null, price: "1000", paid: "400", people: "2" },
      { hotelKey: "a", room: "1", arriveDay: null, arriveMin: null, leaveDay: null, leaveMin: null, price: "", paid: "", people: "" },
      { hotelKey: "a", room: "2", arriveDay: d(2026, 12, 31), arriveMin: null, leaveDay: d(2027, 1, 2), leaveMin: null, price: "", paid: "", people: "" },
      { hotelKey: "a", room: "3", arriveDay: null, arriveMin: null, leaveDay: null, leaveMin: null, price: "500", paid: "100", people: "" },
      { hotelKey: "a", room: "4", arriveDay: d(2027, 1, 2), arriveMin: null, leaveDay: d(2027, 1, 1), leaveMin: null, price: "500", paid: "", people: "" },
    ], function () { return strict; });
    // Paid counts room 3's 100 too, but Due is only what rooms with a known cost still owe.
    eq(M().totals(rooms), { rooms: 4, people: 6, nights: 3, cost: 1000, paid: 500, due: 600,
      unpriced: 1, undatedRooms: 1, undatedGuests: 2, wrongOrder: 1 });
    eq(M().totals([]).rooms, 0);
  });
})();
