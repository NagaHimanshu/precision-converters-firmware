/* Room nights and costs for the Stay screen (admin only). Plain functions with no page or
   wedding content, so the tests can call them directly (self.StayMath).
   A day is a Date at local midnight; a time is minutes after midnight (or null). */
(function () {
  "use strict";

  const DAY_MS = 86400000;

  // Days since 1970 for a calendar date (daylight saving can't shift it).
  function dayNumber(date) {
    return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS);
  }

  // "4500", "4,500", "₹4,500", "Rs. 4,500.50" -> 4500 / 4500.5. Nothing usable -> null.
  function amount(text) {
    const m = String(text == null ? "" : text).match(/\d[\d,]*(?:\.\d+)?/);
    if (!m) return null;
    const n = parseFloat(m[0].replace(/,/g, ""));
    return isFinite(n) ? n : null;
  }

  // One stay: { arriveDay, arriveMin, leaveDay, leaveMin } plus the hotel's
  // { checkin, checkout, flexible }. A missing time (null) counts as the hotel's time.
  // flexible: nights = whole days between arrival and departure, rounded up.
  // strict: arriving before check-in adds the night before (early), leaving after
  // check-out adds the night after (late). At least 1 night either way.
  // -> { nights, early, late } or { error: "dates" (a date missing) | "order" (leaves before arriving) }
  function nights(s) {
    if (!s.arriveDay || !s.leaveDay) return { error: "dates" };
    const aMin = s.arriveMin != null ? s.arriveMin : s.checkin;
    const lMin = s.leaveMin != null ? s.leaveMin : s.checkout;
    const aDay = dayNumber(s.arriveDay);
    const lDay = dayNumber(s.leaveDay);
    const a = aDay * 1440 + aMin;
    const l = lDay * 1440 + lMin;
    if (l <= a) return { error: "order" };
    if (s.flexible) return { nights: Math.max(1, Math.ceil((l - a) / 1440)), early: false, late: false };
    const early = aMin < s.checkin;
    const late = lMin > s.checkout;
    return { nights: Math.max(1, (lDay + (late ? 1 : 0)) - (aDay - (early ? 1 : 0))), early, late };
  }

  // Guests -> rooms. Each guest: { hotelKey, room, arriveDay, arriveMin, leaveDay, leaveMin,
  // price, paid, people, numRooms } (as typed; people and numRooms: blank = 1).
  // hotelOf(hotelKey) -> { checkin, checkout, flexible, price } (price: the hotel's usual
  // price per night, used for a room none of whose rows has one; null = none).
  // Guests with the same hotel and room number share one room, counted once; a guest with
  // no room number is a room alone. A room runs from its earliest arrival to its latest
  // departure (guests without both dates are left out of that); its price and paid are the
  // first ones filled in among its guests (mixed = another row says something different).
  // count = how many rooms it stands for: the largest num_rooms among its rows (blank = 1),
  // e.g. one row "Ravi & family" with num_rooms 5 and no room number = 5 rooms; the cost is
  // count × nights × price. Rooms come back in the order first seen.
  function rooms(guests, hotelOf) {
    const byKey = new Map();
    guests.forEach((g, i) => {
      const roomNo = String(g.room || "").trim();
      const key = roomNo ? g.hotelKey + "\u0000" + roomNo.toLowerCase() : "guest\u0000" + i;
      let r = byKey.get(key);
      if (!r) byKey.set(key, (r = { hotelKey: g.hotelKey, room: roomNo, guests: [], price: null, paid: null, people: 0, mixed: false, count: 1 }));
      r.guests.push(g);
      for (const field of ["price", "paid"]) {
        const v = amount(g[field]);
        if (v == null) continue;
        if (r[field] == null) r[field] = v;
        else if (r[field] !== v) r.mixed = true;
      }
      const p = amount(g.people);
      r.people += p == null ? 1 : p;
      const n = amount(g.numRooms);
      if (n != null && Math.round(n) > r.count) r.count = Math.round(n);
    });

    return [...byKey.values()].map((r) => {
      const hotel = hotelOf(r.hotelKey);
      if (r.price == null && hotel.price != null) r.price = hotel.price;
      const at = (day, min, fallback) => dayNumber(day) * 1440 + (min != null ? min : fallback);
      let first = null;
      let last = null;
      for (const g of r.guests) {
        if (!g.arriveDay || !g.leaveDay) continue;
        if (!first || at(g.arriveDay, g.arriveMin, hotel.checkin) < at(first.arriveDay, first.arriveMin, hotel.checkin)) first = g;
        if (!last || at(g.leaveDay, g.leaveMin, hotel.checkout) > at(last.leaveDay, last.leaveMin, hotel.checkout)) last = g;
      }
      const stay = nights(Object.assign({
        arriveDay: first && first.arriveDay, arriveMin: first && first.arriveMin,
        leaveDay: last && last.leaveDay, leaveMin: last && last.leaveMin,
      }, hotel));
      const cost = stay.nights != null && r.price != null ? r.count * stay.nights * r.price : null;
      return Object.assign(r, {
        hotel,
        stay,
        cost,
        due: cost != null ? cost - (r.paid || 0) : null,
        undated: r.guests.filter((g) => !g.arriveDay || !g.leaveDay).length,
      });
    });
  }

  // Sums for a list of rooms (from rooms()); rooms and the room counts below count each
  // room's count (5 for a row with num_rooms 5). paid = everything paid; due = what is still owed
  // on rooms whose cost is known (a payment for a room without dates or price lowers nothing).
  function totals(list) {
    const t = { rooms: 0, people: 0, nights: 0, cost: 0, paid: 0, due: 0,
      unpriced: 0, undatedRooms: 0, undatedGuests: 0, wrongOrder: 0 };
    for (const r of list) {
      t.rooms += r.count;
      t.people += r.people;
      t.paid += r.paid || 0;
      t.undatedGuests += r.undated;
      if (r.stay.error === "order") t.wrongOrder += r.count;
      else if (r.stay.nights == null) t.undatedRooms += r.count;
      else {
        t.nights += r.stay.nights;
        if (r.cost == null) t.unpriced += r.count;
        else {
          t.cost += r.cost;
          t.due += r.due;
        }
      }
    }
    return t;
  }

  // One hotel's sums: its rooms (from rooms()) and its details { allotted (rooms the hotel
  // gave us, null = not known), advance (paid to the hotel itself, not for one room) }.
  // used = rooms in use; free / over = how far below / above the allotment (free null when
  // no allotment); paid = the advance plus what was paid for rooms; due = what rooms with a
  // known cost still owe, less the advance.
  function hotelSums(list, details) {
    const t = totals(list);
    const allotted = details.allotted != null ? details.allotted : null;
    const advance = details.advance || 0;
    return Object.assign(t, {
      used: t.rooms,
      allotted,
      free: allotted != null ? Math.max(0, allotted - t.rooms) : null,
      over: allotted != null ? Math.max(0, t.rooms - allotted) : 0,
      advance,
      roomPaid: t.paid,
      paid: t.paid + advance,
      due: t.due - advance,
    });
  }

  // Everything together, from a list of hotelSums(). free = null when no hotel has an allotment.
  function overall(hotels) {
    const t = { rooms: 0, people: 0, free: null, cost: 0, paid: 0, due: 0,
      unpriced: 0, undatedRooms: 0, undatedGuests: 0, wrongOrder: 0 };
    for (const s of hotels) {
      for (const k of ["rooms", "people", "cost", "paid", "due", "unpriced", "undatedRooms", "undatedGuests", "wrongOrder"]) t[k] += s[k];
      if (s.free != null) t.free = (t.free || 0) + s.free;
    }
    return t;
  }

  // The time in a cell: "6:00 AM", "18:00", or the time at the end of a date and time
  // ("13/12/2026 10:00:00", when the cell is formatted as a date-time). parseTime reads the
  // rest. -> the text holding the time.
  function timeText(text) {
    const s = String(text == null ? "" : text).trim();
    const m = s.match(/\s(\d{1,2}[:.]\d{2}(?::\d{2})?\s*(?:[ap]\.?\s*m\.?)?)$/i);
    return m && /\d[-/.]\d/.test(s.slice(0, m.index)) ? m[1] : s;
  }

  self.StayMath = { amount, nights, rooms, totals, hotelSums, overall, dayNumber, timeText };
})();
