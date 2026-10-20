import pg from "pg"
import { readFileSync } from "node:fs"
const env = readFileSync("/home/z/my-project/.env.local", "utf8")
const get = (k) => { const l = env.split("\n").find((x) => x.startsWith(k + "=")); return l ? l.slice(k.length + 1).trim().replace(/^"|"$/g, "") : "" }
const cs = get("SUPABASE_SESSION_POOLER")
const pool = new pg.Pool({ connectionString: cs, max: 2, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 8000, query_timeout: 20000 })
const sql = process.argv[2]
try { const { rows } = await pool.query(sql); console.log(JSON.stringify(rows, null, 1)) } catch (e) { console.error("ERR:", e.message); process.exit(1) } finally { await pool.end() }
