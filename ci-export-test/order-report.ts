import type { FastifyInstance } from 'fastify';
import { desc, eq } from 'drizzle-orm';
import { db } from './db.js';
import { orders, customers } from './schema.js';

/** GET /reports/orders: the 50 newest orders with their customer, one joined query. */
export async function orderReportRoutes(app: FastifyInstance) {
  app.get('/reports/orders', async () => {
    const started = Date.now();
    // All columns of both tables, although the page shows only id, total and customer name.
    const rows = await db
      .select()
      .from(orders)
      .innerJoin(customers, eq(customers.id, orders.customerId))
      .orderBy(desc(orders.createdAt))
      .limit(50);
    const regions = await db.select().from(customers).where(eq(customers.region, 'EU')).limit(200);
    return { rows, regions, ms: Date.now() - started };
  });
}
