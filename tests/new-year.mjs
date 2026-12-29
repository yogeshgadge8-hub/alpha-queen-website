import assert from "node:assert/strict";
import { applyNewYear } from "../lib/new-year.ts";
import { checkoutQuote } from "../lib/cod.ts";

function quote(ids, code, cod = false) {
  const items = ids.map(id => ({id:String(id), qty:1, price:1499}));
  applyNewYear(items, code);
  return checkoutQuote(items.reduce((sum,i)=>sum+i.price*i.qty,0), items.length, cod);
}
for (const id of [13,14]) {
  assert.equal(quote([id], undefined).total, 1499);
  assert.equal(quote([id], "2027").advance, 1399);
  assert.deepEqual(quote([id], "2027", true), {total:1449, fee:50, advance:150, balance:1299});
}
assert.equal(quote([13,14], "2027").total, 2798);
assert.equal(quote([13,15], "2027").total, 2898);
assert.throws(()=>quote([15], "2027"));
assert.throws(()=>quote([13], "2028"));
const pair = [{id:"14",qty:2,price:1499}];
applyNewYear(pair,"2027");
assert.equal(pair[0].price*pair[0].qty,2798);
assert.throws(()=>applyNewYear(pair,"2027"));
console.log("PASS combo offers, COD, mixed cart, quantities and invalid codes");
