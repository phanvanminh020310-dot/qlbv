'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, CheckCircle2, ClipboardList, Coins, FileUp, Landmark, Package, Play, Plus, Search, ShieldCheck, ShoppingCart, Warehouse, Wrench } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { AssetSubnav, Kpi, Pill } from '@/components/assets/asset-ui';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader, EmptyState, Skeleton } from '@/components/ui/card';
import { Input, Label, Select } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { money } from '@/lib/assets';
import { cn } from '@/lib/utils';

const META:any={
 workOrders:{label:'Work order',desc:'Bảo trì, sửa chữa, hiệu chuẩn',icon:Wrench,color:'#ea580c',fields:[['assetId','ID tài sản','number'],['title','Tiêu đề công việc'],['type','Loại','select',['REPAIR','MAINTENANCE','CALIBRATION']],['priority','Ưu tiên','select',['LOW','NORMAL','HIGH','URGENT']],['description','Mô tả'],['estimatedCost','Dự toán (đ)','number']]},
 contracts:{label:'Hợp đồng',desc:'Bảo hành, bảo hiểm, thuê, dịch vụ',icon:ShieldCheck,color:'#2563eb',fields:[['code','Mã hợp đồng'],['name','Tên hợp đồng'],['type','Loại','select',['WARRANTY','INSURANCE','LEASE','SERVICE']],['partnerName','Đối tác'],['startDate','Từ ngày','date'],['endDate','Đến ngày','date'],['value','Giá trị (đ)','number']]},
 purchaseOrders:{label:'Đơn mua hàng',desc:'PO → duyệt → nhận hàng → ghi tăng',icon:ShoppingCart,color:'#7c3aed',fields:[['code','Mã PO'],['supplierName','Nhà cung cấp'],['totalAmount','Tổng tiền (đ)','number'],['expectedDate','Ngày dự kiến','date'],['itemName','Tên tài sản'],['quantity','Số lượng','number'],['unitCost','Đơn giá (đ)','number']]},
 spareParts:{label:'Phụ tùng',desc:'Tồn kho, lô và hạn dùng',icon:Package,color:'#0891b2',fields:[['code','Mã phụ tùng'],['name','Tên phụ tùng'],['unit','Đơn vị'],['stockQty','Tồn kho','number'],['minStock','Tồn tối thiểu','number'],['lotNo','Số lô'],['expiryDate','Hạn dùng','date']]},
 entities:{label:'Pháp nhân',desc:'Đơn vị sở hữu tài sản',icon:Landmark,color:'#0d9488',fields:[['code','Mã'],['name','Tên pháp nhân'],['taxCode','Mã số thuế'],['currency','Tiền tệ']]},
 sites:{label:'Cơ sở',desc:'Bệnh viện, chi nhánh, địa điểm',icon:Building2,color:'#059669',fields:[['code','Mã'],['name','Tên cơ sở'],['address','Địa chỉ']]},
 costCenters:{label:'Trung tâm chi phí',desc:'Phân bổ chi phí theo đơn vị',icon:Coins,color:'#d97706',fields:[['code','Mã'],['name','Tên trung tâm chi phí']]},
 warehouses:{label:'Kho',desc:'Kho và vị trí lưu trữ',icon:Warehouse,color:'#475569',fields:[['code','Mã kho'],['name','Tên kho']]},
 glEntries:{label:'Bút toán GL',desc:'Đối chiếu sổ tài sản và sổ cái',icon:ClipboardList,color:'#db2777',fields:[['period','Kỳ (YYYY-MM)'],['debitAccount','Tài khoản Nợ'],['creditAccount','Tài khoản Có'],['amount','Số tiền (đ)','number'],['reference','Chứng từ tham chiếu']]},
};
const STATUS:any={OPEN:['Đang mở','#d97706'],IN_PROGRESS:['Đang xử lý','#2563eb'],ON_HOLD:['Tạm dừng','#64748b'],COMPLETED:['Hoàn thành','#059669'],CANCELLED:['Đã hủy','#dc2626'],DRAFT:['Nháp','#64748b'],APPROVED:['Đã duyệt','#2563eb'],RECEIVED:['Đã nhận hàng','#059669'],ACTIVE:['Đang hiệu lực','#059669'],POSTED:['Đã ghi sổ','#059669']};
export default function Page(){
 const qc=useQueryClient();const [kind,setKind]=useState('workOrders');const [form,setForm]=useState<any>({type:'REPAIR',priority:'NORMAL'});const [msg,setMsg]=useState<{ok:boolean;text:string}|null>(null);const [assetId,setAssetId]=useState('');const [q,setQ]=useState('');
 const dash=useQuery({queryKey:['asset-enterprise-dashboard'],queryFn:()=>apiFetch<any>('/asset-enterprise/dashboard'),refetchInterval:30000});
 const list=useQuery({queryKey:['asset-enterprise',kind],queryFn:()=>apiFetch<any[]>(`/asset-enterprise/${kind}`)});
 const act=useMutation({mutationFn:(x:any)=>apiFetch(x.url,{method:'POST',body:JSON.stringify(x.body||{})}),onSuccess:()=>{setMsg({ok:true,text:'Đã xử lý thành công'});setForm({});qc.invalidateQueries({queryKey:['asset-enterprise']});qc.invalidateQueries({queryKey:['asset-enterprise-dashboard']});},onError:(e:any)=>setMsg({ok:false,text:e.message||'Có lỗi xảy ra'})});
 const meta=META[kind];const rows=useMemo(()=>(list.data||[]).filter(r=>JSON.stringify(r).toLowerCase().includes(q.toLowerCase())),[list.data,q]);
 const create=()=>{const body={...form};for(const [k,,t] of meta.fields)if(t==='number'&&body[k]!==undefined&&body[k]!=='')body[k]=Number(body[k]);if(kind==='purchaseOrders'){body.items=[{name:form.itemName||'Tài sản',quantity:Number(form.quantity||1),unitCost:Number(form.unitCost||0)}];delete body.itemName;delete body.quantity;delete body.unitCost;}act.mutate({url:`/asset-enterprise/${kind}`,body});};
 const upload=async(f:File)=>{const buf=new Uint8Array(await f.arrayBuffer());let bin='';buf.forEach(b=>bin+=String.fromCharCode(b));act.mutate({url:`/asset-enterprise/assets/${assetId}/attachments`,body:{fileName:f.name,kind:'OTHER',contentBase64:btoa(bin)}});};
 const d=dash.data||{};
 return <div className="space-y-5">
  <PageHeader breadcrumb={<Link href="/tai-san">Quản lý tài sản</Link>} title="Quản trị tài sản doanh nghiệp" description="Vòng đời tài sản bệnh viện lớn: pháp nhân, cơ sở, bảo trì, mua sắm, kho, hợp đồng và kế toán."/>
  <AssetSubnav/>
  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
   <Kpi label="Tài sản đang theo dõi" value={(d.assets??0).toLocaleString('vi-VN')} hint={`Nguyên giá ${money(d.total_cost||0)} đ`} icon={<Building2 className="size-4"/>} color="#0d9488"/>
   <Kpi label="Work order đang mở" value={d.open_work_orders??0} hint="Bảo trì, sửa chữa, hiệu chuẩn" icon={<Wrench className="size-4"/>} color="#ea580c"/>
   <Kpi label="Quá hạn SLA" value={d.overdue_sla??0} hint="Cần ưu tiên xử lý" icon={<ShieldCheck className="size-4"/>} color="#dc2626"/>
   <Kpi label="Đơn mua hàng đang mở" value={d.open_purchase_orders??0} hint="Chờ duyệt hoặc nhận hàng" icon={<ShoppingCart className="size-4"/>} color="#7c3aed"/>
   <Kpi label="Phụ tùng sắp hết" value={d.low_stock??0} hint="Tồn kho dưới mức tối thiểu" icon={<Package className="size-4"/>} color="#0891b2"/>
   <Kpi label="Hợp đồng sắp hết hạn" value={d.contracts_expiring??0} hint="Trong 90 ngày tới" icon={<ClipboardList className="size-4"/>} color="#2563eb"/>
  </div>
  <div className="thin-scroll flex gap-2 overflow-x-auto pb-1">{Object.entries(META).map(([k,m]:any)=><button key={k} onClick={()=>{setKind(k);setForm({});setQ('');}} className={cn('inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2.5 text-sm font-medium shadow-sm transition-all hover:-translate-y-0.5 hover:shadow',kind===k?'border-teal-600 bg-teal-600 text-white':'bg-[var(--card)] hover:border-teal-400')}><m.icon className="size-4"/>{m.label}</button>)}</div>
  {msg&&<div className={cn('flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-medium',msg.ok?'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200':'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200')}><CheckCircle2 className="size-4"/>{msg.text}</div>}
  <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
   <Card className="overflow-hidden"><CardHeader title={<span className="inline-flex items-center gap-2"><meta.icon className="size-5" style={{color:meta.color}}/>Tạo {meta.label.toLowerCase()}</span>} description={meta.desc}/>
    <CardBody className="space-y-4"><div className="grid gap-4 sm:grid-cols-2">{meta.fields.map(([k,label,t,opts]:any)=><div key={k} className={cn('space-y-1.5',k==='description'&&'sm:col-span-2')}><Label>{label}</Label>{t==='select'?<Select value={form[k]||opts[0]} onChange={e=>setForm({...form,[k]:e.target.value})}>{opts.map((o:string)=><option key={o}>{o}</option>)}</Select>:<Input type={t||'text'} value={form[k]||''} onChange={e=>setForm({...form,[k]:e.target.value})} placeholder={label}/>}</div>)}</div>
    <Button onClick={create} disabled={act.isPending} className="w-full sm:w-auto"><Plus className="size-4"/>Tạo mới</Button>
    <div className="border-t pt-4"><div className="mb-3 flex items-center gap-2 text-sm font-semibold"><FileUp className="size-4 text-teal-600"/>Hồ sơ đính kèm tài sản</div><div className="flex flex-col gap-2 sm:flex-row"><Input inputMode="numeric" placeholder="ID tài sản" value={assetId} onChange={e=>setAssetId(e.target.value)}/><label className={cn('inline-flex h-9.5 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg border bg-[var(--card)] px-4 text-sm font-medium shadow-sm hover:bg-[var(--accent)]',!assetId&&'pointer-events-none opacity-50')}><FileUp className="size-4"/>Chọn file<input type="file" className="hidden" disabled={!assetId} onChange={e=>e.target.files?.[0]&&upload(e.target.files[0])}/></label></div><p className="mt-2 text-xs text-[var(--muted-foreground)]">Hóa đơn, hợp đồng, biên bản nghiệm thu, chứng chỉ kiểm định… File được lưu kèm checksum SHA-256.</p></div>
    </CardBody></Card>
   <Card className="overflow-hidden"><CardHeader title={`Danh sách ${meta.label.toLowerCase()}`} description={`${rows.length} bản ghi`} actions={<div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--muted-foreground)]"/><Input className="w-56 pl-9" placeholder="Tìm kiếm…" value={q} onChange={e=>setQ(e.target.value)}/></div>}/>
    {list.isLoading?<CardBody className="space-y-2">{[1,2,3,4].map(i=><Skeleton key={i} className="h-12"/>)}</CardBody>:rows.length?<div className="overflow-x-auto"><table className="w-full min-w-[620px] text-sm"><thead><tr className="border-b bg-[var(--muted)]/50 text-left text-xs uppercase tracking-wide text-[var(--muted-foreground)]"><th className="px-4 py-3 font-semibold">Mã</th><th className="px-4 py-3 font-semibold">Nội dung</th><th className="px-4 py-3 font-semibold">Trạng thái</th><th className="px-4 py-3 text-right font-semibold">Thao tác</th></tr></thead><tbody>{rows.map((r:any)=>{const st=STATUS[r.status];return <tr key={r.id} className="border-b last:border-0 transition-colors hover:bg-[var(--muted)]/40"><td className="px-4 py-3 font-mono text-xs font-semibold">{r.code||`#${r.id}`}</td><td className="px-4 py-3"><div className="font-medium">{r.name||r.title||r.reference||'—'}</div><div className="text-xs text-[var(--muted-foreground)]">{r.supplierName||r.partnerName||r.description||r.address||''}</div></td><td className="px-4 py-3">{st?<Pill color={st[1]}>{st[0]}</Pill>:<span className="text-[var(--muted-foreground)]">—</span>}</td><td className="px-4 py-3 text-right">{kind==='purchaseOrders'&&r.status==='DRAFT'&&<Button size="sm" onClick={()=>act.mutate({url:`/asset-enterprise/purchase-orders/${r.id}/approve`})}>Duyệt PO</Button>}{kind==='purchaseOrders'&&r.status==='APPROVED'&&<Button size="sm" onClick={()=>act.mutate({url:`/asset-enterprise/purchase-orders/${r.id}/receive`})}>Nhận hàng · ghi tăng</Button>}{kind==='workOrders'&&r.status==='OPEN'&&<Button size="sm" variant="outline" onClick={()=>act.mutate({url:`/asset-enterprise/work-orders/${r.id}/transition`,body:{status:'IN_PROGRESS'}})}><Play className="size-3.5"/>Bắt đầu</Button>}{kind==='workOrders'&&r.status==='IN_PROGRESS'&&<Button size="sm" onClick={()=>act.mutate({url:`/asset-enterprise/work-orders/${r.id}/transition`,body:{status:'COMPLETED',result:'Hoàn thành'}})}><CheckCircle2 className="size-3.5"/>Hoàn thành</Button>}</td></tr>;})}</tbody></table></div>:<EmptyState title="Chưa có dữ liệu" description={`Tạo ${meta.label.toLowerCase()} đầu tiên bằng biểu mẫu bên trái.`}/>}
   </Card>
  </div>
 </div>;
}
