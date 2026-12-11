// Dedicated synthetic tenant. No upstream POS or production access.
import { PrismaClient } from '@prisma/client';
import { randomUUID, randomBytes } from 'node:crypto';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { syntheticForecast } from './p5-synthetic.mjs';
const require=createRequire(import.meta.url);
const {CAPABILITIES,passwordHash}=require('../apps/api/dist/src/auth.js');
const url=new URL(process.env.DATABASE_URL||'');
if(process.env.NODE_ENV==='production'||url.hostname!=='127.0.0.1'||url.port!=='55432'||url.pathname!=='/scm_dev')throw new Error('Project-local scm_dev only');
const stateFile=new URL('../.local/p5-demo.json',import.meta.url),db=new PrismaClient();
try{
  if(process.argv.includes('--cleanup')){
    const state=JSON.parse(await readFile(stateFile,'utf8'));
    const tenant=await db.tenant.findUnique({where:{id:state.tenantId}});
    if(!tenant||tenant.name!==state.tenantName||!tenant.name.startsWith('P5 synthetic demo '))throw new Error('Fixture identity mismatch');
    const files=await db.attachment.findMany({where:{tenantId:tenant.id},select:{storageKey:true}});
    await db.$transaction(async tx=>{
      const users=await tx.user.findMany({where:{tenantId:tenant.id}});
      await tx.session.deleteMany({where:{userId:{in:users.map(u=>u.id)}}});
      for(const model of ['planningSuggestion','planningInbound','planningPolicy','forecastRun','posMaterialReturn','posConsumption','posRefund','posLine','posOrder','posEvent','posBatch','posBom','posConnection','inventoryEntry','inventoryLayer','inventoryDocument','purchaseInvoiceLink','purchaseInvoice','paymentRecord','procurementShipment','procurementOrderLine','orderBudgetEvent','stockMovement','purchaseLine','purchaseEvent','purchase','procurementOrder','procurementRequest','purchasePolicy','attachment','operation','auditEvent','agreement','budget','masterRecord','grant','role','user','store'])await tx[model].deleteMany({where:{tenantId:tenant.id}});
      await tx.tenant.delete({where:{id:tenant.id}});
    });
    for(const file of files){if(!/^[a-zA-Z0-9_-]+$/.test(file.storageKey))throw new Error('Invalid fixture storage key');await unlink(resolve('apps/api',process.env.STORAGE_DIR||'../../.local/uploads',file.storageKey)).catch(e=>{if(e.code!=='ENOENT')throw e;});}
    await unlink(stateFile);console.log('Deleted only the uniquely identified P5 synthetic fixture tenant.');
  }else{
    let exists=false;try{await readFile(stateFile);exists=true;}catch(e){if(e.code!=='ENOENT')throw e;}if(exists)throw new Error('P5 fixture already exists; cleanup first');
    const tenant=await db.tenant.create({data:{name:'P5 synthetic demo '+randomUUID()}});
    const state={tenantId:tenant.id,tenantName:tenant.name,email:'p5-'+randomUUID()+'@test.local',password:randomBytes(20).toString('base64url')};
    await writeFile(stateFile,JSON.stringify(state,null,2));
    const user=await db.user.create({data:{tenantId:tenant.id,name:'P5 合成验收账号',email:state.email,passwordHash:passwordHash(state.password)}});
    const store=await db.store.create({data:{tenantId:tenant.id,name:'P5 合成验收门店',currency:'USD',timeZone:'Asia/Shanghai'}});
    const role=await db.role.create({data:{tenantId:tenant.id,name:'合成验收',capabilities:[...CAPABILITIES]}});
    await db.grant.create({data:{tenantId:tenant.id,storeId:store.id,userId:user.id,roleId:role.id}});
    let cookie='',csrf='';
    async function send(path,body){const res=await fetch('http://127.0.0.1:3001/api/v1'+path,{method:'POST',headers:{cookie,origin:process.env.APP_ORIGIN||'http://127.0.0.1:5173','x-csrf-token':csrf,'idempotency-key':randomUUID(),'content-type':'application/json'},body:JSON.stringify(body)});const data=await res.json();if(!res.ok)throw new Error(JSON.stringify(data));if(path==='/session/login'){cookie=res.headers.get('set-cookie').split(';')[0];csrf=data.csrfToken;}return data;}
    await send('/session/login',{email:state.email,password:state.password});
    const root='/stores/'+store.id,plan=root+'/planning',master=(kind,input)=>send(root+'/master/'+kind,input);
    const unit=await master('units',{code:'kg',name:'千克',symbol:'kg'}),category=await master('categories',{code:'food',name:'合成原料',freightMethod:'amount'}),warehouse=await master('warehouses',{code:'main',name:'合成厨房仓'}),supplier=await master('suppliers',{code:'supplier',name:'合成供应商'});
    const item=await master('items',{code:'material',name:'合成原料',unitId:unit.id,categoryId:category.id});
    await master('supply-scopes',{code:'scope',supplierId:supplier.id,itemId:item.id});
    await master('agreements',{supplierId:supplier.id,itemId:item.id,unitId:unit.id,validFrom:'2020-01-01',validTo:'2099-12-31',priceBasisQuantity:'1',priceBasisAmount:'10',currency:'USD'});
    await send(root+'/purchases/policy',{expectedVersion:0,taxInCost:false,rounding:'HALF_UP'});
    // Upload real bytes through the application, so recovery can verify file/DB linkage.
    const form=new FormData();form.set('file',new Blob(['%PDF-1.4\n% Synthetic recovery evidence only\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Count 0 /Kids [] >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n'],{type:'application/pdf'}),'synthetic-evidence.pdf');
    const uploaded=await fetch('http://127.0.0.1:3001/api/v1'+root+'/attachments',{method:'POST',headers:{cookie,origin:process.env.APP_ORIGIN||'http://127.0.0.1:5173','x-csrf-token':csrf},body:form});
    if(!uploaded.ok)throw new Error('Synthetic attachment upload failed');const evidence=await uploaded.json();
    const today=new Intl.DateTimeFormat('en-CA',{timeZone:store.timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const opening=await send(root+'/inventory',{kind:'OPENING',warehouseId:warehouse.id,businessDate:today,reason:'P5 synthetic fixture',attachmentId:evidence.id,businessConfirmation:'仅合成样例',financeConfirmation:'仅合成样例',lines:[{itemId:item.id,quantity:'30',amount:'300'}]});
    await send(root+'/inventory/'+opening.id+'/approve',{expectedVersion:opening.version});
    const c=await send(root+'/pos/connections',{code:'synthetic',externalStoreId:'synthetic'});
    const bom=await send(root+'/pos/boms',{connectionId:c.id,menuKey:'dish',name:'合成标准菜品',expectedRevision:0,components:[{warehouseId:warehouse.id,itemId:item.id,quantity:'1'}]});
    const order=await send(root+'/procurement/orders',{data:{supplierId:supplier.id,warehouseId:warehouse.id,businessDate:today,reason:'P5 synthetic',attachmentId:evidence.id,lines:[{itemId:item.id,unitId:unit.id,quantity:'10',discount:'0',tax:'0'}],freight:[]}});
    await send(root+'/procurement/orders/'+order.id+'/approve',{expectedVersion:order.version,snapshotHash:order.snapshotHash});
    const line=await db.procurementOrderLine.findFirstOrThrow({where:{orderId:order.id}});
    const input=syntheticForecast(store.id,today),target=input.request.forecast_start_date;
    const forecast=await send(plan+'/forecasts',{dataMode:'SYNTHETIC',sourceKey:'synthetic-100-guests',channel:'dine_in',input});
    await send(plan+'/forecasts',{dataMode:'SYNTHETIC',sourceKey:'synthetic-100-delivery-orders',channel:'delivery',input:syntheticForecast(store.id,today,'delivery')});
    const policy=await send(plan+'/policies',{expectedVersion:0,warehouseId:warehouse.id,itemId:item.id,supplierId:supplier.id,unitId:unit.id,model:'SALES',safety:'20',pack:'1',minimum:'0',shelfLifeDays:30,reason:'synthetic rule example'});
    await send(plan+'/inbounds',{sourceType:'ORDER_LINE',sourceId:line.id,expectedDate:target,expectedVersion:0,reason:'synthetic ETA',attachmentId:evidence.id});
    const suggestion=await send(plan+'/suggestions',{dataMode:'SYNTHETIC',warehouseId:warehouse.id,from:target,to:target,policyIds:[policy.id],mappings:[{forecastId:forecast.id,bomId:bom.id,portionsPerCount:'1',reason:'synthetic 1 dish per guest'}]});
    if(suggestion.snapshot.lines[0].quantity!=='80')throw new Error('Unexpected demo result');
    Object.assign(state,{storeId:store.id,suggestionId:suggestion.id,expected:{demand:'100',safety:'20',stock:'30',inbound:'10',purchase:'80'}});
    await writeFile(stateFile,JSON.stringify(state,null,2));
    await writeFile(new URL('../.local/p5-forecast-input.json',import.meta.url),JSON.stringify(input,null,2));
    await send('/session/logout');
    console.log('P5 synthetic fixture ready; credentials in .local/p5-demo.json; expected 100+20-30-10=80.');
  }
}finally{await db.$disconnect();}
