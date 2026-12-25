const { createRequire } = require('node:module');
const path = require('node:path');

// Path to a local FreeLLMAPI checkout; override with FREELLMAPI_ROOT.
const root = process.env.FREELLMAPI_ROOT || 'C:\\Users\\mruha\\Documents\\GitHub\\freellmapi';
const databasePath = path.join(root, 'server', 'data', 'freeapi.db');
const gatewayRequire = createRequire(path.join(root, 'server', 'package.json'));
const Database = gatewayRequire('better-sqlite3');
const database = new Database(databasePath, { readonly: true });
const credential = database.prepare("SELECT value FROM settings WHERE key = 'unified_api_key'").get()?.value || '';
database.close();
process.stdout.write(credential);
