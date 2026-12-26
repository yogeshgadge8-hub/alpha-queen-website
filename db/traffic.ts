import type { RowDataPacket } from "mysql2/promise";
import { database } from "@/db/mysql";
import { salesDay } from "@/lib/sales-report";

let ready: Promise<void> | undefined;
let cleaned = "";
async function setup() {
  const db = database();
  ready ??= db.query(`CREATE TABLE IF NOT EXISTS store_traffic (
    visit_day DATE NOT NULL, browser_id CHAR(36) NOT NULL,
    channel VARCHAR(24) NOT NULL, page_name VARCHAR(20) NOT NULL,
    views INT UNSIGNED NOT NULL DEFAULT 0, adds INT UNSIGNED NOT NULL DEFAULT 0,
    PRIMARY KEY (visit_day,browser_id,channel,page_name)
  )`).then(() => {}).catch(error => { ready = undefined; throw error; });
  await ready;
  const today = salesDay();
  if (cleaned !== today) {
    await db.execute("DELETE FROM store_traffic WHERE visit_day < DATE_SUB(?, INTERVAL 89 DAY)", [today]);
    cleaned = today;
  }
  return db;
}

export async function recordVisit(id:string, source:string, page:string, cart:boolean) {
  const db = await setup();
  const views = cart ? 0 : 1, adds = cart ? 1 : 0;
  await db.execute(`INSERT INTO store_traffic (visit_day,browser_id,channel,page_name,views,adds)
    VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE views=views+?, adds=adds+?`,
    [salesDay(), id, source, page, views, adds, views, adds]);
}

export async function trafficReport(range:{from:string;to:string}) {
  const db = await setup();
  const dates = [range.from,range.to];
  const [rows] = await db.execute<RowDataPacket[]>(`SELECT
    COUNT(DISTINCT browser_id) AS visitors, SUM(views) AS pageviews,
    COUNT(DISTINCT CASE WHEN adds>0 THEN browser_id END) AS carts,
    COUNT(DISTINCT CASE WHEN page_name='Checkout' AND views>0 THEN browser_id END) AS checkouts
    FROM store_traffic WHERE visit_day BETWEEN ? AND ?`, dates);
  const [channels] = await db.execute<RowDataPacket[]>(`SELECT channel,COUNT(DISTINCT browser_id) AS visitors
    FROM store_traffic WHERE visit_day BETWEEN ? AND ? GROUP BY channel ORDER BY visitors DESC`,dates);
  return { visitors:Number(rows[0].visitors), views:Number(rows[0].pageviews),
    carts:Number(rows[0].carts), checkouts:Number(rows[0].checkouts),
    sources:channels.map(r=>({name:String(r.channel), visitors:Number(r.visitors)})) };
}
