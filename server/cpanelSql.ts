export function sanitizeTablePrefix(prefix: string): string {
  const cleaned = (prefix || 'kn_').replace(/[^a-zA-Z0-9_]/g, '');
  if (!cleaned) return 'kn_';
  return cleaned.slice(0, 16);
}

export function generateCpanelSqlSchema(prefix = 'kn_'): string {
  const p = sanitizeTablePrefix(prefix);
  return `-- KasirNusa POS — Skema Database MySQL / MariaDB untuk cPanel phpMyAdmin
-- Dibuat otomatis dengan prefix tabel: ${p}
SET NAMES utf8mb4;
SET time_zone = '+07:00';

CREATE TABLE IF NOT EXISTS \`${p}users\` (
  \`id\` VARCHAR(64) PRIMARY KEY,
  \`username\` VARCHAR(64) NOT NULL UNIQUE,
  \`full_name\` VARCHAR(120) NOT NULL,
  \`role\` ENUM('pemilik', 'kasir') NOT NULL DEFAULT 'kasir',
  \`password_hash\` VARCHAR(255) NOT NULL,
  \`active\` TINYINT(1) NOT NULL DEFAULT 1,
  \`created_at\` VARCHAR(40) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS \`${p}ingredients\` (
  \`id\` VARCHAR(64) PRIMARY KEY,
  \`sku\` VARCHAR(64) NOT NULL UNIQUE,
  \`name\` VARCHAR(160) NOT NULL,
  \`unit\` VARCHAR(24) NOT NULL,
  \`stock\` DOUBLE NOT NULL DEFAULT 0,
  \`min_stock\` DOUBLE NOT NULL DEFAULT 0,
  \`cost_per_unit\` INT NOT NULL DEFAULT 0,
  \`updated_at\` VARCHAR(40) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS \`${p}products\` (
  \`id\` VARCHAR(64) PRIMARY KEY,
  \`name\` VARCHAR(160) NOT NULL,
  \`category\` VARCHAR(80) NOT NULL,
  \`description\` TEXT,
  \`image_url\` TEXT,
  \`track_stock\` TINYINT(1) NOT NULL DEFAULT 1,
  \`variants_json\` LONGTEXT NOT NULL,
  \`recipe_json\` LONGTEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS \`${p}shifts\` (
  \`id\` VARCHAR(64) PRIMARY KEY,
  \`user_id\` VARCHAR(64) NOT NULL,
  \`user_name\` VARCHAR(120) NOT NULL,
  \`clock_in_at\` VARCHAR(40) NOT NULL,
  \`clock_out_at\` VARCHAR(40) NULL,
  \`opening_cash\` INT NOT NULL DEFAULT 0,
  \`cash_sales\` INT NOT NULL DEFAULT 0,
  \`non_cash_sales\` INT NOT NULL DEFAULT 0,
  \`expected_cash\` INT NOT NULL DEFAULT 0,
  \`actual_cash\` INT NULL,
  \`variance\` INT NULL,
  \`status\` ENUM('open', 'closed') NOT NULL DEFAULT 'open',
  \`notes\` TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS \`${p}transactions\` (
  \`id\` VARCHAR(64) PRIMARY KEY,
  \`receipt_number\` VARCHAR(64) NOT NULL UNIQUE,
  \`offline_id\` VARCHAR(80) NULL UNIQUE,
  \`created_at\` VARCHAR(40) NOT NULL,
  \`cashier_id\` VARCHAR(64) NOT NULL,
  \`cashier_name\` VARCHAR(120) NOT NULL,
  \`shift_id\` VARCHAR(64) NULL,
  \`items_json\` LONGTEXT NOT NULL,
  \`subtotal\` INT NOT NULL,
  \`item_discount_total\` INT NOT NULL DEFAULT 0,
  \`cart_discount_type\` VARCHAR(16) NOT NULL,
  \`cart_discount_value\` INT NOT NULL DEFAULT 0,
  \`cart_discount_amount\` INT NOT NULL DEFAULT 0,
  \`tax_rate\` DOUBLE NOT NULL DEFAULT 0,
  \`tax_amount\` INT NOT NULL DEFAULT 0,
  \`grand_total\` INT NOT NULL,
  \`estimated_cogs\` INT NOT NULL DEFAULT 0,
  \`payment_method\` VARCHAR(32) NOT NULL,
  \`payment_provider\` VARCHAR(64) NOT NULL,
  \`payment_reference\` VARCHAR(120) NOT NULL DEFAULT '',
  \`cash_received\` INT NOT NULL DEFAULT 0,
  \`change_amount\` INT NOT NULL DEFAULT 0,
  \`sync_status\` VARCHAR(32) NOT NULL DEFAULT 'synced'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS \`${p}stock_movements\` (
  \`id\` VARCHAR(64) PRIMARY KEY,
  \`target_type\` VARCHAR(32) NOT NULL,
  \`target_id\` VARCHAR(64) NOT NULL,
  \`target_name\` VARCHAR(160) NOT NULL,
  \`delta\` DOUBLE NOT NULL,
  \`unit\` VARCHAR(24) NOT NULL,
  \`reason\` VARCHAR(120) NOT NULL,
  \`reference_id\` VARCHAR(64) NOT NULL,
  \`created_at\` VARCHAR(40) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS \`${p}settings\` (
  \`setting_key\` VARCHAR(64) PRIMARY KEY,
  \`setting_value\` LONGTEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
`;
}

export function generateCpanelDeployBundle(config: {
  host: string;
  port: number;
  database: string;
  username: string;
  tablePrefix: string;
}) {
  const prefix = sanitizeTablePrefix(config.tablePrefix);
  const envTemplate = `# Salin ke cPanel -> Setup Node.js App -> Environment Variables
NODE_ENV=production
PORT=3000
DB_DRIVER=mysql
DB_HOST=${config.host || 'localhost'}
DB_PORT=${config.port || 3306}
DB_NAME=${config.database || 'cpaneluser_kasirnusa'}
DB_USER=${config.username || 'cpaneluser_dbadmin'}
DB_PASSWORD=ISI_PASSWORD_DATABASE_ANDA
DB_PREFIX=${prefix}
SESSION_SECRET=GANTI_DENGAN_KUNCI_ACAK_MINIMAL_32_KARAKTER
`;

  const passengerEntry = `// Entry point untuk cPanel Setup Node.js App (Phusion Passenger)
// Letakkan file ini di root aplikasi cPanel lalu set "Application startup file" = app.cjs
async function boot() {
  const tsx = await import('tsx/esm/api');
  tsx.register();
  await import('./server.ts');
}
boot().catch((err) => {
  console.error('Failed to boot KasirNusa POS:', err);
  process.exit(1);
});
`;

  const htaccess = `# Opsional jika mengarahkan subdomain/domain ke Node.js Passenger di cPanel
Options -Indexes
RewriteEngine On
RewriteCond %{HTTPS} off
RewriteRule ^(.*)$ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]
`;

  return {
    sqlSchema: generateCpanelSqlSchema(prefix),
    envTemplate,
    passengerEntry,
    htaccess,
  };
}
