import mysql, { type Pool } from "mysql2/promise";
import { products as seedProducts } from "@/lib/catalog";

let pool: Pool | null = null;
let schemaReady: Promise<void> | null = null;

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not configured`);
  return value;
}

export function database() {
  if (!pool) {
    pool = mysql.createPool({
      host: required("MYSQL_HOST"),
      port: Number(process.env.MYSQL_PORT || 3306),
      user: required("MYSQL_USER"),
      password: required("MYSQL_PASSWORD"),
      database: required("MYSQL_DATABASE"),
      waitForConnections: true,
      connectionLimit: 8,
      queueLimit: 0,
      charset: "utf8mb4",
    });
  }
  return pool;
}

export async function ensureSchema() {
  if (!schemaReady) schemaReady = initializeSchema();
  return schemaReady;
}

async function initializeSchema() {
  const db = database();
  await db.query(`CREATE TABLE IF NOT EXISTS homepage_cover (
    id TINYINT UNSIGNED PRIMARY KEY,
    image_ids VARCHAR(128) NOT NULL
  )`);
  await db.query(`CREATE TABLE IF NOT EXISTS orders (
    id VARCHAR(40) PRIMARY KEY,
    source ENUM('website','instagram','whatsapp','direct','shopify') NOT NULL,
    status ENUM('new','confirmed','packed','shipped','delivered','cancelled') NOT NULL DEFAULT 'new',
    customer_name VARCHAR(160) NOT NULL,
    mobile VARCHAR(10) NOT NULL,
    address_line1 VARCHAR(255) NOT NULL,
    address_line2 VARCHAR(255) NOT NULL DEFAULT '',
    landmark VARCHAR(255) NOT NULL DEFAULT '',
    pincode VARCHAR(6) NOT NULL,
    city VARCHAR(120) NOT NULL,
    state VARCHAR(120) NOT NULL,
    items_json LONGTEXT NOT NULL,
    subtotal INT UNSIGNED NOT NULL,
    shipping INT UNSIGNED NOT NULL DEFAULT 0,
    total INT UNSIGNED NOT NULL,
    payment_status ENUM('pending','paid') NOT NULL DEFAULT 'pending',
    note TEXT NOT NULL,
    created_at DATETIME(3) NOT NULL,
    INDEX idx_orders_created_at (created_at),
    INDEX idx_orders_mobile (mobile)
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);

  await db.query(`CREATE TABLE IF NOT EXISTS order_speed_post (
    order_id VARCHAR(40) PRIMARY KEY,
    awb CHAR(13) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await db.query(`CREATE TABLE IF NOT EXISTS order_speed_post_mail (
    order_id VARCHAR(40) PRIMARY KEY,
    status ENUM('sending','sent','failed') NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  const [orderSource] = await db.query<import("mysql2/promise").RowDataPacket[]>("SHOW COLUMNS FROM orders LIKE 'source'");
  if (!String(orderSource[0]?.Type).includes("'shopify'")) {
    if (!/^enum\('website','instagram','whatsapp'(?:,'direct')?\)$/i.test(String(orderSource[0]?.Type))) throw new Error("Review orders.source before migration");
    await db.query("ALTER TABLE orders MODIFY source ENUM('website','instagram','whatsapp','direct','shopify') NOT NULL");
  }
  await db.query(`CREATE TABLE IF NOT EXISTS razorpay_orders (
    order_id VARCHAR(40) PRIMARY KEY,
    gateway_order_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
    payment_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL UNIQUE
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);

  await db.query(`CREATE TABLE IF NOT EXISTS delhivery_bookings (
    order_id VARCHAR(40) PRIMARY KEY,
    awb VARCHAR(24) UNIQUE,
    created_at DATETIME NOT NULL,
    FOREIGN KEY (order_id) REFERENCES orders(id)
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await db.query(`CREATE TABLE IF NOT EXISTS cod_deposits (
    order_id VARCHAR(40) PRIMARY KEY,
    advance_rupees INT UNSIGNED NOT NULL,
    captured_at DATETIME NULL,
    collected_at DATETIME NULL
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);

  await db.query(`CREATE TABLE IF NOT EXISTS order_view_access (
    order_id VARCHAR(40) PRIMARY KEY,
    browser_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    INDEX idx_order_view_browser (browser_hash)
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);

  await db.query(`CREATE TABLE IF NOT EXISTS order_confirmation_mail (
    order_id VARCHAR(40) PRIMARY KEY,
    recipient VARCHAR(254) NOT NULL,
    status ENUM('pending','sending','sent','failed') NOT NULL DEFAULT 'pending',
    updated_at DATETIME(3) NOT NULL
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);

  await db.query(`CREATE TABLE IF NOT EXISTS whatsapp_address_requests (
    request_hash CHAR(64) PRIMARY KEY,
    cart VARCHAR(1024) NOT NULL,
    total INT UNSIGNED NOT NULL,
    expires_at BIGINT NOT NULL,
    INDEX expiry (expires_at)
  ) CHARACTER SET ascii COLLATE ascii_bin`);

  await db.query(`CREATE TABLE IF NOT EXISTS whatsapp_deliveries (
    message_hash CHAR(64) PRIMARY KEY,
    lease_until DATETIME(3) NOT NULL,
    sent_at DATETIME(3) NULL,
    INDEX idx_whatsapp_deliveries_sent (sent_at)
  ) CHARACTER SET ascii COLLATE ascii_bin`);

  await db.query(`CREATE TABLE IF NOT EXISTS admins (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(80) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    created_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);

  await db.query(`CREATE TABLE IF NOT EXISTS order_workers (
    admin_id BIGINT UNSIGNED PRIMARY KEY,
    disabled BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT fk_order_worker_admin FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`);

  await db.query(`CREATE TABLE IF NOT EXISTS admin_sessions (
    token_hash CHAR(64) PRIMARY KEY,
    admin_id BIGINT UNSIGNED NOT NULL,
    expires_at DATETIME(3) NOT NULL,
    created_at DATETIME(3) NOT NULL,
    INDEX idx_admin_sessions_admin (admin_id),
    INDEX idx_admin_sessions_expiry (expires_at),
    CONSTRAINT fk_admin_sessions_admin FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);

  await db.query(`CREATE TABLE IF NOT EXISTS inventory (
    product_id INT UNSIGNED PRIMARY KEY,
    stock INT UNSIGNED NOT NULL DEFAULT 0,
    low_stock_threshold INT UNSIGNED NOT NULL DEFAULT 5,
    updated_at DATETIME(3) NOT NULL
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);

  await db.query(`CREATE TABLE IF NOT EXISTS store_products (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(180) NOT NULL,
    category VARCHAR(100) NOT NULL,
    subtitle VARCHAR(255) NOT NULL DEFAULT '',
    price INT UNSIGNED NOT NULL,
    purchase_cost DECIMAL(10,2) UNSIGNED NOT NULL DEFAULT 0,
    old_price INT UNSIGNED NULL,
    shade VARCHAR(20) NOT NULL DEFAULT '#eaded2',
    accent VARCHAR(20) NOT NULL DEFAULT '#6f4436',
    form ENUM('pump','tube','jar','soap','combo') NOT NULL DEFAULT 'pump',
    badge VARCHAR(100) NOT NULL DEFAULT '',
    size VARCHAR(80) NOT NULL DEFAULT '',
    concern VARCHAR(160) NOT NULL DEFAULT '',
    active TINYINT(1) NOT NULL DEFAULT 1,
    created_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    INDEX idx_store_products_active (active, id)
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);

  await db.query("ALTER TABLE store_products MODIFY COLUMN form ENUM('pump','tube','jar','soap','combo') NOT NULL DEFAULT 'pump'");

  try { await db.query("ALTER TABLE store_products ADD COLUMN purchase_cost DECIMAL(10,2) UNSIGNED NOT NULL DEFAULT 0 AFTER price"); }
  catch (error) { if ((error as { code?: string }).code !== "ER_DUP_FIELDNAME") throw error; }
  for (const definition of ["description TEXT NULL", "directions TEXT NULL", "precautions TEXT NULL", "slug VARCHAR(90) NOT NULL DEFAULT ''", "seo_title VARCHAR(70) NOT NULL DEFAULT ''", "seo_description VARCHAR(160) NOT NULL DEFAULT ''", "seo_keywords VARCHAR(255) NOT NULL DEFAULT ''"]) {
    try { await db.query(`ALTER TABLE store_products ADD COLUMN ${definition}`); }
    catch (error) { if ((error as { code?: string }).code !== "ER_DUP_FIELDNAME") throw error; }
  }

  await db.query(`CREATE TABLE IF NOT EXISTS analytics_settings (
    id TINYINT UNSIGNED PRIMARY KEY,
    gst_rate DECIMAL(5,2) UNSIGNED NOT NULL DEFAULT 18,
    packaging_per_order DECIMAL(10,2) UNSIGNED NOT NULL DEFAULT 0,
    courier_per_order DECIMAL(10,2) UNSIGNED NOT NULL DEFAULT 0,
    gateway_rate DECIMAL(5,2) UNSIGNED NOT NULL DEFAULT 0,
    gateway_gst_rate DECIMAL(5,2) UNSIGNED NOT NULL DEFAULT 18,
    ads_per_order DECIMAL(10,2) UNSIGNED NOT NULL DEFAULT 0,
    software_per_order DECIMAL(10,2) UNSIGNED NOT NULL DEFAULT 0,
    other_per_order DECIMAL(10,2) UNSIGNED NOT NULL DEFAULT 0,
    updated_at DATETIME(3) NOT NULL
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await db.execute(`INSERT IGNORE INTO analytics_settings
    (id, gst_rate, packaging_per_order, courier_per_order, gateway_rate, gateway_gst_rate, ads_per_order, software_per_order, other_per_order, updated_at)
    VALUES (1, 18, 0, 0, 0, 18, 0, 0, 0, ?)`, [new Date()]);

  await db.query(`CREATE TABLE IF NOT EXISTS product_media (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    product_id INT UNSIGNED NOT NULL,
    media_type ENUM('image','video') NOT NULL,
    media_url VARCHAR(1200) NOT NULL,
    media_blob MEDIUMBLOB NULL,
    media_mime VARCHAR(100) NOT NULL DEFAULT '',
    file_name VARCHAR(255) NOT NULL DEFAULT '',
    alt_text VARCHAR(255) NOT NULL DEFAULT '',
    sort_order INT UNSIGNED NOT NULL DEFAULT 0,
    created_at DATETIME(3) NOT NULL,
    INDEX idx_product_media_product (product_id, sort_order)
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);

  for (const statement of [
    "ALTER TABLE product_media ADD COLUMN media_blob MEDIUMBLOB NULL AFTER media_url",
    "ALTER TABLE product_media ADD COLUMN media_mime VARCHAR(100) NOT NULL DEFAULT '' AFTER media_blob",
    "ALTER TABLE product_media ADD COLUMN file_name VARCHAR(255) NOT NULL DEFAULT '' AFTER media_mime",
  ]) {
    try { await db.query(statement); } catch (error) { if ((error as { code?: string }).code !== "ER_DUP_FIELDNAME") throw error; }
  }

  await db.query(`CREATE TABLE IF NOT EXISTS reviews (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    product_id INT UNSIGNED NOT NULL,
    customer_name VARCHAR(100) NOT NULL,
    rating TINYINT UNSIGNED NOT NULL,
    title VARCHAR(160) NOT NULL DEFAULT '',
    review_text TEXT NOT NULL,
    media_url VARCHAR(1200) NOT NULL DEFAULT '',
    media_blob MEDIUMBLOB NULL,
    media_mime VARCHAR(100) NOT NULL DEFAULT '',
    file_name VARCHAR(255) NOT NULL DEFAULT '',
    status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
    created_at DATETIME(3) NOT NULL,
    INDEX idx_reviews_product_status (product_id, status, created_at)
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);

  for (const statement of [
    "ALTER TABLE reviews ADD COLUMN media_blob MEDIUMBLOB NULL AFTER media_url",
    "ALTER TABLE reviews ADD COLUMN media_mime VARCHAR(100) NOT NULL DEFAULT '' AFTER media_blob",
    "ALTER TABLE reviews ADD COLUMN file_name VARCHAR(255) NOT NULL DEFAULT '' AFTER media_mime",
  ]) {
    try { await db.query(statement); } catch (error) { if ((error as { code?: string }).code !== "ER_DUP_FIELDNAME") throw error; }
  }

  const now = new Date();
  for (const product of seedProducts) {
    await db.execute(`INSERT IGNORE INTO store_products
      (id, name, category, subtitle, price, old_price, shade, accent, form, badge, size, concern, active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      [product.id, product.name, product.category, product.subtitle, product.price, product.oldPrice ?? null, product.shade, product.accent, product.form, product.badge ?? "", product.size, product.concern, now, now]);
    await db.execute("INSERT IGNORE INTO inventory (product_id, stock, low_stock_threshold, updated_at) VALUES (?, 0, 5, ?)", [product.id, now]);
  }

  await db.execute("DELETE FROM reviews WHERE customer_name = ? AND review_text = ? AND status = 'pending'", ["Test", "This is a deployment verification review."]);
}
