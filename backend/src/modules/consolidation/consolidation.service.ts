import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { AuthorizationError, ConflictError, NotFoundError, ValidationError } from '../../utils/errors';

type Allocation = { id: string; orderItemId: string; poId: string; unit: 'piece'; required: number };
type Receipt = { received: number; accepted: number; rejected: number };
function hash(value: unknown): string { return createHash('sha256').update(JSON.stringify(value)).digest('hex'); }
function integer(n: number): boolean { return Number.isSafeInteger(n) && n >= 0 && n <= 2147483647; }
const closed = ['cancelled', 'shipped', 'delivered', 'completed'];

/** Local receipt/review candidate. userId must come from authenticated server context.
 * No carrier, shipment, payment, parent-status writes or capability assignment API.
 */
export class ConsolidationService {
  /** Uniform refusal: identical for an unlinked order, an order of another hub, a missing capability,
   * a disabled hub, a deleted user and a nonexistent order. It never names an order or hub. */
  private denied(): never { throw new NotFoundError('Consolidation order'); }

  /** Locks in one fixed order: order row, link row, hub, capability. The hub comes from the
   * order's link row; a hub id sent by the caller is only compared with it, never trusted. */
  private async resolveHub(tx: Prisma.TransactionClient, orderId: string, userId: string, requestedHubId: string | undefined, action: 'plan' | 'receive' | 'read') {
    await tx.$queryRaw`SELECT id FROM orders WHERE id=${orderId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM consolidation_hub_orders WHERE "orderId"=${orderId} FOR UPDATE`;
    const link = await tx.consolidationHubOrder.findUnique({where:{orderId}});
    const user = await tx.user.findUnique({where:{id:userId},select:{id:true,role:true}});
    if (!user || !link || (requestedHubId !== undefined && requestedHubId !== link.hubId)) this.denied();
    const hubId = link!.hubId;
    await tx.$queryRaw`SELECT id FROM consolidation_hubs WHERE id=${hubId} FOR UPDATE`;
    const hub = await tx.consolidationHub.findUnique({where:{id:hubId}});
    if (!hub?.enabled) this.denied();
    // Existing rule kept: ADMIN alone is insufficient. Every operational action needs the explicit capability.
    {
      await tx.$queryRaw`SELECT id FROM consolidation_capabilities WHERE "userId"=${userId} AND "hubId"=${hubId} FOR UPDATE`;
      const cap = await tx.consolidationCapability.findUnique({where:{userId_hubId:{userId,hubId}}});
      const ok = action === 'plan' ? cap?.canPlan : cap?.canReceive; // 'read' needs canReceive, as before
      if (!ok) this.denied();
    }
    return {hubId, link: link!};
  }
  private async context(tx: Prisma.TransactionClient, orderId: string, userId: string, requestedHubId: string | undefined, action: 'plan' | 'receive' | 'read') {
    const {hubId} = await this.resolveHub(tx, orderId, userId, requestedHubId, action);
    const hub = await tx.consolidationHub.findUniqueOrThrow({where:{id:hubId}});
    // Lock current source rows too: ordinary item/PO updates need not cooperate
    // with the parent-order protocol. New item/PO inserts reference the locked order.
    await tx.$queryRaw`SELECT id FROM order_items WHERE "orderId"=${orderId} ORDER BY id FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM purchase_orders WHERE "orderId"=${orderId} ORDER BY id FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM designs WHERE id IN (SELECT "designId" FROM order_items WHERE "orderId"=${orderId}) ORDER BY id FOR SHARE`;
    const designs = await tx.design.findMany({where:{orderItems:{some:{orderId}}},orderBy:{id:'asc'},select:{id:true,designData:true,lifecycleStatus:true,approvedAt:true,updatedAt:true}});
    const order = await tx.order.findUnique({where:{id:orderId},include:{items:{orderBy:{id:'asc'}},purchaseOrders:{orderBy:{id:'asc'}}}});
    if (!order) throw new NotFoundError('Order');
    if (closed.includes(order.status)) throw new ConflictError('Order closed for consolidation');
    const sourceHash = hash({designs,items:order.items.map(i=>({id:i.id,quantity:i.quantity,productType:i.productType,productId:i.productId,variantId:i.variantId,config:i.config,designId:i.designId,dimensions:i.dimensions,material:i.material,color:i.color,finish:i.finish})),pos:order.purchaseOrders.map(p=>({id:p.id,vendorId:p.vendorId,status:p.status,productType:p.productType,printFileUrl:p.printFileUrl,dielineFileUrl:p.dielineFileUrl,specsFileUrl:p.specsFileUrl})),approvedAt:order.approvedAt});
    return {order,hub,sourceHash};
  }
  private async manifestContext(tx: Prisma.TransactionClient, orderId: string, userId: string) {
    const context = await this.context(tx,orderId,userId,undefined,'receive');
    const manifest = await tx.consolidationManifest.findUnique({where:{orderId}});
    // A manifest left behind by a hub move answers exactly like "no manifest": the new hub learns nothing about the old one.
    if (!manifest || manifest.hubId !== context.hub.id) throw new NotFoundError('Consolidation manifest');
    if (manifest.hubRevision !== context.hub.revision || manifest.sourceHash !== context.sourceHash)
      throw new ConflictError('Manifest source or hub changed; explicit replanning required');
    return {...context,manifest};
  }
  async snapshot(orderId:string,userId:string,hubId:string,after=0,limit=50) {
    if(!integer(after) || !Number.isInteger(limit) || limit<1 || limit>100) throw new ValidationError('Invalid receipt page');
    return prisma.$transaction(async tx=>{
      const {order,hub,sourceHash}=await this.context(tx,orderId,userId,hubId,'read');
      const manifest=await tx.consolidationManifest.findUnique({where:{orderId}});
      // After a hub move the old manifest is stale: it is not shown through the new hub.
      const visible=manifest && manifest.hubId===hubId ? manifest : null;
      const current=!!visible && visible.hubRevision===hub.revision && visible.sourceHash===sourceHash;
      const receipts=visible ? await tx.consolidationReceiptEvent.findMany({where:{manifestId:visible.id,receiptRevision:{gt:after}},take:limit+1,orderBy:{receiptRevision:'asc'},select:{id:true,manifestRevision:true,receiptRevision:true,allocationId:true,snapshot:true,createdAt:true}}):[];
      return {orderId,hubId,hubRevision:hub.revision,
        items:order.items.map(i=>({id:i.id,quantity:i.quantity,productType:i.productType})),
        purchaseOrders:order.purchaseOrders.map(p=>({id:p.id,status:p.status,productType:p.productType})),
        manifest:visible?{id:visible.id,revision:visible.revision,receiptRevision:visible.receiptRevision,allocations:visible.allocations,current}:null,receipts:receipts.slice(0,limit),receiptPage:{after,hasMore:receipts.length>limit,nextAfter:receipts.length>limit?receipts[limit-1].receiptRevision:null}};
    });
  }
  async plan(orderId: string, userId: string, hubId: string, expectedRevision: number, allocations: Allocation[]) {
    return prisma.$transaction(async tx=>{
      const {order,hub,sourceHash} = await this.context(tx,orderId,userId,hubId,'plan');
      const existing = await tx.consolidationManifest.findUnique({where:{orderId}});
      if (expectedRevision !== (existing?.revision ?? 0)) throw new ConflictError('Manifest revision changed');
      if (!Array.isArray(allocations) || !allocations.length) throw new ValidationError('Explicit allocations required');
      const ids = new Set<string>(), totals = new Map<string,number>();
      for (const allocation of allocations) {
        const item = order.items.find(i=>i.id===allocation.orderItemId);
        const po = order.purchaseOrders.find(p=>p.id===allocation.poId);
        if (!allocation.id || ids.has(allocation.id) || allocation.unit !== 'piece' || !integer(allocation.required) || allocation.required===0
          || !item || !po || po.status !== 'confirmed' || po.productType !== item.productType)
          throw new ValidationError('Allocation must identify a current item and confirmed same-order PO with matching product type');
        ids.add(allocation.id);totals.set(item.id,(totals.get(item.id)??0)+allocation.required);
      }
      if (!order.items.length || order.items.some(i=>!integer(i.quantity) || i.quantity===0 || totals.get(i.id)!==i.quantity))
        throw new ValidationError('Allocations must cover exactly every server-read ordered quantity');
      const data={hubId,hubRevision:hub.revision,sourceHash,allocations:allocations.map(a=>({id:a.id,orderItemId:a.orderItemId,poId:a.poId,unit:a.unit,required:a.required})) as Prisma.InputJsonValue,createdBy:userId};
      if (existing) return tx.consolidationManifest.update({where:{id:existing.id},data:{...data,revision:{increment:1}}});
      return tx.consolidationManifest.create({data:{...data,orderId}});
    });
  }
  async recordReceipt(orderId: string, userId: string, input: {manifestRevision:number; receiptRevision:number; allocationId:string; eventKey:string; counts:Receipt; reason:string}) {
    return prisma.$transaction(async tx=>{
      const {manifest}=await this.manifestContext(tx,orderId,userId);
      if (!/^[A-Za-z0-9._:-]{16,128}$/.test(input.eventKey) || !input.reason?.trim() || input.reason.length>1000)
        throw new ValidationError('Stable event key and correction/review reason required');
      const requestHash=hash({actor:userId,manifestRevision:input.manifestRevision,receiptRevision:input.receiptRevision,allocationId:input.allocationId,eventKey:input.eventKey,counts:{received:input.counts?.received,accepted:input.counts?.accepted,rejected:input.counts?.rejected},reason:input.reason});
      const prior=await tx.consolidationReceiptEvent.findUnique({where:{manifestId_eventKey:{manifestId:manifest.id,eventKey:input.eventKey}}});
      if (prior) { if (prior.requestHash!==requestHash) throw new ConflictError('Event key reused with different facts'); return prior; }
      if (manifest.revision!==input.manifestRevision || manifest.receiptRevision!==input.receiptRevision)
        throw new ConflictError('Receipt or manifest revision changed');
      const entry=(manifest.allocations as unknown as Allocation[]).find(a=>a.id===input.allocationId);
      const c=input.counts;
      if (!entry || !c || ![c.received,c.accepted,c.rejected].every(integer) || c.accepted+c.rejected>c.received)
        throw new ValidationError('Valid allocation receipt/review counts required');
      const next=manifest.receiptRevision+1;
      const event=await tx.consolidationReceiptEvent.create({data:{manifestId:manifest.id,manifestRevision:manifest.revision,receiptRevision:next,eventKey:input.eventKey,requestHash,actorId:userId,allocationId:entry.id,snapshot:{...entry,...c},reason:input.reason.trim()}});
      await tx.consolidationManifest.update({where:{id:manifest.id},data:{receiptRevision:next}});
      return event;
    });
  }
  private async blockers(tx: Prisma.TransactionClient, manifest: {id:string;revision:number;allocations:Prisma.JsonValue}) {
    const events=await tx.consolidationReceiptEvent.findMany({where:{manifestId:manifest.id,manifestRevision:manifest.revision},orderBy:{receiptRevision:'desc'}});
    const blockers:string[]=[];
    for (const entry of manifest.allocations as unknown as Allocation[]) {
      const event=events.find(e=>e.allocationId===entry.id);
      const receipt=event?.snapshot as unknown as Receipt | undefined;
      if (!receipt) {blockers.push('parts_missing');continue;}
      if (receipt.rejected>0) blockers.push('rejected_parts');
      if (receipt.received>entry.required) blockers.push('overreceipt_requires_reconciliation');
      if (receipt.received<entry.required || receipt.accepted!==entry.required) blockers.push('parts_not_fully_accepted');
    }
    return [...new Set(blockers)];
  }
  async confirm(orderId:string,userId:string,expected:{manifestRevision:number;receiptRevision:number}) {
    return prisma.$transaction(async tx=>{
      const {manifest}=await this.manifestContext(tx,orderId,userId);
      if (manifest.revision!==expected.manifestRevision || manifest.receiptRevision!==expected.receiptRevision)
        throw new ConflictError('Confirmation snapshot changed');
      const blockers=await this.blockers(tx,manifest);
      if (blockers.length) throw new ConflictError(`Consolidation blocked: ${blockers.join(', ')}`);
      return tx.consolidationConfirmation.upsert({where:{manifestId_manifestRevision_receiptRevision:{manifestId:manifest.id,manifestRevision:manifest.revision,receiptRevision:manifest.receiptRevision}},update:{},create:{manifestId:manifest.id,manifestRevision:manifest.revision,receiptRevision:manifest.receiptRevision,sourceHash:manifest.sourceHash,hubRevision:manifest.hubRevision,actorId:userId}});
    });
  }
  async inspectEligibility(orderId:string,userId:string) {
    return prisma.$transaction(async tx=>{
      const {manifest}=await this.manifestContext(tx,orderId,userId);
      const blockers=await this.blockers(tx,manifest);
      const confirmation=await tx.consolidationConfirmation.findUnique({where:{manifestId_manifestRevision_receiptRevision:{manifestId:manifest.id,manifestRevision:manifest.revision,receiptRevision:manifest.receiptRevision}}});
      if (!confirmation) blockers.push('team_confirmation_required');
      else {
        const confirmer=await tx.consolidationCapability.findUnique({where:{userId_hubId:{userId:confirmation.actorId,hubId:manifest.hubId}}});
        if (!confirmer?.canReceive) blockers.push('confirming_capability_revoked');
      }
      return {eligible:blockers.length===0,blockers,manifestRevision:manifest.revision,receiptRevision:manifest.receiptRevision};
    });
  }
}

const AUDIT_KIND = 'consolidation_hub_link';
const SHIPPING_STARTED = ['ready_to_ship', 'shipped', 'delivered', 'completed', 'cancelled'];
export type BackfillReport = {linked: number; alreadyLinked: number; conflicting: number; missing: number};

export class ConsolidationLinkService {
  /** Role comes from the database row. A JWT claim is never used here. */
  private async requireAdmin(tx: Prisma.TransactionClient, actorId: string) {
    const actor = await tx.user.findUnique({where:{id:actorId},select:{id:true,role:true}});
    if (!actor || actor.role !== 'ADMIN') throw new AuthorizationError('Administrator required');
  }
  private async audit(tx: Prisma.TransactionClient, actorId: string, orderId: string, details: Record<string, unknown>) {
    // Existing enum value on purpose: no enum migration. The kind tag identifies these rows.
    await tx.auditLog.create({data:{userId:actorId,action:'PERMISSION_CHANGED',resource:`order:${orderId}`,details:{kind:AUDIT_KIND,...details} as Prisma.InputJsonValue}});
  }
  private reasonOf(reason: unknown): string {
    if (typeof reason !== 'string' || !reason.trim() || reason.length > 1000) throw new ValidationError('A reason is required');
    return reason.trim();
  }
  async link(actorId: string, orderId: string, hubId: string, reason: string) {
    const why = this.reasonOf(reason);
    return prisma.$transaction(async tx => {
      await this.requireAdmin(tx, actorId);
      await tx.$queryRaw`SELECT id FROM orders WHERE id=${orderId} FOR UPDATE`;
      if (!(await tx.order.findUnique({where:{id:orderId},select:{id:true}}))) throw new NotFoundError('Order');
      await tx.$queryRaw`SELECT id FROM consolidation_hub_orders WHERE "orderId"=${orderId} FOR UPDATE`;
      if (await tx.consolidationHubOrder.findUnique({where:{orderId}})) throw new ConflictError('Order is already linked to a hub; use an explicit move');
      await tx.$queryRaw`SELECT id FROM consolidation_hubs WHERE id=${hubId} FOR UPDATE`;
      if (!(await tx.consolidationHub.findUnique({where:{id:hubId}}))) throw new NotFoundError('Hub');
      const created = await tx.consolidationHubOrder.create({data:{orderId,hubId,linkedBy:actorId,reason:why,source:'ADMIN'}});
      await tx.consolidationLinkQuarantine.updateMany({where:{orderId,status:'OPEN'},data:{status:'RESOLVED',resolvedAt:new Date()}});
      await this.audit(tx, actorId, orderId, {oldHubId:null,newHubId:hubId,reason:why,linkRevision:created.revision});
      return created;
    });
  }
  async move(actorId: string, orderId: string, toHubId: string, expectedRevision: number, reason: string, confirmReplan: boolean) {
    const why = this.reasonOf(reason);
    return prisma.$transaction(async tx => {
      await this.requireAdmin(tx, actorId);
      await tx.$queryRaw`SELECT id FROM orders WHERE id=${orderId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM consolidation_hub_orders WHERE "orderId"=${orderId} FOR UPDATE`;
      const link = await tx.consolidationHubOrder.findUnique({where:{orderId}});
      if (!link) throw new NotFoundError('Hub link');
      if (link.revision !== expectedRevision) throw new ConflictError('Hub link revision changed');
      if (link.hubId === toHubId) throw new ConflictError('Order is already in that hub');
      await tx.$queryRaw`SELECT id FROM consolidation_hubs WHERE id IN (${link.hubId},${toHubId}) ORDER BY id FOR UPDATE`;
      if (!(await tx.consolidationHub.findUnique({where:{id:toHubId}}))) throw new NotFoundError('Hub');
      const order = await tx.order.findUniqueOrThrow({where:{id:orderId},select:{status:true}});
      const shipment = await tx.shipment.findUnique({where:{orderId},select:{id:true}});
      if (SHIPPING_STARTED.includes(order.status) || shipment) throw new ConflictError('Order has started shipping or is closed; hub cannot be changed here');
      const manifest = await tx.consolidationManifest.findUnique({where:{orderId}});
      if (manifest) {
        const receipts = await tx.consolidationReceiptEvent.count({where:{manifestId:manifest.id}});
        const confirmations = await tx.consolidationConfirmation.count({where:{manifestId:manifest.id}});
        if (receipts > 0 || confirmations > 0) throw new ConflictError('Manifest already has receipts or confirmations; hub cannot be changed');
        if (!confirmReplan) throw new ConflictError('Order has a manifest; moving it makes the manifest stale and requires explicit replanning (confirmReplan)');
      }
      const moved = await tx.consolidationHubOrder.update({where:{id:link.id},data:{hubId:toHubId,linkedBy:actorId,reason:why,source:'ADMIN',revision:{increment:1}}});
      await this.audit(tx, actorId, orderId, {oldHubId:link.hubId,newHubId:toHubId,reason:why,linkRevision:moved.revision,manifestStale:!!manifest});
      return moved;
    });
  }
  /** Idempotent. One manifest hub -> link. Manifests in different hubs -> quarantine, no link.
   * Orders without a manifest are never guessed. Re-running changes nothing. */
  async backfill(actorId: string): Promise<BackfillReport> {
    return prisma.$transaction(async tx => {
      await this.requireAdmin(tx, actorId);
      const groups = await tx.$queryRaw<{orderId: string; hubIds: string[]}[]>`SELECT "orderId", array_agg(DISTINCT "hubId" ORDER BY "hubId") AS "hubIds" FROM consolidation_manifests GROUP BY "orderId" ORDER BY "orderId"`;
      const r: BackfillReport = {linked:0, alreadyLinked:0, conflicting:0, missing:0};
      for (const g of groups) {
        await tx.$queryRaw`SELECT id FROM orders WHERE id=${g.orderId} FOR UPDATE`;
        if (g.hubIds.length !== 1) {
          r.conflicting++;
          await tx.consolidationLinkQuarantine.upsert({where:{orderId:g.orderId},create:{orderId:g.orderId,hubIds:g.hubIds,reason:'manifests in different hubs'},update:{}});
          continue;
        }
        if (await tx.consolidationHubOrder.findUnique({where:{orderId:g.orderId}})) { r.alreadyLinked++; continue; }
        await tx.consolidationHubOrder.create({data:{orderId:g.orderId,hubId:g.hubIds[0],linkedBy:actorId,reason:'backfill from manifest hub',source:'BACKFILL'}});
        await this.audit(tx, actorId, g.orderId, {oldHubId:null,newHubId:g.hubIds[0],reason:'backfill from manifest hub',linkRevision:1});
        r.linked++;
      }
      const missing = await tx.$queryRaw<{n: bigint}[]>`SELECT count(*) AS n FROM orders o WHERE NOT EXISTS (SELECT 1 FROM consolidation_manifests m WHERE m."orderId"=o.id) AND NOT EXISTS (SELECT 1 FROM consolidation_hub_orders l WHERE l."orderId"=o.id)`;
      r.missing = Number(missing[0]?.n ?? 0);
      return r;
    });
  }
}
export const consolidationLinkService = new ConsolidationLinkService();
export const consolidationService=new ConsolidationService();
