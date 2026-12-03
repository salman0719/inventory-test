import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { databaseUrl, loadEnv } from "../../db/env";
import { getDashboard } from "../../src/lib/dashboard";
import {
  getProductPanel,
  listProducts,
  updateProduct,
} from "../../src/lib/products";
import {
  getPurchaseOrdersPage,
  type PurchaseOrderSummary,
} from "../../src/lib/purchase-orders";
import { getStockReport } from "../../src/lib/reports";
import { getOrderStatusReport } from "../../src/lib/reports";
import { getStockSummary } from "../../src/lib/stock";

/**
 * Decision 0018, at the layer that matters: a staff read must not receive the
 * money column at all, and a staff update must not overwrite the stored prices.
 *
 * These call the application's own query functions as `authenticated`, so a policy
 * or SQL change that reintroduces the column fails here rather than in a screenshot.
 */
loadEnv();
const pool = new Pool({ connectionString: databaseUrl(), max: 4 });

const suffix = randomUUID().slice(0, 8);

const ids = {
  business: randomUUID(),
  owner: randomUUID(),
  staff: randomUUID(),
  category: randomUUID(),
  supplier: randomUUID(),
  product: randomUUID(),
  order: randomUUID(),
};

beforeAll(async () => {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(
      `insert into businesses (id, name, business_type)
       values ($1, 'Roles Cafe', 'cafe')`,
      [ids.business],
    );
    await client.query(
      `insert into auth.users (id, email) values
         ($1, $2), ($3, $4)`,
      [
        ids.owner,
        `roles-owner-${suffix}@test.invalid`,
        ids.staff,
        `roles-staff-${suffix}@test.invalid`,
      ],
    );
    await client.query(
      `insert into business_members (business_id, user_id, role)
       values ($1, $2, 'owner'), ($1, $3, 'staff')`,
      [ids.business, ids.owner, ids.staff],
    );
    await client.query(
      `insert into categories (id, business_id, name)
       values ($1, $2, 'Produce')`,
      [ids.category, ids.business],
    );
    await client.query(
      `insert into suppliers (id, business_id, name)
       values ($1, $2, 'Fresh Fields')`,
      [ids.supplier, ids.business],
    );
    await client.query(
      `insert into products
         (id, business_id, category_id, name, sku, unit_of_measure,
          cost_price, selling_price, reorder_level)
       values ($1, $2, $3, 'Tomatoes', $4, 'kg', 12.50, 20.00, 0)`,
      [ids.product, ids.business, ids.category, `ROLE-${suffix}`],
    );
    await client.query(
      `insert into product_suppliers
         (business_id, product_id, supplier_id, is_default)
       values ($1, $2, $3, true)`,
      [ids.business, ids.product, ids.supplier],
    );
    await client.query(
      `insert into stock_movements
         (business_id, product_id, movement_type, quantity_delta, reason,
          created_by)
       values ($1, $2, 'opening', 10, 'Opening balance', $3)`,
      [ids.business, ids.product, ids.owner],
    );
    await client.query(
      `insert into purchase_orders
         (id, business_id, supplier_id, order_number, status)
       values ($1, $2, $3, 'PO-9001', 'ordered')`,
      [ids.order, ids.business, ids.supplier],
    );
    await client.query(
      `insert into purchase_order_lines
         (business_id, purchase_order_id, product_id, quantity_ordered,
          unit_cost)
       values ($1, $2, $3, 4, 12.50)`,
      [ids.business, ids.order, ids.product],
    );
    await client.query("commit");
  } finally {
    client.release();
  }
});

afterAll(async () => {
  await pool.query("delete from businesses where id = $1", [ids.business]);
  await pool.query("delete from auth.users where id = any($1::uuid[])", [
    [ids.owner, ids.staff],
  ]);
  await pool.end();
});

describe("owner-only prices", () => {
  it("omits cost and selling price from a staff product query", async () => {
    const owner = await listProducts(ids.owner, ids.business, {
      canSeePrices: true,
    });
    const staff = await listProducts(ids.staff, ids.business, {
      canSeePrices: false,
    });
    // The safe default: a caller that forgets the flag gets no money either.
    const staffDefault = await listProducts(ids.staff, ids.business);

    expect(owner.products[0]?.costPrice).toBe("12.50");
    expect(owner.products[0]?.sellingPrice).toBe("20.00");
    expect(staff.products[0]?.costPrice).toBeNull();
    expect(staff.products[0]?.sellingPrice).toBeNull();
    expect(staffDefault.products[0]?.costPrice).toBeNull();
  });

  it("leaves the panel's price history empty for staff", async () => {
    const owner = await getProductPanel(ids.owner, ids.business, {
      mode: "detail",
      productId: ids.product,
      canSeePrices: true,
    });
    const staff = await getProductPanel(ids.staff, ids.business, {
      mode: "detail",
      productId: ids.product,
      canSeePrices: false,
    });

    expect(owner.product?.costPrice).toBe("12.50");
    expect(staff.product?.costPrice).toBeNull();
    expect(staff.price.entries).toEqual([]);
  });

  it("keeps stored prices when a staff edit posts different ones", async () => {
    const updated = await updateProduct(
      ids.staff,
      ids.business,
      ids.product,
      {
        name: "Tomatoes, truss",
        sku: `ROLE-${suffix}`,
        barcode: null,
        supplierSku: null,
        categoryId: ids.category,
        supplierId: ids.supplier,
        unitOfMeasure: "kg",
        costPrice: "999.00",
        sellingPrice: "999.00",
        reorderLevel: "0",
        targetStockLevel: null,
        description: null,
      },
      { preservePrices: true },
    );

    expect(updated).toBe(true);

    const stored = await pool.query<{
      name: string;
      cost_price: string;
      selling_price: string;
    }>(
      `select name, cost_price::text, selling_price::text
         from products where id = $1`,
      [ids.product],
    );
    expect(stored.rows[0]?.name).toBe("Tomatoes, truss");
    expect(stored.rows[0]?.cost_price).toBe("12.50");
    expect(stored.rows[0]?.selling_price).toBe("20.00");
  });

  it("returns a null stock value to staff and a real one to the owner", async () => {
    const owner = await getStockSummary(ids.owner, ids.business, {
      canSeePrices: true,
    });
    const staff = await getStockSummary(ids.staff, ids.business, {
      canSeePrices: false,
    });

    expect(owner.stockValue).toBe("125.00");
    expect(staff.stockValue).toBeNull();
  });

  it("omits the report money columns for staff", async () => {
    const ownerStock = await getStockReport(ids.owner, ids.business, {
      canSeePrices: true,
    });
    const staffStock = await getStockReport(ids.staff, ids.business, {
      canSeePrices: false,
    });
    const ownerOrders = await getOrderStatusReport(ids.owner, ids.business, {
      canSeePrices: true,
    });
    const staffOrders = await getOrderStatusReport(ids.staff, ids.business, {
      canSeePrices: false,
    });

    expect(ownerStock.rows[0]?.unitCost).toBe("12.50");
    expect(ownerStock.rows[0]?.stockValue).toBe("125.00");
    expect(staffStock.rows[0]?.unitCost).toBeNull();
    expect(staffStock.rows[0]?.stockValue).toBeNull();

    expect(ownerOrders.rows[0]?.totalValue).toBe("50.00");
    expect(ownerOrders.rows[0]?.outstandingValue).toBe("50.00");
    expect(staffOrders.rows[0]?.totalValue).toBeNull();
    expect(staffOrders.rows[0]?.outstandingValue).toBeNull();
  });

  it("omits the order value from the list and the dashboard for staff", async () => {
    const ownerPage = await getPurchaseOrdersPage(ids.owner, ids.business, {
      canSeePrices: true,
    });
    const staffPage = await getPurchaseOrdersPage(ids.staff, ids.business, {
      canSeePrices: false,
    });
    const ownerOrder: PurchaseOrderSummary | undefined = ownerPage.orders[0];
    const staffOrder = staffPage.orders[0];

    expect(ownerOrder?.totalValue).toBe("50.00");
    expect(ownerPage.summary.onOrderValue).toBe("50.00");
    expect(staffOrder?.totalValue).toBeNull();
    expect(staffPage.summary.onOrderValue).toBeNull();

    const ownerDashboard = await getDashboard(ids.owner, ids.business, true);
    const staffDashboard = await getDashboard(ids.staff, ids.business, false);

    expect(ownerDashboard.summary.stockValue).toBe("125.00");
    expect(ownerDashboard.summary.onOrderValue).toBe("50.00");
    expect(staffDashboard.summary.stockValue).toBeNull();
    expect(staffDashboard.summary.onOrderValue).toBeNull();
  });
});
