// India Post Parcel Retail, 1 Aug 2026. Local, within state, zone/metro, other.
const slabs = [
 [500,28,65,70,72],[1000,48,91,106,114],[1500,60,117,142,171],
 [2000,87,160,198,239],[3000,116,219,277,337],[4000,145,268,344,420],
 [5000,174,324,420,515]
];
export function postRate(grams:number,zone:number){
 if(!Number.isInteger(grams)||grams<1||grams>35000||![1,2,3,4].includes(zone))return null;
 const slab=slabs.find(row=>grams<=row[0]);
 const base=slab?slab[zone]:slabs[6][zone]+Math.ceil((grams-5000)/1000)*[0,30,50,70,90][zone];
 return Math.round(base*118)/100;
}
