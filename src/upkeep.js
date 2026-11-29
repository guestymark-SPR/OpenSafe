'use strict';
// Sums for an item's fill-ups and meter readings. Fill-ups: miles per gallon between two "filled to the top" fill-ups
// (the fuel put in after the first and up to the second is what those miles used), and cost per mile. UK gallons.
const LITRES_PER_GALLON = 4.54609;

function fuelStats(fuel) {
  const list = (fuel || []).filter(f => f && f.date).slice().sort((a, b) => (a.mileage || 0) - (b.mileage || 0) || a.date.localeCompare(b.date));
  const legs = [];
  let start = null, litres = 0, cost = 0;
  for (const f of list) {
    if (start) { litres += f.litres || 0; cost += f.cost || 0; }
    if (f.full && f.mileage) {
      if (start && f.mileage > start.mileage && litres > 0) {
        const miles = f.mileage - start.mileage;
        legs.push({ from: start.date, to: f.date, miles, litres: Math.round(litres * 100) / 100, mpg: Math.round(miles / (litres / LITRES_PER_GALLON) * 10) / 10, costPerMile: cost ? Math.round(cost / miles * 1000) / 1000 : null });
      }
      start = f; litres = 0; cost = 0;
    } else if (!f.full) { /* a top-up: counted in the next leg */ }
  }
  const total = list.reduce((t, f) => t + (f.cost || 0), 0), totalLitres = list.reduce((t, f) => t + (f.litres || 0), 0);
  const miles = legs.reduce((t, l) => t + l.miles, 0), legLitres = legs.reduce((t, l) => t + l.litres, 0);
  const year = new Date(); year.setFullYear(year.getFullYear() - 1); const y0 = year.toISOString().slice(0, 10);
  return {
    count: list.length, total: Math.round(total * 100) / 100, litres: Math.round(totalLitres * 100) / 100,
    mpg: miles && legLitres ? Math.round(miles / (legLitres / LITRES_PER_GALLON) * 10) / 10 : null,
    costPerMile: (() => { const c = legs.reduce((t, l) => t + (l.costPerMile || 0) * l.miles, 0); return miles && c ? Math.round(c / miles * 1000) / 1000 : null; })(),
    lastYear: Math.round(list.filter(f => f.date >= y0).reduce((t, f) => t + (f.cost || 0), 0) * 100) / 100,
    legs
  };
}

/** Use between meter readings: per day for each gap, and an average. */
function readingStats(readings) {
  const list = (readings || []).filter(r => r && r.date && Number.isFinite(r.value)).slice().sort((a, b) => a.date.localeCompare(b.date));
  const gaps = [];
  for (let i = 1; i < list.length; i++) {
    const days = Math.round((Date.parse(list[i].date) - Date.parse(list[i - 1].date)) / 864e5), used = list[i].value - list[i - 1].value;
    if (days > 0) gaps.push({ from: list[i - 1].date, to: list[i].date, days, used: Math.round(used * 100) / 100, perDay: Math.round(used / days * 100) / 100, odd: used < 0 });
  }
  const ok = gaps.filter(g => !g.odd), days = ok.reduce((t, g) => t + g.days, 0), used = ok.reduce((t, g) => t + g.used, 0);
  return { count: list.length, last: list[list.length - 1] || null, gaps, perDay: days ? Math.round(used / days * 100) / 100 : null };
}

module.exports = { fuelStats, readingStats, LITRES_PER_GALLON };
