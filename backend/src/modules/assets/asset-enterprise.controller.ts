import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { CurrentUser, RequirePermissions } from '../../common/decorators';
import type { AccessContext } from '../../common/types/access-context';
import { AssetEnterpriseService } from './asset-enterprise.service';
@Controller('asset-enterprise') export class AssetEnterpriseController{
 constructor(private s:AssetEnterpriseService){}
 @Get('dashboard') @RequirePermissions(['asset.view','asset.dashboard'],'any') dashboard(){return this.s.dashboard();}
 @Get(':kind') @RequirePermissions('asset.view') list(@Param('kind') kind:string){return this.s.list(kind);}
 @Post('work-orders/:id/transition') @RequirePermissions('asset.transaction.create') wo(@Param('id',ParseIntPipe)id:number,@Body()b:any,@CurrentUser()u:AccessContext){return this.s.transitionWorkOrder(id,String(b.status),b,u);}
 @Post('purchase-orders/:id/approve') @RequirePermissions('asset.transaction.approve') po(@Param('id',ParseIntPipe)id:number,@CurrentUser()u:AccessContext){return this.s.approvePurchaseOrder(id,u);}
 @Post('spare-parts/:id/move') @RequirePermissions('asset.catalog.manage') move(@Param('id',ParseIntPipe)id:number,@Body()b:any,@CurrentUser()u:AccessContext){return this.s.moveSparePart(id,Number(b.qty),String(b.reason??''),b.workOrderId??null,u);}
 @Post('assets/:id/technical-inspection') @RequirePermissions('asset.transaction.create') inspect(@Param('id',ParseIntPipe)id:number,@Body()b:any,@CurrentUser()u:AccessContext){return this.s.completeTechnicalInspection(id,b,u);}
 @Post('assets/:id/assign') @RequirePermissions('asset.update') assign(@Param('id',ParseIntPipe)id:number,@Body()b:any,@CurrentUser()u:AccessContext){return this.s.assignAsset(id,b,u);}
 @Post('purchase-orders/:id/receive') @RequirePermissions('asset.transaction.create') receive(@Param('id',ParseIntPipe)id:number,@Body()b:any,@CurrentUser()u:AccessContext){return this.s.receivePurchaseOrder(id,u,b);}
 @Post('assets/:id/attachments') @RequirePermissions('asset.update') upload(@Param('id',ParseIntPipe)id:number,@Body()b:any,@CurrentUser()u:AccessContext){return this.s.uploadAttachment(id,b,u);}
 @Get('gl/reconcile/:period') @RequirePermissions('asset.report.view') reconcile(@Param('period')period:string){return this.s.reconcileGl(period);}
 @Post('approval-steps/:id/approve') @RequirePermissions('asset.transaction.approve') step(@Param('id',ParseIntPipe)id:number,@CurrentUser()u:AccessContext){return this.s.approveStep(id,u);}
 @Post(':kind') @RequirePermissions('asset.catalog.manage') create(@Param('kind')kind:string,@Body()b:any,@CurrentUser()u:AccessContext){return this.s.create(kind,b,u);}
 @Patch(':kind/:id') @RequirePermissions('asset.catalog.manage') update(@Param('kind')kind:string,@Param('id',ParseIntPipe)id:number,@Body()b:any,@CurrentUser()u:AccessContext){return this.s.update(kind,id,b,u);}
}
