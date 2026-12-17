import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { db } from './db.js';
import { orders, customers, orderItems } from './schema.js';

/** GET /reports/orders: every order with its customer and items. Called on each dashboard load. */
export async function orderReportRoutes(app: FastifyInstance) {
  app.get('/reports/orders', async () => {
    const allOrders = await db.select().from(orders);
    const report = [];
    for (const order of allOrders) {
      const [customer] = await db.select().from(customers).where(eq(customers.id, order.customerId));
      const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
      for (const item of items) {
        const res = await fetch(`https://prices.example.com/sku/${item.sku}`);
        report.push({ order, customer, item, price: await res.json() });
      }
    }
    return report;
  });
}
