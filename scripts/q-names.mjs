import { PrismaClient } from '@prisma/client'
const db = new PrismaClient()
const items = await db.$queryRawUnsafe(`SELECT id, name FROM erp_catalog_items ORDER BY id LIMIT 8`)
console.log(JSON.stringify(items, null, 1))
const quilted = await db.$queryRawUnsafe(`SELECT name FROM erp_catalog_items WHERE name LIKE '%Quilted Coat%' LIMIT 2`)
console.log(JSON.stringify(quilted, null, 1))
const count = await db.$queryRawUnsafe(`SELECT COUNT(*) as c FROM erp_catalog_items`)
console.log('total:', JSON.stringify(count))
await db.$disconnect()
