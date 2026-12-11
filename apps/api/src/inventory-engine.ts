import { Injectable } from "@nestjs/common";
import { Prisma, InventoryLayer } from "@prisma/client";
import { dec, money, Rounding } from "./purchase-money";
import { fail } from "./errors";
export type Tx = Prisma.TransactionClient;
export type StockContext = {
  tenantId: string;
  storeId: string;
  businessDate: Date;
  action: string;
  documentId?: string;
  sourceEventId?: string;
};
@Injectable()
export class InventoryEngine {
  async reference(
    tx: Tx,
    tenantId: string,
    storeId: string,
    id: string,
    kind: string,
  ) {
    const row = await tx.masterRecord.findFirst({
      where: { tenantId, storeId, id, kind, active: true },
    });
    if (!row)
      fail("INVALID_REFERENCE", "库存基础资料不存在、停用或不属于对应门店");
    return { ...row, data: row.data as Record<string, string> };
  }
  async policy(tx: Tx, storeId: string) {
    const store = await tx.store.findUniqueOrThrow({ where: { id: storeId } });
    const policy = await tx.purchasePolicy.findUnique({ where: { storeId } });
    if (!policy) fail("POLICY_REQUIRED", "请先明确门店金额舍入配置");
    return { currency: store.currency, rounding: policy.rounding as Rounding };
  }
  async add(
    tx: Tx,
    c: StockContext,
    data: {
      warehouseId: string;
      itemId: string;
      quantity: string;
      cost: string;
      purchaseLineId?: string;
      sourceLayerId?: string;
      batchCode?: string | null;
      expiresAt?: Date | null;
      acquiredAt?: Date;
    },
  ) {
    const q = dec(data.quantity),
      cost = dec(data.cost);
    if (
      q.lte(0) ||
      cost.lt(0) ||
      q.decimalPlaces() > 6 ||
      q.gte("1000000000000000000")
    )
      fail("INVALID_STOCK", "库存数量或金额无效");
    const layer = await tx.inventoryLayer.create({
      data: {
        tenantId: c.tenantId,
        storeId: c.storeId,
        documentId: c.documentId,
        ...data,
        remaining: q,
        remainingCost: cost,
      },
    });
    await this.entry(tx, c, layer, q, cost);
    return layer;
  }
  async entry(
    tx: Tx,
    c: StockContext,
    layer: InventoryLayer,
    quantity: Prisma.Decimal.Value,
    cost: Prisma.Decimal.Value,
  ) {
    return tx.inventoryEntry.create({
      data: {
        ...c,
        warehouseId: layer.warehouseId,
        itemId: layer.itemId,
        layerId: layer.id,
        quantity: dec(quantity),
        cost: dec(cost),
      },
    });
  }
  async takeLayer(
    tx: Tx,
    c: StockContext,
    layer: InventoryLayer,
    q: Prisma.Decimal,
    explicitCost?: Prisma.Decimal,
  ) {
    if (q.lte(0) || q.gt(layer.remaining))
      fail("INSUFFICIENT_STOCK", "来源库存不足，不能出库");
    const policy = await this.policy(tx, c.storeId);
    const cost = q.eq(layer.remaining)
      ? dec(layer.remainingCost)
      : explicitCost ||
        money(
          dec(layer.remainingCost).mul(q).div(layer.remaining),
          policy.currency,
          policy.rounding,
        );
    if (cost.lt(0) || cost.gt(layer.remainingCost))
      fail("COST_DEPENDENCY", "库存金额已有后续变动，请通过当前库存差异处理");
    await tx.inventoryLayer.update({
      where: { id: layer.id },
      data: { remaining: { decrement: q }, remainingCost: { decrement: cost } },
    });
    if (layer.purchaseLineId)
      await tx.purchaseLine.update({
        where: { id: layer.purchaseLineId },
        data: { remainingQuantity: { decrement: q } },
      });
    const entry = await this.entry(tx, c, layer, q.neg(), cost.neg());
    return { layer, quantity: q, cost, entryId: entry.id };
  }
  async take(
    tx: Tx,
    c: StockContext,
    warehouseId: string,
    itemId: string,
    quantity: string,
  ) {
    const layers = await tx.inventoryLayer.findMany({
      where: {
        tenantId: c.tenantId,
        storeId: c.storeId,
        warehouseId,
        itemId,
        remaining: { gt: 0 },
      },
      orderBy: [{ acquiredAt: "asc" }, { id: "asc" }],
    });
    let remaining = dec(quantity);
    if (
      remaining.lte(0) ||
      layers.reduce((v, l) => v.plus(l.remaining), dec(0)).lt(remaining)
    )
      fail("INSUFFICIENT_STOCK", "仓库库存不足，所有出库均禁止负库存");
    const portions = [];
    for (const layer of layers) {
      if (remaining.isZero()) break;
      const q = Prisma.Decimal.min(remaining, layer.remaining);
      portions.push(await this.takeLayer(tx, c, layer, q));
      remaining = remaining.minus(q);
    }
    return portions;
  }
  async balance(
    tx: Tx,
    tenantId: string,
    storeId: string,
    warehouseId: string,
    itemId: string,
  ) {
    const v = await tx.inventoryLayer.aggregate({
      where: { tenantId, storeId, warehouseId, itemId },
      _sum: { remaining: true, remainingCost: true },
    });
    return {
      quantity: dec(v._sum.remaining || 0),
      cost: dec(v._sum.remainingCost || 0),
    };
  }
}
