import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { CurrentUser, RequirePermissions } from '../../common/decorators';
import type { AccessContext } from '../../common/types/access-context';
import { AssetEnterpriseService } from './asset-enterprise.service';
@Controller('asset-enterprise') export class AssetEnterpriseController{
 constructor(private s:AssetEnterpriseService){}
 @Get('dashboard') @RequirePermissions(['asset.view-all','asset.dashboard'],'all') dashboard(){return this.s.dashboard();}
 @Get(':kind') @RequirePermissions('asset.view-all') list(@Param('kind') kind:string){return this.s.list(kind);}
 @Post('work-orders/:id/transition') @RequirePermissions(['asset.transaction.create','asset.view-all'],'all') wo(@Param('id',ParseIntPipe)id:number,@Body()b:any,@CurrentUser()u:AccessContext){return this.s.transitionWorkOrder(id,String(b.status),b,u);}
 @Post('purchase-orders/:id/approve') @RequirePermissions(['asset.transaction.approve','asset.view-all'],'all') po(@Param('id',ParseIntPipe)id:number,@CurrentUser()u:AccessContext){return this.s.approvePurchaseOrder(id,u);}
 @Post('spare-parts/:id/move') @RequirePermissions(['asset.catalog.manage','asset.view-all'],'all') move(@Param('id',ParseIntPipe)id:number,@Body()b:any,@CurrentUser()u:AccessContext){return this.s.moveSparePart(id,Number(b.qty),String(b.reason??''),b.workOrderId??null,u);}
 @Post('assets/:id/technical-inspection') @RequirePermissions(['asset.transaction.create','asset.view-all'],'all') inspect(@Param('id',ParseIntPipe)id:number,@Body()b:any,@CurrentUser()u:AccessContext){return this.s.completeTechnicalInspection(id,b,u);}
 @Post('assets/:id/assign') @RequirePermissions(['asset.update','asset.view-all'],'all') assign(@Param('id',ParseIntPipe)id:number,@Body()b:any,@CurrentUser()u:AccessContext){return this.s.assignAsset(id,b,u);}
 @Post('purchase-orders/:id/receive') @RequirePermissions(['asset.transaction.create','asset.view-all'],'all') receive(@Param('id',ParseIntPipe)id:number,@Body()b:any,@CurrentUser()u:AccessContext){return this.s.receivePurchaseOrder(id,u,b);}
 @Post('assets/:id/attachments') @RequirePermissions(['asset.update','asset.view-all'],'all') upload(@Param('id',ParseIntPipe)id:number,@Body()b:any,@CurrentUser()u:AccessContext){return this.s.uploadAttachment(id,b,u);}
 @Get('gl/reconcile/:period') @RequirePermissions(['asset.report.view','asset.view-all'],'all') reconcile(@Param('period')period:string){return this.s.reconcileGl(period);}
 @Post('approval-steps/:id/approve') @RequirePermissions(['asset.transaction.approve','asset.view-all'],'all') step(@Param('id',ParseIntPipe)id:number,@CurrentUser()u:AccessContext){return this.s.approveStep(id,u);}
 @Post(':kind') @RequirePermissions(['asset.catalog.manage','asset.view-all'],'all') create(@Param('kind')kind:string,@Body()b:any,@CurrentUser()u:AccessContext){return this.s.create(kind,b,u);}
 @Patch(':kind/:id') @RequirePermissions(['asset.catalog.manage','asset.view-all'],'all') update(@Param('kind')kind:string,@Param('id',ParseIntPipe)id:number,@Body()b:any,@CurrentUser()u:AccessContext){return this.s.update(kind,id,b,u);}
}
