'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, ClipboardList, Package, ShieldCheck, ShoppingCart, Wrench } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { AssetSubnav } from '@/components/assets/asset-ui';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { apiFetch } from '@/lib/api';
const KINDS=[['workOrders','Work order'],['contracts','Hợp đồng'],['purchaseOrders','Đơn mua hàng'],['spareParts','Phụ tùng'],['entities','Pháp nhân'],['sites','Cơ sở'],['costCenters','Trung tâm chi phí'],['glEntries','Bút toán GL']] as const;
export default function Page(){
 const qc=useQueryClient();const [kind,setKind]=useState<string>('workOrders');const [form,setForm]=useState('{}');const [msg,setMsg]=useState('');
 const dash=useQuery({queryKey:['asset-enterprise-dashboard'],queryFn:()=>apiFetch<any>('/asset-enterprise/dashboard')});
 const list=useQuery({queryKey:['asset-enterprise',kind],queryFn:()=>apiFetch<any[]>(`/asset-enterprise/${kind}`)});
 const create=useMutation({mutationFn:()=>apiFetch(`/asset-enterprise/${kind}`,{method:'POST',body:JSON.stringify(JSON.parse(form))}),onSuccess:()=>{setMsg('Đã tạo');qc.invalidateQueries({queryKey:['asset-enterprise']});},onError:(e:any)=>setMsg(e.message)});
 const d=dash.data||{};const cards=[[Building2,'Tài sản',d.assets],[Wrench,'Work order mở',d.open_work_orders],[ShieldCheck,'Quá SLA',d.overdue_sla],[ShoppingCart,'PO đang mở',d.open_purchase_orders],[Package,'Phụ tùng sắp hết',d.low_stock],[ClipboardList,'Hợp đồng sắp hết hạn',d.contracts_expiring]];
 return <div className="space-y-4"><PageHeader breadcrumb={<Link href="/tai-san">Quản lý tài sản</Link>} title="Quản trị tài sản doanh nghiệp" description="Pháp nhân/cơ sở, work order bảo trì-hiệu chuẩn, hợp đồng, mua sắm, phụ tùng và bút toán GL."/><AssetSubnav/>
 <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">{cards.map(([Icon,label,v]:any)=><Card key={label} className="p-4"><Icon className="size-5"/><div className="mt-2 text-2xl font-bold">{v??'—'}</div><div className="text-sm text-muted-foreground">{label}</div></Card>)}</div>
 <div className="flex flex-wrap gap-2">{KINDS.map(([k,label])=><Button key={k} variant={kind===k?'default':'outline'} onClick={()=>setKind(k)}>{label}</Button>)}</div>
 <Card className="space-y-3 p-4"><div className="font-semibold">Tạo mới (JSON theo trường dữ liệu)</div><textarea className="min-h-28 w-full rounded border p-2 font-mono text-sm" value={form} onChange={e=>setForm(e.target.value)}/><Button onClick={()=>create.mutate()}>Tạo</Button>{msg&&<span className="ml-3 text-sm">{msg}</span>}</Card>
 <Card className="overflow-auto p-4"><table className="w-full text-sm"><tbody>{(list.data||[]).map((r:any)=><tr key={r.id} className="border-b"><td className="p-2 font-mono">{r.code||r.id}</td><td className="p-2">{r.name||r.title||r.reference||''}</td><td className="p-2">{r.status||''}</td><td className="p-2 text-muted-foreground">{JSON.stringify(r).slice(0,220)}</td></tr>)}</tbody></table>{!list.data?.length&&<p className="text-muted-foreground">Chưa có dữ liệu.</p>}</Card></div>;
}
