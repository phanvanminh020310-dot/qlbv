import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { config } from '../../config/env';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { AccessContext } from '../../common/types/access-context';
import { DbService } from '../../db/db.service';
import { assetAssignments, assetAttachments, assetContracts, assetGlEntries, assetIdentifiers, assetPurchaseOrders, assetPurchaseOrderLines, assetPurchaseReceipts, assetPurchaseReceiptLines, assetPurchaseOrderInspections, assetWorkOrders, assets, costCenters, legalEntities, sites, sparePartMovements, spareParts, warehouses, warehouseBins, assetApprovalSteps, assetOutbox, assetEvents, assetTransactions, assetTransactionItems } from '../../db/schema';
import { syncRunningInventories } from './asset-inventory-sync';
import { assertAssetCanReceiveLifecycleTransaction } from './asset-lifecycle-policy';
import { normalizePurchaseOrderLines, planPurchaseReceipt, purchaseOrderReceiptStatus } from './asset-procurement-domain';
const TABLES:any={entities:legalEntities,sites,costCenters,identifiers:assetIdentifiers,assignments:assetAssignments,workOrders:assetWorkOrders,contracts:assetContracts,attachments:assetAttachments,purchaseOrders:assetPurchaseOrders,purchaseReceipts:assetPurchaseReceipts,purchaseReceiptLines:assetPurchaseReceiptLines,inspections:assetPurchaseOrderInspections,spareParts,glEntries:assetGlEntries,warehouses,bins:warehouseBins,approvalSteps:assetApprovalSteps,outbox:assetOutbox};
/**
 * Các loại được ghi qua đường tạo/sửa chung. Phiếu nhận, nghiệm thu, bàn giao, bước duyệt, tệp đính kèm
 * và hàng đợi tích hợp chỉ sinh ra từ nghiệp vụ tương ứng — ghi thẳng sẽ bỏ qua kiểm soát và mất dấu vết.
 */
const WRITABLE_KINDS=new Set(['entities','sites','costCenters','identifiers','workOrders','contracts','purchaseOrders','spareParts','warehouses','bins','glEntries']);
/** Trường do hệ thống quản lý: đổi qua thao tác riêng có phân vai, không nhận từ biểu mẫu. */
const SYSTEM_FIELDS=['id','createdBy','createdAt','updatedAt','approvedBy','approvedAt','completedBy','completedAt','uploadedBy'];
function cleanInput(kind:string,body:any,mode:'create'|'update'){
 if(!WRITABLE_KINDS.has(kind))throw new NotFoundException();
 if(!body||typeof body!=='object'||Array.isArray(body))throw new BadRequestException('Dữ liệu gửi lên không hợp lệ');
 const data={...body};for(const key of SYSTEM_FIELDS)delete data[key];
 if(kind==='workOrders')for(const key of ['status','downtimeMinutes'])delete data[key];
 if(kind==='spareParts'&&mode==='update')delete data.stockQty;
 return data;
}
@Injectable() export class AssetEnterpriseService{
 constructor(private db:DbService){}
 async dashboard(){const r:any=await this.db.db.execute(sql`select (select count(*)::int from assets where deleted_at is null) assets,(select coalesce(sum(original_cost),0)::float from assets where deleted_at is null) total_cost,(select count(*)::int from asset_work_orders where status in ('OPEN','IN_PROGRESS','ON_HOLD')) open_work_orders,(select count(*)::int from asset_work_orders where status in ('OPEN','IN_PROGRESS') and sla_due_at<now()) overdue_sla,(select count(*)::int from asset_contracts where status='ACTIVE' and end_date between current_date and current_date+90) contracts_expiring,(select count(*)::int from spare_parts where stock_qty<=min_stock) low_stock,(select count(*)::int from asset_purchase_orders where status in ('DRAFT','APPROVED','PARTIALLY_RECEIVED','RECEIVING')) open_purchase_orders`).then((x:any)=>x.rows[0]);return r;}
 async purchaseOrderItems(orderId:number,executor:any=this.db.db) {
  const rows:any[]=await executor.select().from(assetPurchaseOrderLines).where(eq(assetPurchaseOrderLines.purchaseOrderId,orderId)).orderBy(asc(assetPurchaseOrderLines.lineNumber));
  return rows.map((line:any)=>({id:line.id,lineIndex:line.lineNumber-1,lineNumber:line.lineNumber,code:line.itemCode,name:line.itemName,description:line.description,quantity:line.quantity,unit:line.unit,classification:line.classification,unitCost:line.unitCost,bookId:line.bookId,categoryId:line.categoryId}));
 }
 async list(kind:string){
  const t=TABLES[kind];if(!t)throw new NotFoundException();
  if(kind==='inspections'){
   const rows:any[]=await this.db.db.select({id:assetPurchaseOrderInspections.id,assetId:assets.id,assetCode:assets.code,assetName:assets.name,serialNumber:assets.serialNumber,purchaseOrderId:assetPurchaseOrderInspections.purchaseOrderId,purchaseOrderCode:assetPurchaseOrders.code,itemName:assetPurchaseReceiptLines.itemName,receiptId:assetPurchaseOrderInspections.receiptId,attemptNo:assetPurchaseOrderInspections.attemptNo,outcome:assetPurchaseOrderInspections.outcome,checklist:assetPurchaseOrderInspections.checklist,note:assetPurchaseOrderInspections.note,createdAt:assetPurchaseOrderInspections.createdAt}).from(assetPurchaseOrderInspections).innerJoin(assets,eq(assets.id,assetPurchaseOrderInspections.assetId)).innerJoin(assetPurchaseOrders,eq(assetPurchaseOrders.id,assetPurchaseOrderInspections.purchaseOrderId)).innerJoin(assetPurchaseReceiptLines,eq(assetPurchaseReceiptLines.id,assetPurchaseOrderInspections.receiptLineId)).orderBy(asc(assetPurchaseOrderInspections.assetId),desc(assetPurchaseOrderInspections.attemptNo));
   const latest=new Map<number,any>();for(const row of rows)if(!latest.has(row.assetId))latest.set(row.assetId,row);return [...latest.values()].filter((row)=>['PENDING','REJECTED'].includes(row.outcome));
  }
  if(kind==='purchaseOrders'){
   const orders:any[]=await this.db.db.select().from(assetPurchaseOrders).orderBy(desc(assetPurchaseOrders.id)).limit(500);const ids=orders.map(x=>x.id);if(!ids.length)return orders;
   const [lines,receipts]=await Promise.all([
    this.db.db.select().from(assetPurchaseOrderLines).where(inArray(assetPurchaseOrderLines.purchaseOrderId,ids)).orderBy(asc(assetPurchaseOrderLines.purchaseOrderId),asc(assetPurchaseOrderLines.lineNumber)),
    this.db.db.select({purchaseOrderId:assetPurchaseReceipts.purchaseOrderId,lineIndex:assetPurchaseReceiptLines.lineIndex,acceptedQty:assetPurchaseReceiptLines.acceptedQty,rejectedQty:assetPurchaseReceiptLines.rejectedQty}).from(assetPurchaseReceiptLines).innerJoin(assetPurchaseReceipts,eq(assetPurchaseReceipts.id,assetPurchaseReceiptLines.receiptId)).where(inArray(assetPurchaseReceipts.purchaseOrderId,ids)),
   ]);
   const byOrder=new Map<number,any[]>();for(const line of lines){const list=byOrder.get(line.purchaseOrderId)||[];list.push({id:line.id,lineIndex:line.lineNumber-1,lineNumber:line.lineNumber,code:line.itemCode,name:line.itemName,description:line.description,quantity:line.quantity,unit:line.unit,classification:line.classification,unitCost:line.unitCost,bookId:line.bookId,categoryId:line.categoryId});byOrder.set(line.purchaseOrderId,list);}
   const summary=new Map<number,Map<number,{acceptedQty:number;rejectedQty:number}>>();for(const line of receipts){if(!summary.has(line.purchaseOrderId))summary.set(line.purchaseOrderId,new Map());const byIndex=summary.get(line.purchaseOrderId)!;const prior=byIndex.get(line.lineIndex)||{acceptedQty:0,rejectedQty:0};byIndex.set(line.lineIndex,{acceptedQty:prior.acceptedQty+line.acceptedQty,rejectedQty:prior.rejectedQty+line.rejectedQty});}
   return orders.map(order=>({...order,items:byOrder.get(order.id)||[],receiptSummary:[...(summary.get(order.id)||new Map())].map(([lineIndex,qty])=>({lineIndex,...qty}))}));
  }
  return this.db.db.select().from(t).orderBy(desc(t.id)).limit(500);
 }
 async create(kind:string,body:any,user:AccessContext){
  const t=TABLES[kind];const data=cleanInput(kind,body,'create');
  if(kind==='workOrders'&&(!Number(data.assetId)||!String(data.title||'').trim()))throw new BadRequestException('Work order cần ID tài sản và tiêu đề công việc');if(kind==='workOrders'&&!data.code)data.code=`WO-${Date.now()}`;
  if(kind==='purchaseOrders'){
   const items=normalizePurchaseOrderLines(data.items);delete data.items;data.status='DRAFT';data.approvedBy=null;data.totalAmount=Math.round(items.reduce((sum,line)=>sum+line.quantity*line.unitCost,0)*100)/100;data.createdBy=user.id;
   try{return await this.db.db.transaction(async(tx)=>{const [row]:any=await tx.insert(assetPurchaseOrders).values(data).returning();await tx.insert(assetPurchaseOrderLines).values(items.map((line,index)=>({purchaseOrderId:row.id,lineNumber:index+1,itemCode:line.code,itemName:line.name,description:line.description,quantity:line.quantity,unit:line.unit,classification:line.classification,unitCost:line.unitCost,bookId:line.bookId,categoryId:line.categoryId})));return {...row,items:await this.purchaseOrderItems(row.id,tx)};});}catch(e:any){if(e instanceof BadRequestException)throw e;throw new BadRequestException(e?.cause?.message||e?.message||'Dữ liệu không hợp lệ');}
  }
  if(kind==='workOrders')data.createdBy=user.id;if(kind==='glEntries')data.createdBy=user.id;if(kind==='attachments')data.uploadedBy=user.id;
  try{const [row]:any=await this.db.db.insert(t).values(data).returning();return row;}catch(e:any){throw new BadRequestException(e?.cause?.message||e?.message||'Dữ liệu không hợp lệ');}
 }
 async update(kind:string,id:number,body:any,user:AccessContext){
  const t=TABLES[kind];const data=cleanInput(kind,body,'update');
  if(kind==='glEntries'){const [entry]=await this.db.db.select({status:assetGlEntries.status}).from(assetGlEntries).where(eq(assetGlEntries.id,id));if(entry?.status==='POSTED')throw new ConflictException('Bút toán đã ghi sổ không sửa trực tiếp; hãy lập bút toán điều chỉnh');}
  if(!Object.keys(data).length)throw new BadRequestException('Không có thông tin nào được phép sửa trực tiếp ở đây');
  if(kind==='purchaseOrders')return this.db.db.transaction(async(tx)=>{
   const [current]=await tx.select().from(assetPurchaseOrders).where(eq(assetPurchaseOrders.id,id)).for('update');if(!current)throw new NotFoundException();if(current.status!=='DRAFT')throw new ConflictException('PO đã gửi duyệt hoặc đã phát sinh nhận hàng; không sửa trực tiếp. Hãy lập quy trình điều chỉnh PO có phê duyệt.');
   delete data.status;delete data.approvedBy;delete data.createdBy;delete data.totalAmount;const items=data.items===undefined?undefined:normalizePurchaseOrderLines(data.items);delete data.items;data.updatedAt=new Date();
   if(items){data.totalAmount=Math.round(items.reduce((sum,line)=>sum+line.quantity*line.unitCost,0)*100)/100;await tx.delete(assetPurchaseOrderLines).where(eq(assetPurchaseOrderLines.purchaseOrderId,id));await tx.insert(assetPurchaseOrderLines).values(items.map((line,index)=>({purchaseOrderId:id,lineNumber:index+1,itemCode:line.code,itemName:line.name,description:line.description,quantity:line.quantity,unit:line.unit,classification:line.classification,unitCost:line.unitCost,bookId:line.bookId,categoryId:line.categoryId})));}
   const [row]=await tx.update(assetPurchaseOrders).set(data).where(eq(assetPurchaseOrders.id,id)).returning();return {...row,items:await this.purchaseOrderItems(id,tx)};
  });
  if('updatedAt' in t)data.updatedAt=new Date();const [row]:any=await this.db.db.update(t).set(data).where(eq(t.id,id)).returning();if(!row)throw new NotFoundException();return row;
 }
 async transitionWorkOrder(id:number,status:string,body:any,user:AccessContext){const allowed:any={OPEN:['IN_PROGRESS','CANCELLED'],IN_PROGRESS:['ON_HOLD','COMPLETED','CANCELLED'],ON_HOLD:['IN_PROGRESS','CANCELLED'],COMPLETED:[],CANCELLED:[]};return this.db.db.transaction(async(tx)=>{const [wo]=await tx.select().from(assetWorkOrders).where(eq(assetWorkOrders.id,id)).for('update');if(!wo)throw new NotFoundException();if(!allowed[wo.status]?.includes(status))throw new ConflictException(`Không chuyển ${wo.status} → ${status}`);if(status==='COMPLETED'&&wo.createdBy===user.id&&!user.isSuperAdmin)throw new ConflictException('Người tạo work order không tự nghiệm thu hoàn thành');const [row]=await tx.update(assetWorkOrders).set({status,result:body.result??wo.result,actualCost:body.actualCost??wo.actualCost,downtimeMinutes:body.downtimeMinutes??wo.downtimeMinutes,completedBy:status==='COMPLETED'?user.id:wo.completedBy,completedAt:status==='COMPLETED'?new Date():wo.completedAt,updatedAt:new Date()}).where(and(eq(assetWorkOrders.id,id),eq(assetWorkOrders.status,wo.status))).returning();return row;});}
 async approvePurchaseOrder(id:number,user:AccessContext){return this.db.db.transaction(async(tx)=>{const [po]=await tx.select().from(assetPurchaseOrders).where(eq(assetPurchaseOrders.id,id)).for('update');if(!po)throw new NotFoundException();if(po.createdBy===user.id&&!user.isSuperAdmin)throw new ConflictException('Người lập PO không tự duyệt');const items=await this.purchaseOrderItems(id,tx);if(!items.length)throw new ConflictException('PO phải có ít nhất một dòng hàng trước khi duyệt');const [row]=await tx.update(assetPurchaseOrders).set({status:'APPROVED',approvedBy:user.id,updatedAt:new Date()}).where(and(eq(assetPurchaseOrders.id,id),eq(assetPurchaseOrders.status,'DRAFT'))).returning();if(!row)throw new ConflictException('PO không ở trạng thái nháp');return {...row,items};});}
 async moveSparePart(id:number,qty:number,reason:string,workOrderId:number|null,user:AccessContext){return this.db.db.transaction(async(tx)=>{const [p]=await tx.select().from(spareParts).where(eq(spareParts.id,id)).for('update');if(!p)throw new NotFoundException();if(!Number.isFinite(qty)||qty===0)throw new BadRequestException('Số lượng xuất/nhập phải khác 0');if(!reason.trim())throw new BadRequestException('Hãy ghi lý do xuất/nhập phụ tùng');if(p.stockQty+qty<0)throw new ConflictException('Tồn phụ tùng không đủ');const [row]=await tx.update(spareParts).set({stockQty:p.stockQty+qty,updatedAt:new Date()}).where(eq(spareParts.id,id)).returning();await tx.insert(sparePartMovements).values({sparePartId:id,workOrderId,qty,reason,createdBy:user.id});return row;});}
 async completeTechnicalInspection(assetId:number,body:any,user:AccessContext){
  const outcome=String(body?.outcome||'').toUpperCase();if(!['ACCEPTED','REJECTED'].includes(outcome))throw new BadRequestException('Kết quả nghiệm thu phải là ACCEPTED hoặc REJECTED');
  const note=String(body.note||'').trim().slice(0,4000);if(outcome==='REJECTED'&&!note)throw new BadRequestException('Hàng không đạt cần ghi rõ lỗi và hướng xử lý');
  const checklist=body.checklist??[];const requiredChecks=['model_serial','appearance','specifications','functional_test','warranty'];if(!Array.isArray(checklist)||checklist.length>100||checklist.some((item:any)=>!item||typeof item.key!=='string'||!requiredChecks.includes(item.key)||typeof item.passed!=='boolean'||String(item.note||'').length>1000)||new Set(checklist.map((item:any)=>item.key)).size!==checklist.length)throw new BadRequestException('Danh sách kiểm tra kỹ thuật không hợp lệ');if(outcome==='ACCEPTED'&&requiredChecks.some((key)=>!checklist.some((item:any)=>item.key===key&&item.passed)))throw new BadRequestException('Không thể nghiệm thu đạt khi thiếu checklist hoặc còn tiêu chí không đạt');
  return this.db.db.transaction(async(tx)=>{
   const [asset]=await tx.select().from(assets).where(eq(assets.id,assetId)).for('update');if(!asset)throw new NotFoundException();
   const [prior]=await tx.select().from(assetPurchaseOrderInspections).where(eq(assetPurchaseOrderInspections.assetId,assetId)).orderBy(desc(assetPurchaseOrderInspections.attemptNo)).limit(1).for('update');
   if(!prior)throw new NotFoundException('Không có phiếu nghiệm thu kỹ thuật cho tài sản này');if(prior.outcome==='ACCEPTED')throw new ConflictException('Tài sản đã đạt nghiệm thu kỹ thuật');if(asset.deletedAt||!['CHO_NGHIEM_THU','HONG'].includes(asset.status))throw new ConflictException(`Tài sản ${asset.code} không còn chờ nghiệm thu`);
   let row:any;
   if(prior.outcome==='PENDING'){[row]=await tx.update(assetPurchaseOrderInspections).set({outcome,checklist,note,inspectedBy:user.id,inspectedAt:new Date()}).where(eq(assetPurchaseOrderInspections.id,prior.id)).returning();}
   else {[row]=await tx.insert(assetPurchaseOrderInspections).values({purchaseOrderId:prior.purchaseOrderId,receiptId:prior.receiptId,receiptLineId:prior.receiptLineId,assetId,attemptNo:prior.attemptNo+1,outcome,checklist,note,inspectedBy:user.id,inspectedAt:new Date()}).returning();}
   await tx.update(assets).set({status:outcome==='ACCEPTED'?'TRONG_KHO':'HONG',condition:outcome==='ACCEPTED'?'TOT':'HONG',updatedAt:new Date()}).where(eq(assets.id,assetId));
   await syncRunningInventories(tx,{assetIds:[assetId],by:user.fullName});
   return {...row,assetCode:asset.code,assetName:asset.name};
  });
 }
 async assignAsset(assetId:number,body:any,user:AccessContext){return this.db.db.transaction(async(tx)=>{const [latestInspection]=await tx.select().from(assetPurchaseOrderInspections).where(eq(assetPurchaseOrderInspections.assetId,assetId)).orderBy(desc(assetPurchaseOrderInspections.attemptNo)).limit(1);if(latestInspection&&latestInspection.outcome!=='ACCEPTED')throw new ConflictException('Tài sản nhận từ PO chưa đạt nghiệm thu kỹ thuật; không thể bàn giao/cấp phát');const [asset]=await tx.select().from(assets).where(and(eq(assets.id,assetId),isNull(assets.deletedAt))).for('update');if(!asset)throw new NotFoundException('Không tìm thấy tài sản');
  assertAssetCanReceiveLifecycleTransaction(asset,'bàn giao trực tiếp');if(asset.status==='MAT')throw new ConflictException(`Tài sản ${asset.code} đang báo mất, không bàn giao được`);
  // Cùng quy tắc với sửa hồ sơ: tài sản đã có chứng từ thì việc đổi khoa/người giữ phải qua chứng từ có duyệt.
  const [voucher]=await tx.select({code:assetTransactions.code}).from(assetTransactionItems).innerJoin(assetTransactions,eq(assetTransactions.id,assetTransactionItems.transactionId)).where(and(eq(assetTransactionItems.assetId,assetId),or(eq(assetTransactions.status,'CHO_DUYET'),and(eq(assetTransactions.status,'DA_DUYET'),sql`${assetTransactions.type} <> 'GHI_TANG'`)))).limit(1);
  if(voucher)throw new ConflictException(`Tài sản ${asset.code} đã có chứng từ ${voucher.code}; hãy lập chứng từ Cấp phát hoặc Điều chuyển để bàn giao`);
  await tx.update(assetAssignments).set({validTo:new Date()}).where(and(eq(assetAssignments.assetId,assetId),isNull(assetAssignments.validTo)));const [row]=await tx.insert(assetAssignments).values({assetId,departmentId:body.departmentId??null,siteId:body.siteId??null,costCenterId:body.costCenterId??null,custodianId:body.custodianId??null,custodianName:body.custodianName??'',reason:body.reason??'',createdBy:user.id}).returning();await tx.update(assets).set({departmentId:body.departmentId??undefined,custodianId:body.custodianId??undefined,custodianName:body.custodianName??undefined,updatedBy:user.id,updatedAt:new Date(),rowVersion:sql`${assets.rowVersion}+1`}).where(eq(assets.id,assetId));await tx.insert(assetEvents).values({assetId,eventType:'ASSIGNED',title:'Bàn giao trực tiếp',detail:{from:{departmentId:asset.departmentId,custodianId:asset.custodianId,custodianName:asset.custodianName},to:{departmentId:row.departmentId,custodianId:row.custodianId,custodianName:row.custodianName},reason:row.reason},userId:user.id,userName:user.fullName??''});await syncRunningInventories(tx,{assetIds:[assetId],by:user.fullName});return row;});}

 async receivePurchaseOrder(id:number,user:AccessContext,body:any={}) {
  return this.db.db.transaction(async(tx)=>{
   const [po]=await tx.select().from(assetPurchaseOrders).where(eq(assetPurchaseOrders.id,id)).for('update');
   if(!po) throw new NotFoundException();
   const note=String(body.note||'').slice(0,2000);
   const requestKey=String(body.requestKey||createHash('sha256').update(JSON.stringify({lines:Array.isArray(body.lines)?body.lines:null,note})).digest('hex')).slice(0,128);
   const [prior]=await tx.select().from(assetPurchaseReceipts).where(and(eq(assetPurchaseReceipts.purchaseOrderId,id),eq(assetPurchaseReceipts.requestKey,requestKey)));
   if(prior){
    const priorLines=await tx.select().from(assetPurchaseReceiptLines).where(eq(assetPurchaseReceiptLines.receiptId,prior.id));
    const ids=priorLines.flatMap((x:any)=>Array.isArray(x.assetIds)?x.assetIds:[]);
    const existingAssets=ids.length?await tx.select().from(assets).where(inArray(assets.id,ids)):[];
    return {poId:id,receiptId:prior.id,receiptCode:prior.receiptCode,status:po.status,assets:existingAssets,idempotentReplay:true};
   }
   if(!['APPROVED','PARTIALLY_RECEIVED'].includes(po.status)) throw new ConflictException('PO phải được duyệt và còn số lượng chờ nhận');
   const orderLines:any[]=await this.purchaseOrderItems(id,tx);
   const previous=await tx.select({lineIndex:assetPurchaseReceiptLines.lineIndex,acceptedQty:assetPurchaseReceiptLines.acceptedQty,rejectedQty:assetPurchaseReceiptLines.rejectedQty}).from(assetPurchaseReceiptLines).innerJoin(assetPurchaseReceipts,eq(assetPurchaseReceipts.id,assetPurchaseReceiptLines.receiptId)).where(eq(assetPurchaseReceipts.purchaseOrderId,id));
   const resolved=new Map<number,number>(),acceptedBefore=new Map<number,number>();
   for(const x of previous){resolved.set(x.lineIndex,(resolved.get(x.lineIndex)||0)+x.acceptedQty+x.rejectedQty);acceptedBefore.set(x.lineIndex,(acceptedBefore.get(x.lineIndex)||0)+x.acceptedQty);}
   const plan=planPurchaseReceipt(orderLines,resolved,Array.isArray(body.lines)?body.lines:undefined);
   const [mainWarehouse]=await tx.select().from(warehouses).where(and(eq(warehouses.code,'MAIN'),eq(warehouses.active,true))).limit(1);
   const storageByLine=new Map<number,{warehouseId:number;binId:number|null;siteId:number|null;legalEntityId:number|null}>();
   for(const line of plan){
    const warehouseId=line.warehouseId??mainWarehouse?.id;
    if(!warehouseId)throw new BadRequestException('Chưa chọn kho nhận và chưa có kho MAIN mặc định');
    const [warehouse]=await tx.select().from(warehouses).where(and(eq(warehouses.id,warehouseId),eq(warehouses.active,true))).limit(1);
    if(!warehouse)throw new BadRequestException(`Kho #${warehouseId} không tồn tại hoặc đã ngừng sử dụng`);
    let binId:number|null=null;
    if(line.binId!==null){
     const [bin]=await tx.select().from(warehouseBins).where(and(eq(warehouseBins.id,line.binId),eq(warehouseBins.warehouseId,warehouse.id),eq(warehouseBins.active,true))).limit(1);
     if(!bin)throw new BadRequestException(`Vị trí kho #${line.binId} không thuộc kho ${warehouse.name} hoặc đã ngừng sử dụng`);
     binId=bin.id;
    }
    let legalEntityId:number|null=null;
    if(warehouse.siteId){const [site]=await tx.select({legalEntityId:sites.legalEntityId}).from(sites).where(eq(sites.id,warehouse.siteId)).limit(1);legalEntityId=site?.legalEntityId??null;}
    storageByLine.set(line.lineIndex,{warehouseId:warehouse.id,binId,siteId:warehouse.siteId,legalEntityId});
   }
   const normalizedSerials=plan.flatMap(line=>line.serialNumbers.map(value=>value.toUpperCase()));
   if(normalizedSerials.length){
    const duplicateWithinRequest=normalizedSerials.find((value,index)=>normalizedSerials.indexOf(value)!==index);
    if(duplicateWithinRequest)throw new BadRequestException(`Serial ${duplicateWithinRequest} bị lặp trong phiếu nhận`);
    const serialChecks=normalizedSerials.map(value=>sql`upper(trim(${assetIdentifiers.value}))=${value}`);
    const [knownIdentifier]=await tx.select({value:assetIdentifiers.value}).from(assetIdentifiers).where(and(eq(assetIdentifiers.type,'SERIAL'),or(...serialChecks))).limit(1);
    if(knownIdentifier)throw new ConflictException(`Serial ${knownIdentifier.value} đã được gắn với một tài sản khác`);
    const [knownAsset]=await tx.select({serialNumber:assets.serialNumber,code:assets.code}).from(assets).where(or(...normalizedSerials.map(value=>sql`upper(trim(${assets.serialNumber}))=${value}`))).limit(1);
    if(knownAsset)throw new ConflictException(`Serial ${knownAsset.serialNumber} đã tồn tại trên tài sản ${knownAsset.code}`);
   }
   const receiptCode=`NR-${po.code}-${Date.now()}-${Math.random().toString(36).slice(2,7).toUpperCase()}`;
   const hasRejects=plan.some(x=>x.rejectedQty>0)||previous.some(x=>x.rejectedQty>0);
   const [receipt]=await tx.insert(assetPurchaseReceipts).values({purchaseOrderId:id,receiptCode,requestKey,status:hasRejects?'RECEIVED_WITH_REJECTS':'RECEIVED',note,createdBy:user.id}).returning();
   const created:any[]=[];const classifiedReceipts:any[]=[];
   for(const line of plan){
    const ids:number[]=[];const item=orderLines[line.lineIndex]||{};const storage=storageByLine.get(line.lineIndex)!;let sparePartId:number|null=null;
    if(['ASSET','CCDC'].includes(line.classification))for(let i=0;i<line.acceptedQty;i++){
     const seq=(acceptedBefore.get(line.lineIndex)||0)+i+1;
     const code=`${po.code}-L${line.lineIndex+1}-${String(seq).padStart(2,'0')}`;
     const serialNumber=line.serialNumbers[i]||'';
     const [a]:any=await tx.insert(assets).values({code,name:line.name,serialNumber,kind:line.classification==='CCDC'?'CCDC':undefined,bookId:item.bookId??null,categoryId:item.categoryId??null,originalCost:line.unitCost,status:'CHO_NGHIEM_THU',warehouseId:storage.warehouseId,warehouseBinId:storage.binId,siteId:storage.siteId,legalEntityId:storage.legalEntityId,createdBy:user.id} as any).returning();
     created.push(a);ids.push(a.id);
     await tx.insert(assetIdentifiers).values({assetId:a.id,type:'CODE',value:a.code}).onConflictDoNothing();
     if(serialNumber)await tx.insert(assetIdentifiers).values({assetId:a.id,type:'SERIAL',value:serialNumber.toUpperCase()});
     await tx.insert(assetAssignments).values({assetId:a.id,reason:`Nhận hàng ${receiptCode}`,createdBy:user.id});
    }
    if(line.acceptedQty>0&&['SPARE_PART','CONSUMABLE'].includes(line.classification)){
     const partCode=String(item.code||`PO-${po.code}-L${line.lineIndex+1}`).trim().toUpperCase().slice(0,100);
     const [part]=await tx.insert(spareParts).values({code:partCode,name:line.name,unit:line.unit,itemKind:line.classification,stockQty:line.acceptedQty,active:true}).onConflictDoUpdate({target:spareParts.code,set:{stockQty:sql`${spareParts.stockQty}+${line.acceptedQty}`,updatedAt:new Date()}}).returning();
     if(part.itemKind!==line.classification)throw new ConflictException(`Mã hàng ${partCode} đã thuộc phân loại ${part.itemKind}, không thể nhận thành ${line.classification}`);
     if(part.unit!==line.unit)throw new ConflictException(`Mã hàng ${partCode} đang dùng đơn vị ${part.unit}, không thể nhận theo ${line.unit}`);
     sparePartId=part.id;
    }
    const [receiptLine]=await tx.insert(assetPurchaseReceiptLines).values({receiptId:receipt.id,lineIndex:line.lineIndex,itemName:line.name,acceptedQty:line.acceptedQty,rejectedQty:line.rejectedQty,unitCost:line.unitCost,rejectionNote:line.rejectionNote,assetIds:ids,serialNumbers:line.serialNumbers,warehouseId:storage.warehouseId,binId:storage.binId,classification:line.classification,sparePartId}).returning();
    if(ids.length)await tx.insert(assetPurchaseOrderInspections).values(ids.map((assetId)=>({purchaseOrderId:id,receiptId:receipt.id,receiptLineId:receiptLine.id,assetId,attemptNo:1,outcome:'PENDING'})));
    if(sparePartId&&line.acceptedQty>0)await tx.insert(sparePartMovements).values({sparePartId,qty:line.acceptedQty,reason:`Nhận hàng ${receiptCode} · dòng ${line.lineIndex+1}`,purchaseOrderId:id,purchaseReceiptId:receipt.id,purchaseReceiptLineId:receiptLine.id,warehouseId:storage.warehouseId,binId:storage.binId,createdBy:user.id});
    classifiedReceipts.push({lineIndex:line.lineIndex,classification:line.classification,acceptedQty:line.acceptedQty,assetIds:ids,sparePartId});
   }
   const nextResolved=new Map(resolved);
   for(const line of plan) nextResolved.set(line.lineIndex,(nextResolved.get(line.lineIndex)||0)+line.acceptedQty+line.rejectedQty);
   const nextStatus=purchaseOrderReceiptStatus(orderLines,nextResolved);
   const finalStatus=nextStatus==='RECEIVED'&&hasRejects?'RECEIVED_WITH_REJECTS':nextStatus;
   await tx.update(assetPurchaseOrders).set({status:finalStatus,updatedAt:new Date()}).where(eq(assetPurchaseOrders.id,id));
   await tx.insert(assetOutbox).values({eventType:'asset.purchase_order.received',payload:{poId:id,receiptId:receipt.id,receiptCode,assetIds:created.map(a=>a.id),classifiedReceipts,status:finalStatus}});
   return {poId:id,receiptId:receipt.id,receiptCode,status:finalStatus,assets:created,idempotentReplay:false};
  });
 }
 async uploadAttachment(assetId:number,body:any,user:AccessContext){const [owner]=await this.db.db.select({id:assets.id}).from(assets).where(and(eq(assets.id,assetId),isNull(assets.deletedAt)));if(!owner)throw new NotFoundException('Không tìm thấy tài sản');const b64=String(body.contentBase64||'');if(!b64||b64.length>14_000_000)throw new BadRequestException('File trống hoặc vượt 10MB');const buf=Buffer.from(b64,'base64');const sha=createHash('sha256').update(buf).digest('hex');const safe=String(body.fileName||'file').replace(/[^a-zA-Z0-9._-]/g,'_');const rel=path.join('asset-attachments',String(assetId),`${sha.slice(0,12)}-${safe}`);const full=path.join(config.storage.dir,rel);await mkdir(path.dirname(full),{recursive:true});await writeFile(full,buf);const [row]=await this.db.db.insert(assetAttachments).values({assetId,kind:String(body.kind||'OTHER'),fileName:safe,storagePath:rel,sha256:sha,sizeBytes:buf.length,uploadedBy:user.id}).returning();return row;}
 async reconcileGl(period:string){const [r]:any=await this.db.db.execute(sql`select coalesce(sum(amount),0)::float total,count(*)::int entries from asset_gl_entries where period=${period} and status='POSTED'`).then((x:any)=>x.rows);const [a]:any=await this.db.db.execute(sql`select coalesce(sum(original_cost),0)::float total_cost,coalesce(sum(accumulated_depreciation),0)::float accumulated from assets where deleted_at is null`).then((x:any)=>x.rows);return {period,gl:r,assets:a,bookValue:a.total_cost-a.accumulated};}
 async approveStep(id:number,user:AccessContext){const [row]=await this.db.db.update(assetApprovalSteps).set({status:'APPROVED',approvedBy:user.id,approvedAt:new Date()}).where(and(eq(assetApprovalSteps.id,id),eq(assetApprovalSteps.status,'PENDING'))).returning();if(!row)throw new ConflictException('Bước duyệt không còn chờ');return row;}
}
