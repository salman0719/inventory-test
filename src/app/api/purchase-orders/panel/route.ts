import { randomUUID } from "node:crypto";
import { getActiveBusiness } from "@/lib/businesses";
import {
  canManageOrders,
  canSeePrices,
  canWriteStock,
} from "@/lib/permissions";
import {
  orderPanelRequestSchema,
  type OrderPanelPayload,
} from "@/lib/order-panel";
import { signOrderPhotoUrls } from "@/lib/order-photos";
import { quantityField } from "@/lib/purchase-order-input";
import { getOrderPanel } from "@/lib/purchase-orders";
import { getSessionUser } from "@/lib/session";

/**
 * One order panel, as JSON, for a row click that must not re-render the list.
 *
 * An `edit` request for an order that is no longer a draft falls back to the detail
 * view rather than opening an editor the actions would refuse.
 */
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return Response.json(
      { error: "Sign in to open purchase orders." },
      { status: 401 },
    );
  }

  const { active } = await getActiveBusiness(user.id);
  if (!active) {
    return Response.json(
      { error: "No business is selected." },
      { status: 404 },
    );
  }

  const params = new URL(request.url).searchParams;
  const parsed = orderPanelRequestSchema.safeParse({
    mode: params.get("mode") ?? "detail",
    id: params.get("order") ?? "",
    saved: params.get("saved") ?? "",
  });

  if (!parsed.success) {
    return Response.json(
      { error: "Unsupported panel request." },
      { status: 400 },
    );
  }

  const { mode, id: orderId, saved } = parsed.data;
  const canViewValues = canSeePrices(active.role);
  const canManage = canManageOrders(active.role);
  const {
    mode: resolvedMode,
    detail,
    options,
    photos: storedPhotos,
  } = await getOrderPanel(user.id, active.id, {
    mode,
    orderId,
    canSeePrices: canViewValues,
    canManageOrders: canManage,
  });
  const editingDraft = resolvedMode === "edit";

  const defaults =
    options === null
      ? null
      : editingDraft && detail
        ? {
            id: detail.order.id,
            supplierId: detail.order.supplierId,
            expectedDeliveryAt: detail.order.expectedDeliveryAt ?? "",
            notes: detail.order.notes ?? "",
            lines: detail.lines.map((line) => ({
              productId: line.productId,
              quantity: quantityField(line.quantityOrdered),
              unitCost: line.unitCost ?? "0",
            })),
          }
        : {
            id: "",
            supplierId: "",
            expectedDeliveryAt: "",
            notes: "",
            lines: [],
          };

  // Signed per panel open: a URL is never stored, so a stale link cannot outlive
  // the session that asked for it.
  const photos = await signOrderPhotoUrls(storedPhotos);

  const payload: OrderPanelPayload = {
    mode: resolvedMode,
    detail,
    photos,
    options,
    defaults,
    currency: active.currencyCode,
    canViewValues,
    canManage,
    canReceive: canWriteStock(active.role),
    saved: resolvedMode === "detail" ? saved : "",
    idempotencyKey: randomUUID(),
  };

  return Response.json(payload, {
    headers: { "cache-control": "private, no-store" },
  });
}
